import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import type { Cart } from "@/modules/pos/types";
import { cartHasPassItems } from "@/modules/prepaid-passes/rules";
import { logSystemEvent } from "@/modules/system/event-log";
import { MAX_DELIVERY_APPS, deliveryGpNote, type DeliveryApp } from "./gp";

// ตารางใหม่ยังไม่อยู่ใน Database ที่ generate ไว้
type LooseClient = SupabaseClient;
type Scope = { storeId: string; organizationId: string; userId: string };

interface DeliveryAppRow {
  id: string;
  name: string;
  gp_percent: number | string;
}

const mapApp = (row: DeliveryAppRow): DeliveryApp => ({ id: row.id, name: row.name, gpPercent: Number(row.gp_percent) });

/** แอปเดลิเวอรีที่เปิดใช้ของสาขา เรียงตามลำดับที่เพิ่ม */
export async function listDeliveryApps(storeId: string): Promise<{ data: DeliveryApp[]; error: string | null }> {
  const supabase = (await createSupabaseServerClient()) as unknown as LooseClient;
  const { data, error } = await supabase
    .from("delivery_apps")
    .select("id, name, gp_percent")
    .eq("store_id", storeId)
    .eq("is_active", true)
    .order("created_at")
    .order("id")
    .limit(MAX_DELIVERY_APPS);
  if (error) return { data: [], error: "โหลดแอปเดลิเวอรีไม่สำเร็จ" };
  return { data: ((data ?? []) as DeliveryAppRow[]).map(mapApp), error: null };
}

/** ใช้บนหน้าขาย: โหลดไม่ได้ = ไม่มีปุ่ม GP แต่ต้องขายได้ตามปกติ */
export async function listDeliveryAppsForSale(scope: Omit<Scope, "userId">): Promise<DeliveryApp[]> {
  const result = await listDeliveryApps(scope.storeId).catch(() => ({ data: [], error: "โหลดแอปเดลิเวอรีไม่สำเร็จ" }));
  if (result.error) {
    void logSystemEvent({
      level: "warn",
      source: "pos.delivery-gp",
      action: "listDeliveryApps",
      message: result.error,
      organizationId: scope.organizationId,
      storeId: scope.storeId,
    }).catch(() => undefined);
  }
  return result.data;
}

function writeError(error: { code?: string }): string {
  if (error.code === "23505") return "มีแอปชื่อนี้อยู่แล้ว";
  if (error.code === "42501") return "ไม่มีสิทธิ์แก้การตั้งค่าร้าน";
  return "บันทึกแอปเดลิเวอรีไม่สำเร็จ กรุณาลองใหม่";
}

export async function saveDeliveryApp(
  scope: Omit<Scope, "userId">,
  input: { id: string | null; name: string; gpPercent: number },
): Promise<string | null> {
  const supabase = (await createSupabaseServerClient()) as unknown as LooseClient;
  if (!input.id) {
    const { count, error: countError } = await supabase
      .from("delivery_apps")
      .select("id", { count: "exact", head: true })
      .eq("store_id", scope.storeId)
      .eq("is_active", true);
    if (countError) return writeError(countError);
    if ((count ?? 0) >= MAX_DELIVERY_APPS) return `เพิ่มได้ไม่เกิน ${MAX_DELIVERY_APPS} แอปต่อสาขา`;
    const { error } = await supabase.from("delivery_apps").insert({
      organization_id: scope.organizationId,
      store_id: scope.storeId,
      name: input.name,
      gp_percent: input.gpPercent,
    });
    return error ? writeError(error) : null;
  }
  return updateActiveApp(scope.storeId, input.id, { name: input.name, gp_percent: input.gpPercent });
}

export async function deactivateDeliveryApp(storeId: string, id: string): Promise<string | null> {
  return updateActiveApp(storeId, id, { is_active: false });
}

async function updateActiveApp(storeId: string, id: string, patch: Record<string, unknown>): Promise<string | null> {
  const supabase = (await createSupabaseServerClient()) as unknown as LooseClient;
  const { data, error } = await supabase
    .from("delivery_apps")
    .update(patch)
    .eq("id", id)
    .eq("store_id", storeId)
    .eq("is_active", true)
    .select("id");
  if (error) return writeError(error);
  // RLS ปฏิเสธแบบเงียบ (0 แถว) ต้องไม่รายงานว่าสำเร็จ
  return data?.length ? null : "ไม่พบแอปนี้ หรือไม่มีสิทธิ์แก้ไข";
}

