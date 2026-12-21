// จอลูกค้าผ่านเครือข่าย (แผน Customer Display All Devices v3 — เฟส E3)
//
// ความปลอดภัย (แบบเดียวกับล็อกอินเครื่องร้านด้วย QR):
//   * จอแสดงแค่รหัสสั้น — คนที่ผูกจอกับร้านได้คือแคชเชียร์ที่ล็อกอินอยู่และมีสิทธิ์ POS เท่านั้น
//     (endpoint สาธารณะไม่มีทางเดารหัสแล้วแอบดูบิลร้านใคร)
//   * รหัสลับของจอ 32 ไบต์อยู่ในจอเท่านั้น เก็บใน DB เป็น sha256 · token ยาวของจอก็เก็บเป็น sha256
//   * ชื่อช่อง Realtime สุ่ม 32 ไบต์ ให้เฉพาะจอที่ถือ token ที่ยังไม่ถูกยกเลิก + เครื่องขายที่ผูกไว้
//   * คำขอหมดอายุ 10 นาที · จำกัดคำขอใหม่ต่อ IP (endpoint ขอรหัสเป็น public)
//   * จอเห็นแค่บิลปัจจุบันของเครื่องขายที่ผูก + โฆษณาของร้าน

import { randomBytes } from "node:crypto";
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { generateShortCode, isUuid, sameHash, sha256Hex } from "@/modules/auth/device-login";

export const DISPLAY_PAIR_TTL_MS = 10 * 60_000;
/** เวลาให้จอมารับ token หลังแคชเชียร์ใส่รหัส (จอถามทุก 3 วิ ปกติได้ภายในไม่กี่วินาที) */
export const DISPLAY_TOKEN_PICKUP_MS = 10 * 60_000;
/** คำขอใหม่ต่อ IP ใน 10 นาที — จอที่เปิดค้างสร้างใหม่ทุก 10 นาที (≈1 ครั้ง) ร้านหนึ่งมีไม่กี่จอ */
export const DISPLAY_PAIR_MAX_PER_IP = 20;
/** จอหนึ่งเครื่องขายผูกได้ไม่เกิน (กันกดจับคู่ซ้ำจนเครื่องขายต้องส่งหลายช่อง) */
export const DISPLAY_MAX_LINKS_PER_SENDER = 5;
/** อัปเดต last_seen_at ไม่ถี่กว่านี้ (จอถามโฆษณาทุก 5 นาที) */
const LAST_SEEN_THROTTLE_MS = 4 * 60_000;
const RATE_WINDOW_MS = 10 * 60_000;

export type DisplayLinkStatus = "pending" | "approved" | "paired" | "revoked" | "cancelled";

export class DisplayPairRateLimitError extends Error {}

export interface DisplayLinkSummary {
  id: string;
  label: string | null;
  topic: string;
  status: "approved" | "paired";
  pairedAt: string | null;
  lastSeenAt: string | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- ตารางใหม่ยังไม่อยู่ใน database.types
async function db(): Promise<any> {
  return createSupabaseServiceClient();
}

/** รหัสที่แคชเชียร์พิมพ์: ตัวเล็ก/เว้นวรรค/ไม่มีขีด → "ABC-DEF"; รูปแบบผิด = null */
export function normalizeDisplayCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const compact = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (compact.length !== 6) return null;
  return `${compact.slice(0, 3)}-${compact.slice(3)}`;
}

/** รหัสเครื่องขาย (สุ่มในแอปแต่ละเครื่อง) — ตัวอักษร/ตัวเลข/-/_ 8–64 ตัว */
export function isSenderDeviceId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value);
}

export function newDisplayTopic(random: (size: number) => Buffer = randomBytes): string {
  return `cd-${random(32).toString("base64url")}`;
}

function cleanLabel(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned ? cleaned.slice(0, max) : null;
}

