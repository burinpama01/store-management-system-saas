import type { NativeBuyBought, NativeBuyItem, NativeBuyList, NativeBuySubmit } from '../../../../src/modules/native-pos/ops-contracts';
import { parseAmount } from './finance';
import { number, parseQty, qtyText, singleUnit } from './stock';

/** รายการออกไปซื้อในเช็กลิสต์ — เซิร์ฟเวอร์คิดจำนวนและตรวจซ้ำทุกข้อ ที่นี่แค่ช่วยกรอก */
export type BuyDraft = { qty: string; unit: 'purchase' | 'usage'; amount: string };
export type BuyPay = NativeBuySubmit['pay'];
export const BUY_PAYS: Array<{ id: BuyPay; label: string }> = [{ id: 'cash', label: 'เงินสดจากลิ้นชัก' }, { id: 'transfer', label: 'โอน' }, { id: 'unpaid', label: 'ค้างจ่าย' }];
const SIDE = { bar: 'บาร์', kitchen: 'ครัว' } as const;
const round4 = (value: number) => Math.round((value + Number.EPSILON) * 10_000) / 10_000;

/** เริ่มด้วยจำนวนที่ระบบแนะนำ เป็นหน่วยซื้อ */
export const newBuyDraft = (item: NativeBuyItem): BuyDraft => ({ qty: String(round4(item.qty / item.usagePerPurchase)), unit: 'purchase', amount: '' });
export const buyTitle = (item: NativeBuyItem) => `${item.name} ${qtyText(item.qty, item)}`;
export function buyDetail(item: NativeBuyItem): string {
  return [`ฝั่ง${SIDE[item.side]}`, item.kind === 'backup' ? 'ของที่สั่งไว้มาไม่ทัน' : null, item.note].filter(Boolean).join(' · ');
}
export function buyAlert(item: Pick<NativeBuyItem, 'waitingDays' | 'returned'>): string | null {
  const waiting = item.waitingDays < 1 ? null : item.waitingDays === 1 ? 'ค้างจากเมื่อวาน' : `ค้าง ${number(item.waitingDays)} วัน`;
  return [waiting, item.returned ? 'บิลก่อนหน้าไม่ผ่าน' : null].filter(Boolean).join(' · ') || null;
}
export const boughtText = (item: NativeBuyBought) => `${item.name} ${qtyText(item.qty, item)} · ${item.approved ? 'ซื้อแล้ว เข้าสต็อกแล้ว' : 'ซื้อแล้ว รออนุมัติ'} · ${item.boughtByName}`;
/** หน่วยให้เลือกตอนกรอก: หน่วยเดียวกันไม่ต้องเลือก */
export const buyUnits = (item: NativeBuyItem) => (singleUnit(item) ? [] : [{ id: 'purchase' as const, label: item.purchaseUnit }, { id: 'usage' as const, label: item.usageUnit }]);

export const buyTotalSatang = (drafts: BuyDraft[]) => drafts.reduce((sum, draft) => sum + (parseAmount(draft.amount) ?? 0), 0);
export const buyNeedsPhoto = (list: Pick<NativeBuyList, 'photoOverSatang'>, handwritten: boolean, totalSatang: number) => handwritten || totalSatang > list.photoOverSatang;

/** รายการของเช็กลิสต์ชุดนี้ · ชุดที่ไม่มีวันนี้รวมไว้ที่ null จะได้ไม่หาย */
export function buyFor(list: NativeBuyList | null, templateId: string | null, today: string[]) {
  const here = (row: { templateId: string | null }) => (row.templateId && today.includes(row.templateId) ? row.templateId : null) === templateId;
  return { items: list?.items.filter(here) ?? [], bought: list?.bought.filter(here) ?? [] };
}

/** ตรวจก่อนส่ง — คืนสิ่งที่ขาด หรือบรรทัดที่พร้อมส่ง */
export function prepareBuy(items: NativeBuyItem[], drafts: Record<string, BuyDraft>, photos: number, photoRequired: boolean): { error: string } | { lines: NativeBuySubmit['lines'] } {
  const picked = items.filter(item => drafts[item.itemId]);
  if (!picked.length) return { error: 'ติ๊กของที่ซื้อมาก่อน' };
  const lines: NativeBuySubmit['lines'] = [];
  for (const item of picked) {
    const draft = drafts[item.itemId]!; const qty = parseQty(draft.qty); const amountSatang = parseAmount(draft.amount);
    if (!qty) return { error: `${item.name}: ใส่จำนวนที่ซื้อจริง` };
    if (!amountSatang) return { error: `${item.name}: ใส่เงินที่จ่ายจริง` };
    lines.push({ itemId: item.itemId, qty, unit: draft.unit, amountSatang });
  }
  if (photoRequired && !photos) return { error: 'ถ่ายรูปใบเสร็จก่อน' };
  return { lines };
}