/** ห้ามปนกับโต๊ะ/คูปอง/แพ็ก — ถ้าปน ค่า GP กับส่วนลดอื่นจะแยกกันไม่ออกในรายงาน */
export function deliveryCartConflict(cart: Cart, opts: { couponCode?: string | null; tableId?: string | null }): string | null {
  if (opts.tableId) return "บิลโต๊ะใช้ปุ่มแอปเดลิเวอรีไม่ได้ — ล้างค่า GP ก่อน";
  if (opts.couponCode?.trim()) return "บิลแอปเดลิเวอรีใช้คูปองร่วมไม่ได้ — ล้างคูปองก่อน";
  if (cartHasPassItems(cart)) return "บิลแอปเดลิเวอรีใช้แพ็กล่วงหน้าร่วมไม่ได้";
  return null;
}

/** ตรวจบิลที่กดปุ่ม GP ก่อนสร้างออเดอร์: แอปยังเปิดใช้ และ % ตรงกับที่ร้านตั้งตอนนี้ */
export async function resolveCartDeliveryApp(
  storeId: string,
  cart: Cart,
  opts: { couponCode?: string | null; tableId?: string | null },
): Promise<{ app: DeliveryApp; error: null } | { app: null; error: string }> {
  const conflict = deliveryCartConflict(cart, opts);
  if (conflict) return { app: null, error: conflict };
  const list = await listDeliveryApps(storeId);
  if (list.error) return { app: null, error: list.error };
  const app = list.data.find((item) => item.id === cart.deliveryGp?.appId);
  if (!app) return { app: null, error: "แอปเดลิเวอรีนี้ถูกปิดใช้แล้ว — ล้างค่า GP แล้วเลือกใหม่" };
  if (cart.discountType !== "percentage" || cart.discountValue !== app.gpPercent) {
    return { app: null, error: `ค่า GP ของ ${app.name} เปลี่ยนเป็น ${app.gpPercent}% แล้ว — โหลดหน้าใหม่แล้วกดปุ่มอีกครั้ง` };
  }
  return { app, error: null };
}

/**
 * บันทึกว่าบิลนี้ขายผ่านแอปไหน หัก GP เท่าไร — ทำก่อนรับเงินเสมอ และเรียกซ้ำได้ (หนึ่งบิลหนึ่งแถว)
 * ยอดอ่านจากออเดอร์ในฐานข้อมูล ไม่เชื่อตัวเลขจากเครื่องขาย
 * คืน error = ยังไม่ควรรับเงิน ให้กดยืนยันอีกครั้ง
 */
export async function recordOrderDeliveryGp(
  scope: Scope,
  orderId: string,
  appId: string,
): Promise<{ appName: string; error: null } | { appName: null; error: string }> {
  const failed = async (reason: string, userMessage = "บันทึกค่า GP ของบิลไม่สำเร็จ ยังไม่ได้รับเงิน กดยืนยันอีกครั้ง") => {
    await logSystemEvent({
      level: "error",
      source: "pos.delivery-gp",
      action: "recordOrderDeliveryGp",
      message: `บันทึกค่า GP ของบิลไม่สำเร็จ: ${reason}`,
      organizationId: scope.organizationId,
      storeId: scope.storeId,
      actorUserId: scope.userId,
      context: { orderId, appId },
    }).catch(() => undefined);
    return { appName: null, error: userMessage };
  };
  const service = (await createSupabaseServiceClient()) as unknown as LooseClient;
  const [existing, order, app] = await Promise.all([
    service.from("order_delivery_gp").select("app_name").eq("order_id", orderId).eq("store_id", scope.storeId).maybeSingle(),
    service.from("orders").select("subtotal, discount, total, discount_note").eq("id", orderId).eq("store_id", scope.storeId).maybeSingle(),
    service.from("delivery_apps").select("id, name, gp_percent").eq("id", appId).eq("store_id", scope.storeId).maybeSingle(),
  ]);
  const readError = existing.error ?? order.error ?? app.error;
  if (readError) return failed(readError.message);
  if (existing.data) return { appName: String(existing.data.app_name), error: null };
  if (!order.data || !app.data) return failed("ไม่พบบิลหรือแอปในสาขานี้");
  const target = mapApp(app.data as DeliveryAppRow);
  if (order.data.discount_note !== deliveryGpNote(target)) {
    return failed("ส่วนลดในบิลไม่ตรงกับแอปที่เลือก", `ค่า GP ของ ${target.name} เปลี่ยนระหว่างทำรายการ ยังไม่ได้รับเงิน — ยกเลิกบิลนี้แล้วเปิดบิลใหม่`);
  }

  const { error } = await service.from("order_delivery_gp").upsert(
    {
      order_id: orderId,
      organization_id: scope.organizationId,
      store_id: scope.storeId,
      delivery_app_id: target.id,
      app_name: target.name,
      gp_percent: target.gpPercent,
      gross_amount: order.data.subtotal,
      gp_amount: order.data.discount,
      net_amount: order.data.total,
    },
    { onConflict: "order_id", ignoreDuplicates: true },
  );
  if (error) return failed(error.message);
  return { appName: target.name, error: null };
}

