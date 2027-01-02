import type { NativeBillScan, NativeFinance, NativeFinanceBillOptions } from '../../../../src/modules/native-pos/parity-contracts';
import { parseAdvanceAmount } from './advance';
import { packFromSize, parseSize, sizeUnitOf, sizeUnitsFor, sizeWarning, unitWithSize, unitWithoutSize, type SizedIngredient, type SizeUnit } from './bill-units';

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

export interface BillLine {
  key: string; ingredientId: string | null; categoryId: string | null;
  /** ชื่อวัตถุดิบหรือหมวดที่เลือก */
  name: string;
  /** ชื่อตามที่เขียนบนบิล (AI อ่าน) เก็บไว้ให้จับคู่ได้เองครั้งหน้า · ว่าง = ใช้ชื่อที่เลือก */
  rawName: string;
  qty: string; unit: string;
  /** 1 หน่วยบนบิล = กี่หน่วยซื้อ */
  packSize: string;
  /** ขนาดที่เขียนบนขวดหรือถุง เช่น 2 ลิตร · sizeUnit ว่าง = กรอกเป็นหน่วยซื้อตรง ๆ */
  size: string; sizeUnit: SizeUnit | '';
  amount: string;
  /** AI อ่านแล้วไม่แน่ใจ คนต้องกดยืนยันก่อนส่ง */
  check: boolean;
}
export const emptyBillLine = (key: string): BillLine => ({ key, ingredientId: null, categoryId: null, name: '', rawName: '', qty: '1', unit: '', packSize: '1', size: '', sizeUnit: '', amount: '', check: false });
export const isBlankBillLine = (line: BillLine): boolean => !line.ingredientId && !line.categoryId && !line.rawName && !line.amount.trim();
const positive = (text: string): number | null => { const clean = text.replace(/[,\s]/g, ''); const value = Number(clean); return /^\d{1,7}(\.\d{1,4})?$/.test(clean) && value > 0 ? value : null; };
/** ของแถมยอด 0 ได้ */
const lineAmount = (text: string): number | null => (/^0+(\.0{1,2})?$/.test(text.trim()) ? 0 : parseAmount(text));
export const billTotalSatang = (lines: BillLine[]): number => lines.reduce((sum, line) => sum + (parseAmount(line.amount) ?? 0), 0);
export const billNetSatang = (lines: BillLine[], discountSatang: number, vatSatang: number): number => billTotalSatang(lines) - discountSatang + vatSatang;
/** ต้องมีรูปไหม — กติกาเดียวกับเว็บ: บิลเขียนมือเสมอ หรือเกินยอดที่กำหนดเมื่อเปิดแนบบิล */
export const billPhotoRequired = (options: Pick<NativeFinanceBillOptions, 'photoOverSatang'>, evidence: BillEvidence, totalSatang: number): boolean =>
  (options.photoOverSatang === null ? evidence === 'handwritten' : totalSatang > options.photoOverSatang);

export type BillIngredient = NativeFinanceBillOptions['ingredients'][number];
/** เซิร์ฟเวอร์รุ่นเก่าไม่ส่งหน่วยใช้ = เลือก มล./ลิตร ไม่ได้ กรอกเป็นหน่วยซื้อเหมือนเดิม */
const sized = (ingredient: BillIngredient | undefined): SizedIngredient | null =>
  (ingredient?.usageUnit && (ingredient.usagePerPurchase ?? 0) > 0 ? { purchaseUnit: ingredient.unit, usageUnit: ingredient.usageUnit, usagePerPurchase: ingredient.usagePerPurchase! } : null);
