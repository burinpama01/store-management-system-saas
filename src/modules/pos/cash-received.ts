/** ช่อง "รับเงินมา" ของหน้าชำระเงินสด — แยกออกมาเพื่อทดสอบได้โดยไม่ต้องเปิดหน้า POS */

/** ธนบัตรที่มีปุ่มลัด (บาท) */
export const CASH_NOTES = Object.freeze([20, 50, 100, 500, 1000] as const);

const toSatang = (baht: number) => Math.round(baht * 100);

/** กดปุ่มธนบัตร 1 ครั้ง = รับธนบัตรเพิ่ม 1 ใบ (คิดเป็นสตางค์กันทศนิยมเพี้ยน) */
export function addCashNote(received: string, note: number): string {
  const current = Number.parseFloat(received);
  return String((toSatang(Number.isFinite(current) ? current : 0) + toSatang(note)) / 100);
}

/** ยอดที่ยังขาด — null เมื่อยังไม่ได้กรอก (ห้ามเตือนก่อนกรอก) หรือรับครบแล้ว */
export function cashShortfall(received: string, total: number): number | null {
  if (received.trim() === "") return null;
  const amount = Number.parseFloat(received);
  const short = toSatang(total) - toSatang(Number.isFinite(amount) ? amount : 0);
  return short > 0 ? short / 100 : null;
}
