// วิธีพิมพ์ระดับร้าน + จองตั๋วครัวที่พิมพ์ตรง (แผน POS Launcher Direct IP Printing v2 — เฟส D3)
// service client เท่านั้น — ผู้เรียก (route/server action) ต้องตรวจสิทธิ์และร้านของผู้ใช้แล้ว

import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { directTargetForPrinterRow, toDirectPrinterRef, type DirectPrinterRef } from "./direct-print-target";

export type StorePrintMode = "hub" | "direct";

/**
 * จองค้างเกินนี้ (จอที่จองปิด/ค้างก่อนรายงานผล) = จอถัดไปจองต่อได้
 * ต้องมากกว่า DIRECT_PRINT_RESULT_TIMEOUT_MS (60 วิ, launcher-direct-print.ts) + เวลารายงานผลที่ลองซ้ำ
 */
export const DIRECT_CLAIM_STALE_MS = 2 * 60_000;
/** วิธีพิมพ์เปลี่ยนน้อยมาก — แคชต่อ instance กัน query เพิ่มทุกงานพิมพ์ (โปรเจคเคยโดน egress เกินโควตา) */
const MODE_CACHE_MS = 30_000;
const modeCache = new Map<string, { mode: StorePrintMode; at: number }>();
/** เก็บประวัติการจองไว้เท่านี้ (กันซ้ำแค่ช่วงออเดอร์ยังเปิด) — เก่ากว่านี้ลบตอนมีการจองใหม่ */
const CLAIM_RETENTION_MS = 3 * 86_400_000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- ตาราง/คอลัมน์ใหม่ยังไม่อยู่ใน database.types
async function db(): Promise<any> {
  return createSupabaseServiceClient();
}

/**
 * ค่าที่ไม่รู้จัก = "direct" (ค่าเริ่มต้นตั้งแต่ R2) — ถ้าเดาเป็น hub งานจะเข้าคิวที่ไม่มี Print Hub มาดึง ค้างตลอดไป
 * ส่วน direct แค่ทำให้เครื่องนั้นพิมพ์ด้วยช่องทางของตัวเอง
 */
export function parsePrintMode(value: unknown): StorePrintMode {
  return value === "hub" ? "hub" : "direct";
}

/** อ่านไม่ได้ = "direct" (ดู parsePrintMode) — การพิมพ์ต้องไม่พังเพราะอ่านค่าตั้งไม่ได้ */
export async function getStorePrintMode(storeId: string): Promise<StorePrintMode> {
  const cached = modeCache.get(storeId);
  if (cached && Date.now() - cached.at < MODE_CACHE_MS) return cached.mode;
  try {
    const client = await db();
    const { data, error } = await client.from("stores").select("print_mode").eq("id", storeId).maybeSingle();
    if (error) return "direct";
    const mode = parsePrintMode(data?.print_mode);
    modeCache.set(storeId, { mode, at: Date.now() });
    return mode;
  } catch {
    return "direct";
  }
}

/** เฉพาะเทสต์ */
export function __clearPrintModeCache(): void {
  modeCache.clear();
}

export async function setStorePrintMode(storeId: string, organizationId: string, mode: StorePrintMode): Promise<{ error: string | null }> {
  const client = await db();
  const { data, error } = await client
    .from("stores")
    .update({ print_mode: mode })
    .eq("id", storeId)
    .eq("organization_id", organizationId)
    .select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: "ไม่พบร้าน" };
  modeCache.delete(storeId); // instance อื่นได้ค่าใหม่ภายใน 30 วิ
  return { error: null };
}

export type DirectClaimResult =
  | { claim: "mine" }
  | { claim: "taken"; status: "claimed" | "printed" | "unknown" };

/**
 * จองตั๋ว (ออเดอร์+สถานี) ให้จอนี้พิมพ์ — unique (store_id, source_key) ทำให้ได้จอเดียวแม้ยิงพร้อมกัน
 * จองค้างเกิน 2 นาทีโดยไม่มีผล = จอเดิมหายไปแล้ว → จองต่อได้
 */
export async function claimDirectStationTicket(input: {
  organizationId: string;
  storeId: string;
  sourceKey: string;
  printerId: string;
  userId: string;
}): Promise<DirectClaimResult> {
  const client = await db();
  const { data: inserted } = await client
    .from("print_direct_claims")
    .upsert(
      {
        organization_id: input.organizationId,
        store_id: input.storeId,
        source_key: input.sourceKey,
        printer_id: input.printerId,
        claimed_by: input.userId,
      },
      { onConflict: "store_id,source_key", ignoreDuplicates: true },
    )
    .select("id");
  if (inserted && inserted.length > 0) {
    // เก็บกวาดประวัติเก่าของร้านนี้ (ไม่รอผล — ไม่ให้ช้า)
    void client
      .from("print_direct_claims")
      .delete()
      .eq("store_id", input.storeId)
      .lt("claimed_at", new Date(Date.now() - CLAIM_RETENTION_MS).toISOString())
      .then(() => undefined, () => undefined);
    return { claim: "mine" };
  }

  const { data: existing } = await client
    .from("print_direct_claims")
    .select("id, status, claimed_at")
    .eq("store_id", input.storeId)
    .eq("source_key", input.sourceKey)
    .maybeSingle();
  if (!existing) return { claim: "taken", status: "claimed" };
  if (existing.status === "claimed" && Date.parse(existing.claimed_at) < Date.now() - DIRECT_CLAIM_STALE_MS) {
    // แย่งจองคืนแบบมีเงื่อนไข (claimed_at เดิม) — สองจอแย่งพร้อมกันได้จอเดียว
    const { data: retaken } = await client
      .from("print_direct_claims")
      .update({ claimed_by: input.userId, claimed_at: new Date().toISOString(), printer_id: input.printerId })
      .eq("id", existing.id)
      .eq("status", "claimed")
      .eq("claimed_at", existing.claimed_at)
      .select("id");
    if (retaken && retaken.length > 0) return { claim: "mine" };
  }
  return { claim: "taken", status: existing.status };
}

