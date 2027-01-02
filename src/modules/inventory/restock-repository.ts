/** ต้องสั่ง/รอของ — เขียนผ่าน RPC เท่านั้น ฐานข้อมูลตรวจบทบาท สาขา แพ็กเกจ และสวิตช์คลังเอง */
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import type { BuySource, RestockItemConfig, RestockSettings, RestockSheet, StockNotice } from "./restock-types";

// RPC ใหม่ยังไม่อยู่ใน database.types (แบบเดียวกับ inventory/repository.ts)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = any;
type Result<T> = { data: T; error: null } | { data: null; error: string };

const ERRORS: Array<[string, string]> = [
  ["count_inventory_disabled", "สาขานี้ยังไม่ได้เปิดคลังวัตถุดิบ"],
  ["count_plan_locked", "แพ็กเกจปัจจุบันยังไม่รวมระบบสต็อก"],
  ["count_forbidden", "ไม่มีสิทธิ์ทำรายการนี้ในสาขานี้"],
  ["count_not_authenticated", "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่"],
  ["count_ingredient_not_found", "ไม่พบวัตถุดิบนี้ในสาขา"],
  ["restock_invalid_qty", "จำนวนต้องมากกว่า 0"],
  ["restock_invalid_date", "วันที่ของจะถึงต้องเป็นวันนี้เป็นต้นไป และไม่เกิน 1 ปี"],
  ["restock_order_not_found", "ไม่พบรายการที่สั่งนี้ในสาขา"],
  ["restock_order_done", "รายการนี้จบไปแล้ว โหลดหน้าใหม่เพื่อดูล่าสุด"],
  ["restock_invalid", "ข้อมูลที่ส่งไม่ถูกต้อง"],
  ["buy_ops_disabled", "เปิดระบบงานหน้าร้าน (เช็กลิสต์) ของสาขานี้ก่อน"],
  ["buy_list_off", "สาขานี้ยังไม่ได้เปิดรายการออกไปซื้อ"],
  ["buy_taken", "มีคนบันทึกของบางรายการไปแล้ว หรือไม่ต้องซื้อแล้ว โหลดใหม่เพื่อดูล่าสุด"],
  ["buy_invalid", "ข้อมูลที่ส่งไม่ถูกต้อง"],
];
/** ไม่ส่งข้อความ SQL ดิบขึ้นจอ */
export function restockErrorMessage(raw: string | null | undefined): string {
  return ERRORS.find(([code]) => (raw ?? "").includes(code))?.[1] ?? "ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง";
}

export async function call<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const db: LooseClient = await createSupabaseServerClient();
  const { data, error } = await db.rpc(name, args);
  return error ? { data: null, error: restockErrorMessage(error.message) } : { data: data as T, error: null };
}

export const loadRestockSheet = (storeId: string) => call<RestockSheet>("ingredient_restock_sheet", { p_store_id: storeId });

export const saveRestockSettings = (storeId: string, input: RestockSettings) =>
  call<null>("ingredient_alert_configure", {
    p_store_id: storeId,
    p_enabled: input.enabled,
    p_summary_time: input.summaryTime,
    p_default_source: input.defaultSource,
  });

export const createRestockOrder = (
  storeId: string,
  input: { ingredientId: string; qty: number; expectedOn: string | null; source: BuySource | null; note: string | null; requestId: string },
) =>
  call<{ orderId: string; expectedOn: string; repeated: boolean }>("ingredient_order_create", {
    p_store_id: storeId,
    p_ingredient_id: input.ingredientId,
    p_qty: input.qty,
    p_expected_on: input.expectedOn,
    p_source: input.source,
    p_note: input.note,
    p_request_id: input.requestId,
  });

export const receiveRestockOrder = (storeId: string, input: { orderId: string; qty: number; requestId: string }) =>
  call<{ status: string; repeated: boolean }>("ingredient_order_receive", {
    p_store_id: storeId,
    p_order_id: input.orderId,
    p_qty: input.qty,
    p_request_id: input.requestId,
  });

export const changeRestockOrder = (storeId: string, input: { orderId: string; action: "reschedule" | "stop"; expectedOn: string | null }) =>
  call<{ status: string }>("ingredient_order_change", {
    p_store_id: storeId,
    p_order_id: input.orderId,
    p_action: input.action,
    p_expected_on: input.expectedOn,
  });

/** ใช้ขั้นต่ำที่แนะนำ: ส่งเฉพาะช่องขั้นต่ำ รอบนับเดิมไม่เปลี่ยน */
export const saveMinimums = (storeId: string, items: Array<{ ingredientId: string; minQty: number }>) =>
  call<number>("ingredient_count_configure", { p_store_id: storeId, p_items: items });

/* eslint-disable @typescript-eslint/no-explicit-any -- แถวดิบจาก PostgREST */
const numOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

export async function listRestockConfigs(storeId: string): Promise<Result<Record<string, RestockItemConfig>>> {
  const db: LooseClient = await createSupabaseServerClient();
  const { data, error } = await db
    .from("ingredients")
    .select("id, buy_source, lead_days, order_lot_qty, restock_target_qty, backup_nearby, backup_lot_qty, backup_note, buy_side")
    .eq("store_id", storeId)
    .limit(1000);
  if (error) return { data: null, error: restockErrorMessage(error.message) };
  return {
    data: Object.fromEntries(
      (data ?? []).map((row: any): [string, RestockItemConfig] => [
        row.id,
        {
          buySource: row.buy_source ?? null,
          leadDays: numOrNull(row.lead_days),
          orderLotQty: numOrNull(row.order_lot_qty),
          restockTargetQty: numOrNull(row.restock_target_qty),
          backupNearby: row.backup_nearby === true,
          backupLotQty: numOrNull(row.backup_lot_qty),
          backupNote: row.backup_note ?? null,
          buySide: row.buy_side ?? null,
        },
      ]),
    ),
    error: null,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** RLS ของ ingredients: ผู้จัดการขึ้นไป · ขอแถวกลับมาเพื่อรู้ว่าแก้ได้จริง */
export async function saveRestockConfig(storeId: string, ingredientId: string, input: RestockItemConfig): Promise<{ error: string | null }> {
  const db: LooseClient = await createSupabaseServerClient();
  const { data, error } = await db
    .from("ingredients")
    .update({
      buy_source: input.buySource,
      lead_days: input.leadDays,
      order_lot_qty: input.orderLotQty,
      restock_target_qty: input.restockTargetQty,
      backup_nearby: input.backupNearby,
      backup_lot_qty: input.backupLotQty,
      backup_note: input.backupNote,
      buy_side: input.buySide,
      updated_at: new Date().toISOString(),
    })
    .eq("id", ingredientId)
    .eq("store_id", storeId)
    .select("id");
  if (error) return { error: restockErrorMessage(error.message) };
  return { error: data?.length ? null : "ไม่พบวัตถุดิบนี้ในสาขา" };
}

/** งาน cron (service role) */
export async function takeStockNotices(): Promise<Result<{ notices: StockNotice[]; errors: Array<{ storeId: string; job: string; error: string }> }>> {
  const db: LooseClient = await createSupabaseServiceClient();
  const { data, error } = await db.rpc("ingredient_notice_take");
  return error ? { data: null, error: String(error.message ?? "unknown") } : { data, error: null };
}

export async function finishStockNotice(id: string, ok: boolean): Promise<{ error: string | null }> {
  const db: LooseClient = await createSupabaseServiceClient();
  const { error } = await db.rpc("ingredient_notice_finish", { p_id: id, p_ok: ok });
  return { error: error ? String(error.message ?? "unknown") : null };
}