/** หน่วยขนาดที่เลือกได้ นอกจากหน่วยซื้อเอง เช่น นมซื้อเป็นลิตร → มล. */
export function billSizeUnits(ingredient: BillIngredient | undefined): SizeUnit[] {
  const info = sized(ingredient);
  return info ? sizeUnitsFor(info).filter(unit => unit !== sizeUnitOf(info.purchaseUnit)) : [];
}
export const pickBillTarget = (line: BillLine, target: { kind: 'ingredient' | 'category'; id: string; name: string; unit: string }): BillLine => ({
  ...line, ingredientId: target.kind === 'ingredient' ? target.id : null, categoryId: target.kind === 'category' ? target.id : null, name: target.name,
  // ชื่อหน่วยที่ AI อ่านมาแล้วคงไว้ แต่ขนาดเดิมเป็นของวัตถุดิบตัวเก่า ต้องใส่ใหม่
  unit: line.rawName && line.unit ? line.unit : target.unit, packSize: target.kind === 'ingredient' && line.rawName && line.unit && line.unit !== target.unit ? '' : '1', size: '', sizeUnit: '', check: false,
});
export function changeBillSize(line: BillLine, text: string, unit: SizeUnit | '', ingredient: BillIngredient | undefined): BillLine {
  const info = sized(ingredient);
  if (!unit || !info) return { ...line, packSize: text, size: '', sizeUnit: '' };
  const pack = packFromSize(positive(text) ?? 0, unit, info);
  return { ...line, size: text, sizeUnit: unit, packSize: pack === null ? '' : String(pack) };
}
/** แตะขนาดที่เคยซื้อ */
export function pickBillSize(line: BillLine, known: { billUnit: string; packSize: number }): BillLine {
  const size = parseSize(known.billUnit);
  return { ...line, unit: unitWithoutSize(known.billUnit), packSize: String(known.packSize), size: size ? String(size.size) : '', sizeUnit: size ? size.unit : '' };
}
export const billSizeText = (line: BillLine): string => (line.sizeUnit ? line.size : line.packSize);
const show = (value: number) => value.toLocaleString('th-TH', { maximumFractionDigits: 2 });
/** "รวม 6,000 มล. ตก 47.50 บาท/ลิตร" ให้คนเห็นก่อนส่งว่าหน่วยถูก (null = ยังกรอกไม่ครบ) */
export function billLineInfo(line: BillLine, ingredient: BillIngredient | undefined): string | null {
  const info = sized(ingredient); const qty = positive(line.qty); const pack = positive(line.packSize);
  if (!info || qty === null || pack === null) return null;
  const amount = parseAmount(line.amount);
  return `รวม ${show(qty * pack * info.usagePerPurchase)} ${info.usageUnit}${amount ? ` ตก ${show(amount / 100 / (qty * pack))} บาท/${info.purchaseUnit}` : ''}`;
}
export function billSizeWarning(line: BillLine, ingredient: BillIngredient | undefined): string | null {
  const unit = line.sizeUnit || sizeUnitOf(ingredient?.unit); const value = positive(billSizeText(line));
  return unit && value !== null ? sizeWarning(value, unit) : null;
}

export function billError(lines: BillLine[], photos: number, required: boolean): string | null {
  for (const [index, line] of lines.entries()) {
    const at = `รายการที่ ${index + 1}`;
    if (!line.ingredientId && !line.categoryId) return `${at}: เลือกวัตถุดิบหรือหมวดค่าใช้จ่าย`;
    if (positive(line.qty) === null) return `${at}: ใส่จำนวน`;
    if (line.ingredientId && positive(line.packSize) === null) return `${at}: ใส่ว่า 1 ${line.unit || 'หน่วยบนบิล'} ขนาดเท่าไร`;
    if (lineAmount(line.amount) === null) return `${at}: ใส่ยอดเงินรวมของรายการ`;
    if (line.check) return `${at}: ตรวจแล้วกด "ถูกต้อง" ก่อนส่ง`;
  }
  return required && photos === 0 ? 'บิลนี้ต้องแนบรูปอย่างน้อย 1 รูป' : null;
}
export const toBillLines = (lines: BillLine[]) => lines.map(line => {
  const size = line.ingredientId && line.sizeUnit ? positive(line.size) : null;
  return {
    ingredientId: line.ingredientId, categoryId: line.categoryId, name: line.rawName.trim() || line.name, qty: positive(line.qty)!,
    // เก็บขนาดไว้กับชื่อหน่วย ครั้งหน้าแตะเลือกขนาดเดิมได้
    unit: size && line.sizeUnit ? unitWithSize(line.unit, size, line.sizeUnit) : line.unit.trim(),
    packSize: line.ingredientId ? positive(line.packSize)! : 1, amountSatang: lineAmount(line.amount)!,
  };
});

