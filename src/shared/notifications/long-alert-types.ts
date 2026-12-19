/**
 * ชนิดแจ้งเตือนที่ใช้ "เสียงยาว" (alert_new_order / AlertNewOrder ~29 วิ ชุดเดียวกับแอป JDC)
 * เจ้าของกำหนด: 2026-12-19 ออเดอร์ออนไลน์ (หน้าเว็บสั่งออนไลน์ ส่งถึงบ้าน/รับเอง) + ออเดอร์ QR (โต๊ะ ไม่ใช่บุฟเฟต์)
 * ชนิดอื่น (บุฟเฟต์ / เดลิเวอรีจากแพลตฟอร์ม Connect / อื่น ๆ) ใช้เสียงเดิม
 * ใช้ร่วมกันทั้ง push (iOS sound / Android channel) และโปรแกรม StoreOS POS บน Windows
 */
export const LONG_ALERT_TYPES: ReadonlySet<string> = new Set(["new_online_order", "new_qr_order"]);

export function usesLongAlert(type: string): boolean {
  return LONG_ALERT_TYPES.has(type);
}