/**
 * ผลการพิมพ์ของตั๋วที่จองไว้:
 *   printed → เก็บไว้ (กันซ้ำ) / unknown → เก็บไว้ ห้ามพิมพ์ซ้ำอัตโนมัติ
 *   failed (ยังไม่ได้ส่งอะไร) → ลบการจอง ให้จอไหนก็ลองใหม่ได้
 */
export async function finishDirectStationTicket(input: {
  storeId: string;
  sourceKey: string;
  userId: string;
  outcome: "printed" | "failed" | "unknown";
  error?: string | null;
}): Promise<void> {
  const client = await db();
  if (input.outcome === "failed") {
    await client
      .from("print_direct_claims")
      .delete()
      .eq("store_id", input.storeId)
      .eq("source_key", input.sourceKey)
      .eq("claimed_by", input.userId)
      .eq("status", "claimed");
    return;
  }
  await client
    .from("print_direct_claims")
    .update({ status: input.outcome, finished_at: new Date().toISOString(), error: input.error ? input.error.slice(0, 300) : null })
    .eq("store_id", input.storeId)
    .eq("source_key", input.sourceKey)
    .eq("claimed_by", input.userId)
    .eq("status", "claimed");
}

/** เครื่องพิมพ์หลักที่รับตั๋วครัวแทน — IP หรือ USB (R3a) */
export type FailoverPrinterTarget = DirectPrinterRef;

/** ครัวสำรองมีผลไหม — null = อัตโนมัติ: เปิดเมื่อสถานีที่ผูกเครื่องพิมพ์ไม่เกิน 1 (R3b) */
export function isKitchenFailoverEnabled(setting: boolean | null | undefined, stationsWithPrinter: number): boolean {
  if (setting === true || setting === false) return setting;
  return stationsWithPrinter <= 1;
}

/** ค่าตั้งครัวสำรองเปลี่ยนน้อยมาก — แคชต่อ instance กัน query 3 ตารางทุกตั๋วครัว (โปรเจคเคยโดน egress เกินโควตา) */
const FAILOVER_CACHE_MS = 60_000;
const failoverCache = new Map<string, { enabled: boolean; printer: FailoverPrinterTarget | null; at: number }>();

/** เรียกหลังบันทึกค่าตั้งใบเสร็จ/เครื่องพิมพ์ — instance อื่นได้ค่าใหม่ภายใน 60 วิ */
export function clearKitchenFailoverCache(storeId?: string): void {
  if (storeId) failoverCache.delete(storeId);
  else failoverCache.clear();
}

/**
 * เครื่องพิมพ์หลักของร้าน (IP) ที่ใช้รับตั๋วครัวแทนเมื่อเครื่องพิมพ์ของสถานีไม่ตอบ (แผน Print Hub Reduction v1 — R3b)
 * คืน null เมื่อปิดครัวสำรอง / ไม่มีเครื่องหลักที่เป็น IP / เครื่องหลักคือเครื่องเดียวกับของสถานี
 * อ่านไม่ได้ = null (ไม่มีเครื่องสำรอง = พฤติกรรมเดิม แจ้งพิมพ์ไม่สำเร็จ)
 */
export async function resolveKitchenFailoverPrinter(input: {
  storeId: string;
  organizationId: string;
  stationPrinterId: string;
}): Promise<FailoverPrinterTarget | null> {
  const cached = failoverCache.get(input.storeId);
  if (cached && Date.now() - cached.at < FAILOVER_CACHE_MS) {
    if (!cached.enabled || !cached.printer || cached.printer.id === input.stationPrinterId) return null;
    return cached.printer;
  }
  try {
    const client = await db();
    const [settings, stations, printers] = await Promise.all([
      client.from("receipt_settings").select("kitchen_failover").eq("store_id", input.storeId).maybeSingle(),
      client.from("kitchen_stations").select("id").eq("store_id", input.storeId).not("printer_id", "is", null),
      client
        .from("printers")
        .select("id, type, ip_address, port, hub_usb_enabled, hub_usb_name, hub_usb_binding_policy, feed_lines, ticket_copies")
        .eq("store_id", input.storeId)
        .eq("organization_id", input.organizationId)
        .eq("is_default", true)
        .limit(1),
    ]);
    if (settings.error || stations.error || printers.error) return null; // อ่านไม่ได้ไม่แคช — รอบหน้าลองใหม่
    const stationCount = Array.isArray(stations.data) ? stations.data.length : 0;
    const enabled = isKitchenFailoverEnabled(settings.data?.kitchen_failover ?? null, stationCount);
    const row = Array.isArray(printers.data) ? printers.data[0] : null;
    const target = row ? directTargetForPrinterRow(row) : null;
    const printer: FailoverPrinterTarget | null = row && target ? toDirectPrinterRef(row.id, target, { feedLines: row.feed_lines, ticketCopies: row.ticket_copies }) : null;
    failoverCache.set(input.storeId, { enabled, printer, at: Date.now() });
    if (!enabled || !printer || printer.id === input.stationPrinterId) return null;
    return printer;
  } catch {
    return null;
  }
}
