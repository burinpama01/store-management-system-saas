import type { NativeFinance, NativeFinanceBillOptions } from '../../../../src/modules/native-pos/parity-contracts';
import { parseAdvanceAmount } from './advance';

/** ตรงกับเพดานฝั่งเซิร์ฟเวอร์ (src/modules/native-pos/finance.ts) */
export const MAX_FINANCE_IMAGE_BASE64 = 4_000_000;
export const MAX_FINANCE_PHOTOS = 5;
export const FINANCE_BACK_DAYS = 31;
export type FinanceMode = 'expense' | 'income' | 'bill';
export type FinancePay = 'cash' | 'transfer';
export type BillPay = FinancePay | 'unpaid';
export type BillEvidence = 'receipt' | 'handwritten' | 'tax_invoice';
export const EVIDENCE_LABEL: Record<BillEvidence, string> = { receipt: 'ใบเสร็จ', handwritten: 'บิลเขียนมือ', tax_invoice: 'ใบกำกับภาษี' };
export const parseAmount = parseAdvanceAmount;

export const financeModes = (data: Pick<NativeFinance, 'bills'>): Array<{ id: FinanceMode; label: string }> => [
  { id: 'expense', label: 'รายจ่าย' }, { id: 'income', label: 'รายรับ' }, ...(data.bills ? [{ id: 'bill' as const, label: 'บิลซื้อวัตถุดิบ' }] : []),
];
/** เลื่อนวันที่ทีละวัน: ห้ามอนาคต และย้อนได้ไม่เกิน 31 วัน (null = เลื่อนไม่ได้) */
export function shiftFinanceDate(date: string, days: number, today: string): string | null {
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  const oldest = new Date(Date.parse(`${today}T00:00:00Z`) - FINANCE_BACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  return next > today || next < oldest ? null : next;
}
export function entryError(entry: { amount: string; categoryId: string | null }): string | null {
  if (parseAmount(entry.amount) === null) return 'ใส่จำนวนเงิน';
  return entry.categoryId ? null : 'เลือกหมวด';
}

export interface BillLine { key: string; ingredientId: string | null; categoryId: string | null; name: string; qty: string; unit: string; packSize: string; amount: string }
export const emptyBillLine = (key: string): BillLine => ({ key, ingredientId: null, categoryId: null, name: '', qty: '1', unit: '', packSize: '1', amount: '' });
const positive = (text: string): number | null => { const clean = text.replace(/[,\s]/g, ''); const value = Number(clean); return /^\d{1,7}(\.\d{1,4})?$/.test(clean) && value > 0 ? value : null; };
export const billTotalSatang = (lines: BillLine[]): number => lines.reduce((sum, line) => sum + (parseAmount(line.amount) ?? 0), 0);
/** ต้องมีรูปไหม — กติกาเดียวกับเว็บ: บิลเขียนมือเสมอ หรือเกินยอดที่กำหนดเมื่อเปิดแนบบิล */
export const billPhotoRequired = (options: Pick<NativeFinanceBillOptions, 'photoOverSatang'>, evidence: BillEvidence, totalSatang: number): boolean =>
  (options.photoOverSatang === null ? evidence === 'handwritten' : totalSatang > options.photoOverSatang);

export function billError(lines: BillLine[], photos: number, required: boolean): string | null {
  for (const [index, line] of lines.entries()) {
    const at = `รายการที่ ${index + 1}`;
    if (!line.ingredientId && !line.categoryId) return `${at}: เลือกวัตถุดิบหรือหมวดค่าใช้จ่าย`;
    if (positive(line.qty) === null) return `${at}: ใส่จำนวน`;
    if (line.ingredientId && positive(line.packSize) === null) return `${at}: ใส่ว่า 1 หน่วยบนบิลเท่ากับกี่หน่วยซื้อ`;
    if (parseAmount(line.amount) === null) return `${at}: ใส่ยอดเงินรวมของรายการ`;
  }
  return required && photos === 0 ? 'บิลนี้ต้องแนบรูปอย่างน้อย 1 รูป' : null;
}
export const toBillLines = (lines: BillLine[]) => lines.map(line => ({
  ingredientId: line.ingredientId, categoryId: line.categoryId, name: line.name, qty: positive(line.qty)!, unit: line.unit.trim(),
  packSize: line.ingredientId ? positive(line.packSize)! : 1, amountSatang: parseAmount(line.amount)!,
}));
/** ค้นวัตถุดิบ/หมวดในบิล — แสดงไม่เกิน 12 ตัว ไม่ให้หน้ายาว */
export function searchTargets(options: NativeFinanceBillOptions, text: string) {
  const needle = text.trim().toLocaleLowerCase('th'); const hit = (name: string) => !needle || name.toLocaleLowerCase('th').includes(needle);
  return [
    ...options.ingredients.filter(i => hit(i.name)).map(i => ({ kind: 'ingredient' as const, id: i.id, name: i.name, unit: i.unit })),
    ...options.categories.filter(c => hit(c.name)).map(c => ({ kind: 'category' as const, id: c.id, name: c.name, unit: '' })),
  ].slice(0, 12);
}