/** ขั้น 1 — จอขอรหัส (public) */
export async function startDisplayPairing(input: { label?: unknown; userAgent?: unknown; ipHash?: string | null }) {
  const client = await db();
  // เก็บกวาดคำขอที่ไม่มีใครใส่รหัสเกิน 1 ชม. (ไม่มี cron ว่าง)
  await client
    .from("customer_display_links")
    .delete()
    .in("status", ["pending", "cancelled", "approved"])
    .lt("expires_at", new Date(Date.now() - 3_600_000).toISOString());

  if (input.ipHash) {
    const { count } = await client
      .from("customer_display_links")
      .select("id", { count: "exact", head: true })
      .eq("requester_ip_hash", input.ipHash)
      .gt("created_at", new Date(Date.now() - RATE_WINDOW_MS).toISOString());
    if ((count ?? 0) >= DISPLAY_PAIR_MAX_PER_IP) throw new DisplayPairRateLimitError("ขอรหัสบ่อยเกินไป รอสักครู่แล้วลองใหม่");
  }

  const secret = randomBytes(32).toString("base64url");
  // รหัสชนกับแถวที่รอจับคู่อยู่ (unique index) → สุ่มใหม่ สูงสุด 3 ครั้ง
  let data: { id: string; short_code: string; expires_at: string } | null = null;
  let error: { message: string; code?: string } | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await client
      .from("customer_display_links")
      .insert({
        short_code: generateShortCode(),
        display_secret_hash: sha256Hex(secret),
        display_label: cleanLabel(input.label, 80),
        user_agent: cleanLabel(input.userAgent, 300),
        requester_ip_hash: input.ipHash ?? null,
        expires_at: new Date(Date.now() + DISPLAY_PAIR_TTL_MS).toISOString(),
      })
      .select("id, short_code, expires_at")
      .single();
    data = res.data;
    error = res.error;
    if (!error || error.code !== "23505") break;
  }
  if (error || !data) throw new Error(error?.message ?? "สร้างรหัสจับคู่จอไม่สำเร็จ");
  return { requestId: data.id as string, code: data.short_code as string, secret, expiresAt: data.expires_at as string };
}

export type DisplayPollResult =
  | { status: "pending"; expiresAt: string }
  | { status: "paired"; token: string; linkId: string; storeId: string; organizationId: string }
  | { status: "expired" | "gone" };

