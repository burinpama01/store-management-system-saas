/**
 * ค่า GP แอปเดลิเวอรี (สตางค์) สำหรับโชว์ยอดทันทีที่แตะปุ่ม — ยอดจริงเซิร์ฟเวอร์คิดซ้ำตอนรับชำระ
 * สำเนาของ percentOfSatang ใน src/modules/delivery-apps/gp.ts (Metro bundle ไฟล์นอกโฟลเดอร์แอปไม่ได้) มีเทสต์เทียบกัน
 */
export function cashRoundingSatang(receivedSatang: number, totalSatang: number): number {
  const diff = receivedSatang - totalSatang;
  return receivedSatang > 0 && Math.abs(diff) < 100 ? diff : 0;
}

/** สตางค์ → '฿46' หรือ '฿54.40' (ไม่พึ่ง locale ข้อความเว็บกับแอปจึงตรงกันทุกเครื่อง) */
function hintBaht(satang: number): string {
  const [whole, fraction] = (satang / 100).toFixed(2).split('.');
  return `฿${whole.replace(/\B(?=(\d{3})+$)/g, ',')}${fraction === '00' ? '' : `.${fraction}`}`;
}

/**
 * คำเตือนที่ช่องรับเงิน เมื่อบิลไรเดอร์จ่ายสดมีเศษสตางค์: ต้องใส่เงินที่ร้านได้จริงหลังทอน
 * (บิล 45.60 ไรเดอร์ให้ 100 ทอน 54 ถ้วน ต้องใส่ 46 — ใส่ 100 ระบบคิดเงินทอน 54.40 ลิ้นชักจะไม่ตรง) — สำเนาของเว็บ มีเทสต์เทียบกัน
 * คืน null เมื่อไม่ต้องเตือน: บิลลงตัว, ยอดที่ใส่เข้ากติการับตามจริงแล้ว, หรือเงินทอนลงตัวเป็นบาทถ้วน
 */
export function riderCashHint(receivedSatang: number | null, totalSatang: number): string | null {
  if (totalSatang <= 0 || totalSatang % 100 === 0) return null;
  const change = (receivedSatang ?? 0) - totalSatang;
  if (receivedSatang !== null && cashRoundingSatang(receivedSatang, totalSatang) !== 0) return null;
  if (receivedSatang !== null && change > 0) {
    if (change % 100 === 0) return null;
    const given = change - (change % 100);
    return `ถ้าทอน ${hintBaht(given)} ถ้วน ให้ใส่ ${hintBaht(receivedSatang - given)} ไม่ใช่ ${hintBaht(receivedSatang)} (ใส่ ${hintBaht(receivedSatang)} ระบบจะคิดเงินทอน ${hintBaht(change)})`;
  }
  const net = Math.ceil(totalSatang / 100) * 100;
  const note = (Math.floor(net / 10000) + 1) * 10000;
  return `บิลมีเศษสตางค์ ให้ใส่เงินที่ร้านได้จริงหลังทอน: ไรเดอร์ให้ ${hintBaht(net)} ใส่ ${hintBaht(net)} · ให้ ${hintBaht(note)} แล้วทอน ${hintBaht(note - net)} ถ้วน ใส่ ${hintBaht(net)} ไม่ใช่ ${hintBaht(note)}`;
}

export function gpSatang(subtotalSatang: number, gpPercent: number): number {
  return Math.round((subtotalSatang * Math.round(gpPercent * 100)) / 10000);
}