const sameBillLine = (a: BillLine, b: BillLine) => (a.rawName || a.name).replace(/\s/g, '') === (b.rawName || b.name).replace(/\s/g, '') && positive(a.qty) === positive(b.qty) && parseAmount(a.amount) === parseAmount(b.amount);
/** ผล AI → บรรทัดในฟอร์ม · มีของเดิมอยู่ = ต่อท้าย บรรทัดที่ซ้ำกับรูปก่อนให้คนตัดสิน ไม่ลบเอง */
export function mergeScan(current: BillLine[], scan: Pick<NativeBillScan, 'lines'>, newKey: () => string): { lines: BillLine[]; repeated: number } {
  const kept = current.filter(line => !isBlankBillLine(line));
  const added = scan.lines.map((line): BillLine => ({ ...line, key: newKey(), sizeUnit: sizeUnitOf(line.sizeUnit) ?? '' }));
  let repeated = 0;
  const merged = added.map(line => { if (!kept.some(old => sameBillLine(old, line))) return line; repeated += 1; return { ...line, check: true }; });
  const lines = [...kept, ...merged];
  return { lines: lines.length ? lines : [emptyBillLine(newKey())], repeated };
}
/** ยอดในฟอร์มต่างจากยอดบนบิลเกิน 1 บาท → ต้องเตือน */
export const scanTotalWarning = (netSatang: number, totalSatang: number | null): string | null =>
  (totalSatang === null ? 'อ่านยอดรวมบนบิลไม่ได้ เทียบยอดกับบิลก่อนส่ง'
    : Math.abs(netSatang - totalSatang) <= 100 ? null : `รวมรายการได้ ${show(netSatang / 100)} บาท แต่ยอดบนบิล ${show(totalSatang / 100)} บาท ตรวจก่อนส่ง`);

/** หมายเหตุรายจ่ายเอ่ยถึงวัตถุดิบ → ชวนไปลงที่บิลซื้อ ยอดจะได้เข้าคลัง (null = ไม่ต้องชวน) */
export function ingredientInNote(note: string, options: Pick<NativeFinanceBillOptions, 'ingredients'> | null): string | null {
  const text = note.toLocaleLowerCase('th').replace(/\s+/g, '');
  if (!text) return null;
  const hit = (options?.ingredients ?? []).map(item => item.name).filter(name => { const key = name.toLocaleLowerCase('th').replace(/\s+/g, ''); return key.length >= 2 && text.includes(key); }).sort((a, b) => b.length - a.length)[0];
  return hit ?? (text.includes('วัตถุดิบ') ? 'วัตถุดิบ' : null);
}
/** ค้นวัตถุดิบ/หมวดในบิล — แสดงไม่เกิน 12 ตัว ไม่ให้หน้ายาว */
export function searchTargets(options: NativeFinanceBillOptions, text: string) {
  const needle = text.trim().toLocaleLowerCase('th'); const hit = (name: string) => !needle || name.toLocaleLowerCase('th').includes(needle);
  return [
    ...options.ingredients.filter(i => hit(i.name)).map(i => ({ kind: 'ingredient' as const, id: i.id, name: i.name, unit: i.unit })),
    ...options.categories.filter(c => hit(c.name)).map(c => ({ kind: 'category' as const, id: c.id, name: c.name, unit: '' })),
  ].slice(0, 12);
}
