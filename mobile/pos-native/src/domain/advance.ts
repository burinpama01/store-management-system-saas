import type { NativeMyAdvance, NativeMyAdvanceRow } from '../../../../src/modules/native-pos/parity-contracts';

export type AdvancePayMethod = 'cash' | 'transfer';
export type AdvanceData = Extract<NativeMyAdvance, { enabled: true }>;
export const ADVANCE_STATUS: Record<NativeMyAdvanceRow['status'], string> = { pending: 'รออนุมัติ', paid: 'จ่ายแล้ว', rejected: 'ไม่อนุมัติ', cancelled: 'ยกเลิก' };

const baht = (satang: number) => `฿${(satang / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "1,250.50" → 125050 สตางค์ (null = ไม่ใช่จำนวนเงิน) */
export function parseAdvanceAmount(text: string): number | null {
  const clean = text.replace(/[,\s]/g, '');
  if (!/^\d{1,8}(\.\d{0,2})?$/.test(clean)) return null;
  const satang = Math.round(Number(clean) * 100);
  return satang > 0 ? satang : null;
}
/** เงินสดไม่พอ = เหลือแค่โอน */
export const usableMethod = (data: Pick<AdvanceData, 'cashMaxSatang'>, chosen: AdvancePayMethod | null): AdvancePayMethod => (data.cashMaxSatang <= 0 ? 'transfer' : chosen ?? 'cash');
export const advanceMax = (data: Pick<AdvanceData, 'cashMaxSatang' | 'availableSatang'>, method: AdvancePayMethod): number => (method === 'cash' ? data.cashMaxSatang : data.availableSatang);
/** เหตุผลที่ยังขอเบิกไม่ได้ (null = ขอได้) — เงื่อนไขเดียวกับหน้าเว็บ */
export function advanceBlocked(data: Pick<AdvanceData, 'hasProfile' | 'blockedReason' | 'availableSatang'>): string | null {
  if (!data.hasProfile) return 'ยังไม่ได้ตั้งค่าจ้างของคุณ — ติดต่อผู้จัดการ';
  return data.blockedReason ?? (data.availableSatang > 0 ? null : 'ตอนนี้ยังเบิกไม่ได้');
}
/** ปุ่มลัด 25% / 50% ปัดลงเป็นบาทเต็ม และเต็มเพดาน */
export function quickAmounts(max: number): Array<{ label: string; satang: number }> {
  const part = [0.25, 0.5].map(f => Math.floor((max * f) / 100) * 100).filter(v => v > 0).map(satang => ({ label: baht(satang), satang }));
  return max > 0 ? [...part, { label: `เต็มเพดาน ${baht(max)}`, satang: max }] : [];
}
/** ตรวจก่อนส่ง (เซิร์ฟเวอร์ตรวจเพดานซ้ำเสมอ) */
export function advanceAmountError(satang: number | null, max: number): string | null {
  if (satang === null) return 'ใส่จำนวนเงินที่ต้องการเบิก';
  return satang > max ? `เบิกได้สูงสุด ${baht(max)}` : null;
}
export function cashHint(data: Pick<AdvanceData, 'cashMaxSatang' | 'availableSatang' | 'cashSessionOpen'>): string {
  if (data.cashMaxSatang <= 0) return 'ตอนนี้เงินสดในร้านไม่พอให้เบิก — เลือกรับเป็นเงินโอน';
  const text = data.cashMaxSatang < data.availableSatang ? `เงินสดเบิกได้สูงสุด ${baht(data.cashMaxSatang)} ตามเงินสดที่มีในร้านตอนนี้ · โอนเบิกได้ถึง ${baht(data.availableSatang)}` : 'เงินสดไม่เกินเงินสดที่มีในร้านตอนอนุมัติ';
  return data.cashSessionOpen ? text : `${text} · ร้านยังไม่เปิดรอบเงินสด ยอดเงินสดอาจไม่เป็นปัจจุบัน`;
}
