// ออเดอร์ QR ใหม่ที่ครัวยังไม่รับ — ใช้ร่วมกันระหว่าง dialog แจ้งเตือนบนเว็บ (/api/qr/pending) และแอป POS (qr-pending)
// ใช้ service client แต่กรองขอบเขตสถานีครัวฝั่งเซิร์ฟเวอร์เอง (ไม่เชื่อค่าจาก client) · ผู้เรียกต้องตรวจสิทธิ์ orders.manage_qr ก่อน
import { resolveKitchenStationScope } from "@/modules/qr-ordering/kitchen-stations";
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";

/** ย้อนดูแค่ช่วงสั้น ๆ — ออเดอร์ที่ค้างนานกว่านี้ดูที่หน้า QR Order ไม่ต้องเด้ง */
export const PENDING_QR_LOOKBACK_MS = 30 * 60 * 1000;

const ITEM_COLUMNS =
  "id, order_id, product_name, variant_name, kitchen_station_id, kitchen_station_name, modifiers, quantity, unit_price, total_price, note";

export type PendingQrOrderItem = {
  id: string;
  order_id: string;
  product_name: string;
  variant_name: string | null;
  kitchen_station_id: string | null;
  kitchen_station_name: string | null;
  modifiers: unknown;
  quantity: number;
  unit_price: number;
  total_price: number;
  note: string | null;
};

export type PendingQrOrder = {
  id: string;
  orderNumber: string;
  tableNumber: string | null;
  createdAt: string;
  /** โต๊ะอยู่ในรอบบุฟเฟต์ = ออเดอร์บุฟเฟต์ (เสียงเดิม) ไม่ใช่ = ออเดอร์ QR (เสียงยาว) */
  buffet: boolean;
  items: PendingQrOrderItem[];
};

export async function listPendingQrOrders(input: { storeId: string; userId: string; role: string }): Promise<PendingQrOrder[]> {
  const supabase = await createSupabaseServiceClient();
  const { data: orderRows } = await supabase
    .from("orders")
    .select("id, order_number, table_id, table_number, created_at")
    .eq("store_id", input.storeId)
    .eq("qr_order_source", true)
    // บิลรวมโต๊ะเป็นรายการที่ครัวทำไปแล้ว ห้ามเด้งซ้ำ (เงื่อนไขเดียวกับฝั่ง realtime)
    .is("table_bill_key", null)
    .eq("prep_status", "new")
    .in("status", ["open", "pending_payment"])
    .gte("created_at", new Date(Date.now() - PENDING_QR_LOOKBACK_MS).toISOString())
    .order("created_at", { ascending: true })
    .limit(20);
  // ส่วนใหญ่ไม่มีออเดอร์ค้าง: จบที่คิวรีเดียว (แอป POS ถามทุก 30 วิ หน้าเว็บทุก 15 วิ)
  if (!orderRows || orderRows.length === 0) return [];

  const scope = await resolveKitchenStationScope(input.storeId, input.userId, input.role);
  if (!scope.canSeeAll && scope.stationIds.length === 0) return [];

  let itemQuery = supabase
    .from("order_items")
    .select(ITEM_COLUMNS)
    .in(
      "order_id",
      orderRows.map((row) => row.id),
    );
  if (!scope.canSeeAll) itemQuery = itemQuery.in("kitchen_station_id", scope.stationIds);
  // โต๊ะที่อยู่ในรอบบุฟเฟต์ = ออเดอร์บุฟเฟต์ — เงื่อนไขเดียวกับตอนเลือกชนิดแจ้งเตือน (qr/[storeSlug]/[tableId]/actions.ts)
  const tableIds = [...new Set(orderRows.map((row) => row.table_id).filter((id): id is string => Boolean(id)))];
  const [itemResult, tableResult] = await Promise.all([
    itemQuery,
    tableIds.length > 0
      ? supabase.from("tables").select("id, current_session_id").eq("store_id", input.storeId).in("id", tableIds)
      : Promise.resolve({ data: [] as { id: string; current_session_id: string | null }[], error: null }),
  ]);
  // อ่านรายการ/โต๊ะไม่สำเร็จ = แยกบุฟเฟต์หรือกรองสถานีไม่ได้ → ไม่เด้งรอบนี้ (ดีกว่าเดาว่าไม่ใช่บุฟเฟต์แล้วดังเสียงยาวผิด) รอบถัดไปลองใหม่
  if (itemResult.error || tableResult.error) return [];
  const itemRows = itemResult.data;
  const buffetTables = new Set((tableResult.data ?? []).filter((t) => t.current_session_id).map((t) => t.id));

  const itemsByOrder = new Map<string, PendingQrOrderItem[]>();
  for (const item of (itemRows ?? []) as PendingQrOrderItem[]) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  return (
    orderRows
      .map((row) => ({
        id: row.id,
        orderNumber: row.order_number,
        tableNumber: row.table_number,
        createdAt: row.created_at,
        buffet: row.table_id ? buffetTables.has(row.table_id) : false,
        items: itemsByOrder.get(row.id) ?? [],
      }))
      // จอที่ผูกสถานี: ออเดอร์ที่ไม่มีรายการของสถานีตัวเองไม่ต้องเด้ง
      .filter((order) => scope.canSeeAll || order.items.length > 0)
  );
}
