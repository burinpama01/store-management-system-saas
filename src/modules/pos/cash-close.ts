/** ขั้นยืนยันตอนปิดรอบเงินสด — แยกออกมาเพื่อทดสอบได้โดยไม่ต้องเปิดหน้า POS */

/** ต่างตั้งแต่ยอดนี้ขึ้นไป (บาท) ต้องเขียนหมายเหตุก่อนปิดรอบ */
export const CASH_VARIANCE_NOTE_THRESHOLD = 100;

export interface CashCloseCheck {
  /** นับได้ − ควรมี (ปัดเป็นสตางค์) บวก = เกิน, ลบ = ขาด */
  variance: number;
  /** ยอดไม่ตรง → ต้องถามยืนยันทุกครั้ง */
  needsConfirm: boolean;
  /** ต่างมาก → ต้องมีหมายเหตุ */
  needsNote: boolean;
}

export function checkCashClose(counted: number, expected: number): CashCloseCheck {
  const satang = Math.round(counted * 100) - Math.round(expected * 100);
  return {
    variance: satang / 100,
    needsConfirm: satang !== 0,
    needsNote: Math.abs(satang) >= CASH_VARIANCE_NOTE_THRESHOLD * 100,
  };
}