/** ขั้น 3 — จอถามด้วยรหัสลับว่าแคชเชียร์ใส่รหัสแล้วหรือยัง; ได้ token ครั้งเดียว */
export async function pollDisplayPairing(input: { requestId: unknown; secret: unknown }): Promise<DisplayPollResult> {
  if (typeof input.requestId !== "string" || !isUuid(input.requestId) || typeof input.secret !== "string" || !input.secret) {
    return { status: "gone" };
  }
  const client = await db();
  const { data: row } = await client
    .from("customer_display_links")
    .select("id, status, display_secret_hash, expires_at, store_id, organization_id")
    .eq("id", input.requestId)
    .maybeSingle();
  if (!row || !sameHash(row.display_secret_hash, sha256Hex(input.secret))) return { status: "gone" };
  const expired = Date.parse(row.expires_at) <= Date.now();
  if (row.status === "pending") return expired ? { status: "expired" } : { status: "pending", expiresAt: row.expires_at };
  if (row.status !== "approved" || expired) return { status: row.status === "approved" ? "expired" : "gone" };

  const token = randomBytes(32).toString("base64url");
  // มีเงื่อนไข: กันจอสองแท็บรับ token ซ้อนกัน
  const { data: updated, error: updateError } = await client
    .from("customer_display_links")
    .update({ status: "paired", token_hash: sha256Hex(token), paired_at: new Date().toISOString(), last_seen_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("status", "approved")
    .select("id");
  if (updateError) throw new Error(updateError.message);
  if (!updated || updated.length === 0) return { status: "gone" };
  return { status: "paired", token, linkId: row.id, storeId: row.store_id, organizationId: row.organization_id };
}

export type ApproveDisplayResult = { ok: true; linkId: string; label: string | null } | { ok: false; error: string };

/**
 * ขั้น 2 — แคชเชียร์ใส่รหัสในแอป POS. ผู้เรียกต้องตรวจแล้วว่าล็อกอิน มีสิทธิ์ pos.use ในสาขา storeId
 * และแพ็กเกจเปิดฟีเจอร์จอลูกค้า
 */
export async function approveDisplayPairing(input: {
  code: unknown;
  senderDeviceId: unknown;
  userId: string;
  storeId: string;
  organizationId: string;
}): Promise<ApproveDisplayResult> {
  const code = normalizeDisplayCode(input.code);
  if (!code) return { ok: false, error: "รหัสจอต้องมี 6 ตัว เช่น ABC-DEF" };
  if (!isSenderDeviceId(input.senderDeviceId)) return { ok: false, error: "ไม่พบรหัสเครื่องนี้ ลองปิดเปิดแอปใหม่" };
  const client = await db();

  const { count } = await client
    .from("customer_display_links")
    .select("id", { count: "exact", head: true })
    .eq("store_id", input.storeId)
    .eq("sender_device_id", input.senderDeviceId)
    .in("status", ["approved", "paired"]);
  if ((count ?? 0) >= DISPLAY_MAX_LINKS_PER_SENDER) {
    return { ok: false, error: `เครื่องนี้จับคู่จอครบ ${DISPLAY_MAX_LINKS_PER_SENDER} จอแล้ว — ยกเลิกจอที่ไม่ใช้ก่อน` };
  }

  const now = new Date();
  const { data: updated, error: updateError } = await client
    .from("customer_display_links")
    .update({
      status: "approved",
      organization_id: input.organizationId,
      store_id: input.storeId,
      sender_device_id: input.senderDeviceId,
      topic: newDisplayTopic(),
      approved_by: input.userId,
      approved_at: now.toISOString(),
      expires_at: new Date(now.getTime() + DISPLAY_TOKEN_PICKUP_MS).toISOString(),
    })
    .eq("short_code", code)
    .eq("status", "pending")
    .gt("expires_at", now.toISOString())
    .select("id, display_label");
  if (updateError) throw new Error(updateError.message);
  if (!updated || updated.length === 0) return { ok: false, error: "ไม่พบรหัสนี้ หรือรหัสหมดอายุแล้ว — ดูรหัสล่าสุดบนจอลูกค้า" };
  // รหัสสั้นชนกันได้ (โอกาสต่ำมาก) — ถ้าเจอสองแถวเอาแค่แถวแรก แถวอื่นคืนเป็น pending ไม่ได้แล้ว จึงยกเลิกให้จอสร้างรหัสใหม่
  if (updated.length > 1) {
    await client
      .from("customer_display_links")
      .update({ status: "cancelled" })
      .in("id", updated.slice(1).map((row: { id: string }) => row.id));
  }
  return { ok: true, linkId: updated[0].id as string, label: (updated[0].display_label as string | null) ?? null };
}

export interface DisplayLinkView {
  linkId: string;
  topic: string;
  storeId: string;
  organizationId: string;
  storeName: string;
}

/** จอเปิดขึ้นมา/ถามโฆษณา — token ยังใช้ได้ไหม + ชื่อช่อง */
export async function resolveDisplayToken(token: unknown): Promise<DisplayLinkView | null> {
  if (typeof token !== "string" || token.length < 43 || token.length > 128) return null;
  const client = await db();
  const { data: row } = await client
    .from("customer_display_links")
    .select("id, topic, store_id, organization_id, status, last_seen_at, stores(name)")
    .eq("token_hash", sha256Hex(token))
    .maybeSingle();
  if (!row || row.status !== "paired" || !row.topic) return null;
  if (!row.last_seen_at || Date.now() - Date.parse(row.last_seen_at) > LAST_SEEN_THROTTLE_MS) {
    await client.from("customer_display_links").update({ last_seen_at: new Date().toISOString() }).eq("id", row.id);
  }
  const store = Array.isArray(row.stores) ? row.stores[0] : row.stores;
  return { linkId: row.id, topic: row.topic, storeId: row.store_id, organizationId: row.organization_id, storeName: typeof store?.name === "string" ? store.name : "" };
}

/** จอที่เครื่องขายเครื่องนี้ต้องส่งบิลไป (รวมจอที่เพิ่งใส่รหัสและกำลังมารับ token) */
export async function listSenderDisplayLinks(input: { storeId: string; senderDeviceId: unknown }): Promise<DisplayLinkSummary[]> {
  if (!isSenderDeviceId(input.senderDeviceId)) return [];
  const client = await db();
  const { data, error } = await client
    .from("customer_display_links")
    .select("id, display_label, topic, status, paired_at, last_seen_at, expires_at")
    .eq("store_id", input.storeId)
    .eq("sender_device_id", input.senderDeviceId)
    .in("status", ["approved", "paired"])
    .order("approved_at", { ascending: true })
    .limit(DISPLAY_MAX_LINKS_PER_SENDER);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ id: string; display_label: string | null; topic: string; status: "approved" | "paired"; paired_at: string | null; last_seen_at: string | null; expires_at: string }>)
    .filter((row) => row.status === "paired" || Date.parse(row.expires_at) > Date.now())
    .map((row) => ({ id: row.id, label: row.display_label, topic: row.topic, status: row.status, pairedAt: row.paired_at, lastSeenAt: row.last_seen_at }));
}

