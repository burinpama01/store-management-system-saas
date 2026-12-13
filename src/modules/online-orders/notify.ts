import { notifyOwnerSafely } from "@/modules/notifications/dispatcher";
import { logSystemEvent } from "@/modules/system/event-log";
import type { CodCollectMethod } from "./core";
import { claimOnlineOrderNotification, getOnlineOrderById, type OnlineOrder } from "./repository";

const COD_METHOD_TEXT: Record<CodCollectMethod, string> = {
  cash: "เงินสด (ค้างที่คนส่ง — กดรับเงินคืนเมื่อได้เงิน)",
  bank_transfer: "โอน (ปิดบิลแล้ว)",
  beam: "Beam QR (ปิดบิลแล้ว)",
};

/**
 * แจ้งเจ้าของ/ผู้จัดการว่าไรเดอร์รับเงินเก็บปลายทางแล้ว — เรียกหลังเปลี่ยนสถานะเป็น "สำเร็จ" ได้จริงเท่านั้น
 * (เปลี่ยนสถานะเป็น CAS from→to จึงเกิดครั้งเดียวต่อออเดอร์ ไม่ต้องมีคอลัมน์กันซ้ำ)
 * push ถึงเฉพาะผู้บริหาร (cod_collected ไม่อยู่ใน STAFF_PUSH) · แคชเชียร์เห็นเงินสดค้างจากแถบบน POS แทน
 */
export function notifyCodCollected(
  order: Pick<OnlineOrder, "id" | "organizationId" | "storeId" | "orderCode" | "total" | "riderName">,
  method: CodCollectMethod,
  actorUserId: string,
): void {
  const rider = order.riderName?.trim() || "คนส่ง";
  const amount = `฿${order.total.toFixed(2)}`;
  notifyOwnerSafely({
    type: "cod_collected",
    organizationId: order.organizationId,
    storeId: order.storeId,
    title: `ไรเดอร์รับเงินแล้ว ${amount}`,
    message: `${rider} เก็บปลายทาง ${order.orderCode} · ${COD_METHOD_TEXT[method]}`,
    metadata: { onlineOrderId: order.id, orderNumber: order.orderCode, amount, rider, method: COD_METHOD_TEXT[method], codMethod: method },
  });
  void logSystemEvent({
    level: "info",
    source: "online-orders",
    action: "codCollectedNotify",
    message: `แจ้งร้าน: ${rider} รับเงินเก็บปลายทาง ${order.orderCode} ${amount} (${method})`,
    organizationId: order.organizationId,
    storeId: order.storeId,
    actorUserId,
    context: { onlineOrderId: order.id, total: order.total, codMethod: method },
  });
}

/**
 * แจ้งร้านว่ามีออเดอร์ออนไลน์ที่จ่ายแล้ว — ครั้งเดียวต่อออเดอร์ (claim notified_at)
 * เรียกได้จากทุกทาง: webhook Beam (ทางหลัก — ลูกค้าปิดหน้าไปแล้วก็ยังแจ้ง), ถาม Beam ผ่าน API, หน้าติดตามของลูกค้า
 */
export async function notifyOnlineOrderPaidOnce(orderOrId: OnlineOrder | string): Promise<boolean> {
  const order = typeof orderOrId === "string" ? await getOnlineOrderById(orderOrId) : orderOrId;
  if (!order || order.notifiedAt || (order.status !== "paid" && order.status !== "cod_pending")) return false;
  if (!(await claimOnlineOrderNotification(order.id))) return false;
  const fulfillment = order.fulfillment === "pickup" ? "รับที่ร้าน" : order.paymentMethod === "cod" ? "ส่งถึงบ้าน · เก็บเงินปลายทาง" : "ส่งถึงบ้าน";
  notifyOwnerSafely({
    type: "new_online_order",
    organizationId: order.organizationId,
    storeId: order.storeId,
    title: order.paymentMethod === "cod" ? "มีออเดอร์ออนไลน์ใหม่ (เก็บเงินปลายทาง)" : "มีออเดอร์ออนไลน์ใหม่ (จ่ายแล้ว)",
    message: `${fulfillment} ${order.orderCode} ยอด ${order.total.toFixed(2)}`,
    metadata: { onlineOrderId: order.id, orderNumber: order.orderCode, total: order.total, fulfillment, source: "online" },
  });
  void logSystemEvent({
    level: "info",
    source: "online-orders",
    action: "onlineOrderPaid",
    message: `คำสั่งซื้อออนไลน์ ${order.orderCode} ${order.paymentMethod === "cod" ? "เก็บเงินปลายทาง" : "จ่ายแล้ว"} — แจ้งร้าน`,
    organizationId: order.organizationId,
    storeId: order.storeId,
    context: { onlineOrderId: order.id, total: order.total },
  });
  return true;
}
