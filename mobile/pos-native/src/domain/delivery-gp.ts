/**
 * ค่า GP แอปเดลิเวอรี (สตางค์) สำหรับโชว์ยอดทันทีที่แตะปุ่ม — ยอดจริงเซิร์ฟเวอร์คิดซ้ำตอนรับชำระ
 * สำเนาของ percentOfSatang ใน src/modules/delivery-apps/gp.ts (Metro bundle ไฟล์นอกโฟลเดอร์แอปไม่ได้) มีเทสต์เทียบกัน
 */
export function cashRoundingSatang(receivedSatang: number, totalSatang: number): number {
  const diff = receivedSatang - totalSatang;
  return receivedSatang > 0 && Math.abs(diff) < 100 ? diff : 0;
}

export function gpSatang(subtotalSatang: number, gpPercent: number): number {
  return Math.round((subtotalSatang * Math.round(gpPercent * 100)) / 10000);
}
