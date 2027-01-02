/**
 * เหตุผลที่พนักงานแตะเลือกตอนยกเลิกบิล ลบบิลพัก และปฏิเสธออเดอร์ QR
 * เก็บเป็นข้อความเดียวกับที่เห็นบนปุ่ม (รายงานรวมยอดตามข้อความนี้ได้) · "อื่นๆ" = พิมพ์เอง
 */
export const BILL_CANCEL_REASONS: readonly string[] = ["ลูกค้าเปลี่ยนใจ", "กดผิด", "คิดเงินซ้ำ", "ของหมด", "ทดลองขาย"];
export const TICKET_DELETE_REASONS: readonly string[] = ["ลูกค้าไม่มารับ", "ลูกค้าเปลี่ยนใจ", "กดผิด", "เก็บเงินในบิลอื่นแล้ว", "ทดลองขาย"];
export const QR_REJECT_REASONS: readonly string[] = ["ของหมด", "ครัวปิดแล้ว", "สั่งซ้ำ", "ลูกค้าเปลี่ยนใจ"];

export const MAX_REASON_LENGTH = 200;

/** ข้อความอัตโนมัติของเว็บรุ่นเก่า — ไม่ใช่เหตุผลของคน */
const LEGACY_AUTO_REASONS = new Set(["void_order", "ยกเลิกจาก POS bill history"]);

/** เหตุผลที่ใช้ได้ หรือ null (ว่าง / ข้อความอัตโนมัติ / คำนำหน้าที่สงวนให้ระบบ) */
export function normalizeReason(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim().slice(0, MAX_REASON_LENGTH).trim();
  if (!text || LEGACY_AUTO_REASONS.has(text) || text.toLowerCase().startsWith("system:")) return null;
  return text;
}

type DiscountSource = { discount?: number; discountNote?: string };

/**
 * ส่วนลดที่พนักงานให้เองแต่ไม่มีเหตุผล (ท้ายบิลหรือรายรายการ)
 * ไม่รวม GP ของแอปเดลิเวอรี คูปอง และของรางวัล — ระบบรู้ที่มาอยู่แล้ว
 */
export function missingDiscountReason(cart: DiscountSource & { deliveryGp?: unknown; items: DiscountSource[] }): boolean {
  if (!cart.deliveryGp && (cart.discount ?? 0) > 0 && !normalizeReason(cart.discountNote)) return true;
  return cart.items.some((item) => (item.discount ?? 0) > 0 && !normalizeReason(item.discountNote));
}

/** ส่วนลดท้ายบิลเดิมหรือไม่ — ใช้ตัดสินว่าคนที่ให้ส่วนลดยังเป็นคนเดิมที่พักบิลไว้ */
export function sameBillDiscount(
  a: { discount: number; discountType?: string; discountValue?: number },
  b: { discount: number; discountType?: string; discountValue?: number },
): boolean {
  if (!(a.discount > 0) || !(b.discount > 0)) return false;
  // ลดเป็น % : ยอดบาทขยับตามรายการ แต่ยังเป็นส่วนลดครั้งเดิม
  if (a.discountType === "percentage" && b.discountType === "percentage") return a.discountValue === b.discountValue;
  return (a.discountType ?? "amount") === (b.discountType ?? "amount") && a.discount === b.discount;
}