export interface DeliveryGpSummary {
  appId: string;
  appName: string;
  orderCount: number;
  /** ส่วนลดรายสินค้าที่ลดไปก่อนคิด GP — grossAmount หักยอดนี้ออกแล้ว */
  itemDiscountAmount: number;
  grossAmount: number;
  gpAmount: number;
  netAmount: number;
  /** เงินสดที่ไรเดอร์จ่ายจริง เข้าลิ้นชักแล้ว */
  cashAmount: number;
  /** ส่วนต่างเศษสตางค์ของเงินสด (+ รับเกิน / − รับขาด) */
  cashRounding: number;
  /** แอปโอนให้ร้านทีหลัง */
  appTransferAmount: number;
}

const REPORT_PAGE_SIZE = 1000;

const gpKey = (appId: unknown, appName: unknown) => `${String(appId)}:${String(appName)}`;

/** ส่วนลดรายสินค้าในบิลแอปที่จ่ายแล้ว รวมต่อแอป (สตางค์) — ไม่นับรายการที่ยกเลิก */
async function sumItemDiscounts(supabase: LooseClient, storeId: string, from: string, toExclusive: string): Promise<Map<string, number>> {
  const totals = new Map<string, number>();
  for (let offset = 0; ; offset += REPORT_PAGE_SIZE) {
    const { data, error } = await supabase
      .from("order_items")
      .select("discount_amount, orders!inner(store_id, status, paid_at, order_delivery_gp!inner(delivery_app_id, app_name))")
      .eq("orders.store_id", storeId)
      .eq("orders.status", "paid")
      .gte("orders.paid_at", from)
      .lt("orders.paid_at", toExclusive)
      .eq("voided", false)
      .gt("discount_amount", 0)
      .order("id")
      .range(offset, offset + REPORT_PAGE_SIZE - 1);
    if (error) throw new Error(`Unable to load delivery GP item discounts (${error.code}: ${error.message})`);
    const rows = (data ?? []) as unknown as {
      discount_amount: number | string;
      orders: { order_delivery_gp: { delivery_app_id: string; app_name: string } };
    }[];
    for (const row of rows) {
      const gp = row.orders.order_delivery_gp;
      const key = gpKey(gp.delivery_app_id, gp.app_name);
      totals.set(key, (totals.get(key) ?? 0) + Math.round(Number(row.discount_amount) * 100));
    }
    if (rows.length < REPORT_PAGE_SIZE) return totals;
  }
}

export async function getDeliveryGpReport(storeId: string, from: string, toExclusive: string): Promise<DeliveryGpSummary[]> {
  const supabase = (await createSupabaseServerClient()) as unknown as LooseClient;
  const { data, error } = await supabase.rpc("report_delivery_gp", { p_store_id: storeId, p_from: from, p_to: toExclusive });
  if (error) throw new Error(`Unable to load delivery GP report (${error.code}: ${error.message})`);
  const rows = (data ?? []) as Record<string, unknown>[];
  if (rows.length === 0) return [];
  const itemDiscounts = await sumItemDiscounts(supabase, storeId, from, toExclusive);
  return rows.map((row) => ({
    appId: String(row.delivery_app_id),
    appName: String(row.app_name),
    orderCount: Number(row.order_count),
    itemDiscountAmount: (itemDiscounts.get(gpKey(row.delivery_app_id, row.app_name)) ?? 0) / 100,
    grossAmount: Number(row.gross_amount),
    gpAmount: Number(row.gp_amount),
    netAmount: Number(row.net_amount),
    cashAmount: Number(row.cash_amount),
    cashRounding: Number(row.cash_rounding),
    appTransferAmount: Number(row.app_transfer_amount),
  }));
}
