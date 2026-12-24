/**
 * กติกาปิดกะเงินสด — ต้องตรงกับเว็บ (src/modules/pos/cash-close.ts) มีเทสต์เทียบสองฝั่ง
 * สำเนาไว้ในแอปเพราะ Metro bundle ไฟล์นอกโฟลเดอร์แอปไม่ได้
 */

/** ต่างตั้งแต่ยอดนี้ขึ้นไป (สตางค์) ต้องเขียนหมายเหตุก่อนปิดกะ */
export const CASH_VARIANCE_NOTE_SATANG = 10000;

export function checkCashClose(countedSatang: number, expectedSatang: number, note: string) {
  const varianceSatang = countedSatang - expectedSatang;
  return { varianceSatang, noteMissing: Math.abs(varianceSatang) >= CASH_VARIANCE_NOTE_SATANG && !note.trim() };
}
