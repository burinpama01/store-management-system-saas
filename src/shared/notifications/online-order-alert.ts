/**
 * เตือนออเดอร์ออนไลน์ต้องหยุดเองทุกเครื่องเมื่อมีเครื่องหนึ่งกดรับ/ยกเลิกแล้ว
 * กติกา: เอาออกเฉพาะเมื่อ "รู้แน่" ว่าออเดอร์พ้นสถานะรอรับ — ถามไม่สำเร็จ/ไม่รู้ผล = ร้องต่อ
 */
interface OnlineAlertItem {
  type: string;
  onlineOrderId?: string | null;
  /** เวลา (ms) ที่เริ่มแสดงบนเครื่องนี้ */
  shownAt: number;
}

const isOnlineAlert = (item: OnlineAlertItem) => item.type === "new_online_order" && Boolean(item.onlineOrderId);

/** รหัสออเดอร์ออนไลน์ที่เครื่องนี้ยังเตือนอยู่ (ส่งไปถามพร้อมรอบ polling เดิม) */
export function trackedOnlineOrderIds(items: readonly OnlineAlertItem[]): string[] {
  return [...new Set(items.filter(isOnlineAlert).map((item) => item.onlineOrderId as string))];
}

/** เอาเตือนของออเดอร์ที่เซิร์ฟเวอร์ยืนยันว่าพ้นสถานะรอรับแล้วออก */
export function dropResolvedOnlineAlerts<T extends OnlineAlertItem>(items: T[], resolvedIds: readonly string[]): T[] {
  const next = items.filter((item) => !(isOnlineAlert(item) && resolvedIds.includes(item.onlineOrderId as string)));
  return next.length === items.length ? items : next;
}

/** จำนวนสูงสุดที่ listAwaitingOnlineOrders คืน — ครบจำนวนนี้แปลว่ารายการอาจถูกตัด */
export const AWAITING_ONLINE_ORDERS_LIMIT = 20;

export interface AwaitingOnlineSnapshot {
  awaitingIds: string[];
  /** เวลาที่เริ่มถาม — ออเดอร์ที่เด้งหลังจากนั้นยังตัดสินจากคำตอบนี้ไม่ได้ */
  startedAt: number;
}

/** หน้า POS ถามรายการรอรับอยู่แล้ว — ใบที่ไม่อยู่ในรายการ (และเด้งก่อนเริ่มถาม) ถูกรับ/ยกเลิกไปแล้ว */
export function dropAlertsNotAwaiting<T extends OnlineAlertItem>(items: T[], snapshot: AwaitingOnlineSnapshot): T[] {
  if (snapshot.awaitingIds.length >= AWAITING_ONLINE_ORDERS_LIMIT) return items;
  const gone = items
    .filter((item) => isOnlineAlert(item) && item.shownAt < snapshot.startedAt && !snapshot.awaitingIds.includes(item.onlineOrderId as string))
    .map((item) => item.onlineOrderId as string);
  return gone.length === 0 ? items : dropResolvedOnlineAlerts(items, gone);
}