/** ยกเลิกจอ — เฉพาะจอของสาขานี้ · ใส่ senderDeviceId = เฉพาะจอที่รับบิลจากเครื่องนั้น (หน้าขายของพนักงาน) */
export async function revokeDisplayLink(input: { linkId: unknown; storeId: string; userId: string; senderDeviceId?: string }): Promise<boolean> {
  if (typeof input.linkId !== "string" || !isUuid(input.linkId)) return false;
  if (input.senderDeviceId !== undefined && !isSenderDeviceId(input.senderDeviceId)) return false;
  const client = await db();
  let update = client
    .from("customer_display_links")
    .update({ status: "revoked", revoked_by: input.userId, revoked_at: new Date().toISOString(), token_hash: null })
    .eq("id", input.linkId)
    .eq("store_id", input.storeId)
    .in("status", ["approved", "paired"]);
  if (input.senderDeviceId !== undefined) update = update.eq("sender_device_id", input.senderDeviceId);
  const { data } = await update.select("id");
  return Array.isArray(data) && data.length > 0;
}

export interface StoreDisplayLinkView {
  id: string;
  label: string | null;
  status: "approved" | "paired";
  /** เครื่องขายที่จอนี้รับบิล: เว็บ POS (เบราว์เซอร์) หรือแอป POS */
  senderKind: "web" | "app";
  senderDeviceId: string;
  pairedAt: string | null;
  lastSeenAt: string | null;
}

/** หลังร้าน: จอลูกค้าผ่านเครือข่ายทั้งหมดของสาขา (ไม่ส่งชื่อช่องลับออกไป) */
export async function listStoreDisplayLinks(storeId: string): Promise<StoreDisplayLinkView[]> {
  const client = await db();
  const { data, error } = await client
    .from("customer_display_links")
    .select("id, display_label, status, sender_device_id, paired_at, last_seen_at, expires_at")
    .eq("store_id", storeId)
    .in("status", ["approved", "paired"])
    .order("approved_at", { ascending: true })
    .limit(100);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ id: string; display_label: string | null; status: "approved" | "paired"; sender_device_id: string; paired_at: string | null; last_seen_at: string | null; expires_at: string }>)
    .filter((row) => row.status === "paired" || Date.parse(row.expires_at) > Date.now())
    .map((row) => ({
      id: row.id,
      label: row.display_label,
      status: row.status,
      senderKind: row.sender_device_id.startsWith("web-") ? "web" : "app",
      senderDeviceId: row.sender_device_id,
      pairedAt: row.paired_at,
      lastSeenAt: row.last_seen_at,
    }));
}
