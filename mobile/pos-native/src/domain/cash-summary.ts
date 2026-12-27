import { cashShortfall } from './cash-received';
import { cashRoundingSatang } from './delivery-gp';
import { parseBaht } from './parity';

const baht = (satang: number) => `฿${(satang / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** บรรทัดเหนือปุ่มยืนยัน: เงินรับ/ทอน เห็นตลอดแม้ช่องกรอกถูกเลื่อนพ้นจอ (กติกาเดียวกับ CashReceived) */
export function cashSummary(received: string, totalSatang: number, allowRounding = false): string {
  const amount = parseBaht(received);
  if (amount === null) return 'ยังไม่ได้กรอกเงินที่รับมา';
  if (allowRounding && cashRoundingSatang(amount, totalSatang)) return `รับ ${baht(amount)} · ไม่ต้องทอน`;
  const short = cashShortfall(received, totalSatang);
  return short !== null ? `รับ ${baht(amount)} · ขาด ${baht(short)}` : `รับ ${baht(amount)} · ทอน ${baht(amount - totalSatang)}`;
}
