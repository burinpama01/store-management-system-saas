/**
 * ช่อง "เงินที่รับมา" ตอนรับเงินสด — กติกาเดียวกับเว็บ (src/modules/pos/cash-received.ts) มีเทสต์เทียบสองฝั่ง
 * สำเนาไว้ในแอปเพราะ Metro bundle ไฟล์นอกโฟลเดอร์แอปไม่ได้
 */
import { parseBaht } from './parity';

/** ธนบัตรที่มีปุ่มลัด (บาท) */
export const CASH_NOTES = [20, 50, 100, 500, 1000] as const;

/** สตางค์ → ข้อความในช่องกรอก ("120" หรือ "120.50") */
export const bahtText = (satang: number) => (satang % 100 === 0 ? String(satang / 100) : (satang / 100).toFixed(2));

/** กดปุ่มธนบัตร 1 ครั้ง = รับธนบัตรเพิ่ม 1 ใบ (ช่องว่างหรือกรอกไม่ถูก = เริ่มนับจาก 0) */
export const addCashNote = (received: string, note: number) => bahtText((parseBaht(received) ?? 0) + note * 100);

/** ยอดที่ยังขาด (สตางค์) — null เมื่อยังไม่ได้กรอก กรอกไม่ถูกรูปแบบ หรือรับครบแล้ว */
export function cashShortfall(received: string, totalSatang: number): number | null {
  const amount = parseBaht(received);
  return amount !== null && amount < totalSatang ? totalSatang - amount : null;
}
