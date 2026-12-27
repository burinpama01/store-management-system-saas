/** รอรูป QR วาดเสร็จก่อนวาดใหม่ — ช่วงห่างเพิ่มขึ้น (4, 8, 16, 30 วิ) ไม่ให้ตัดรูปที่กำลังวาดช้า ๆ บนเครื่อง RAM น้อย */
export function qrRetryMs(attempt: number): number { return Math.min(30_000, 4_000 * 2 ** Math.min(attempt, 10)); }
/** วาดใหม่ครบเท่านี้แล้วยังไม่ขึ้น (~12 วิ) = บอกพนักงานว่า QR ไม่ขึ้น (ยังลองวาดต่อ) */
export const QR_FAILED_ATTEMPTS = 2;
