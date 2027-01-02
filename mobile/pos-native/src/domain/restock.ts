import type { NativeRestock, NativeRestockItem, NativeRestockOrder, NativeRestockShort, NativeRestockUnits } from '../../../../src/modules/native-pos/stock-contracts';
import { number, parseQty, qtyText, singleUnit } from './stock';

/** ต้องสั่ง/ของที่สั่งแล้วรอ — ตัวเลขมาจากเซิร์ฟเวอร์ ที่นี่แปลงหน่วยและวันที่ */
const round4 = (value: number) => Math.round((value + Number.EPSILON) * 10_000) / 10_000;
export const MAX_WAIT_DAYS = 365;

export const dayText = (iso: string) => new Intl.DateTimeFormat('th-TH', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
/** เลื่อนวัน: ไม่ก่อนวันนี้ ไม่เกินหนึ่งปี */
export function moveDay(iso: string, days: number, today: string): string {
  const start = Date.parse(`${today}T00:00:00Z`); const next = Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000;
  return new Date(Math.min(Math.max(next, start), start + MAX_WAIT_DAYS * 86_400_000)).toISOString().slice(0, 10);
}
/** ช่องกรอกเป็นหน่วยซื้อ · เซิร์ฟเวอร์เก็บหน่วยใช้ */
export const toField = (qty: number, unit: NativeRestockUnits) => String(round4(qty / (singleUnit(unit) ? 1 : unit.usagePerPurchase)));
export function fromField(text: string, unit: NativeRestockUnits): number | null {
  const typed = parseQty(text);
  return typed ? round4(typed * (singleUnit(unit) ? 1 : unit.usagePerPurchase)) : null;
}
export const fieldUnit = (unit: NativeRestockUnits) => (singleUnit(unit) ? unit.usageUnit : unit.purchaseUnit);

export const restockCount = (data: NativeRestock | null) => (data ? data.buy.length + data.orders.filter(order => order.overdueDays > 0).length : 0);
export const buyLine = (item: NativeRestockItem) => [
  item.out ? 'หมด' : `เหลือ ${qtyText(item.level, item)}`,
  item.minQty === null ? null : `ขั้นต่ำ ${qtyText(item.minQty, item)}`,
  item.incomingQty > 0 ? `กำลังมา ${qtyText(item.incomingQty, item)}` : null,
  item.supplierName,
  item.source === 'supplier' ? `รอ ${number(item.leadDays)} วัน` : null,
].filter(Boolean).join(' · ');
export const shortLine = (item: NativeRestockShort) => `ของถึง ${dayText(item.expectedOn)} แต่จะหมดก่อนราว ${number(item.days)} วัน${item.backup ? ` · ซื้อใกล้ร้าน ${qtyText(item.qty, item)}${item.note ? ` (${item.note})` : ''}` : ''}`;
export const orderLine = (order: NativeRestockOrder) => [`ถึง ${dayText(order.expectedOn)}`, order.from, order.receivedQty > 0 ? `รับแล้ว ${qtyText(order.receivedQty, order)}` : null, order.note].filter(Boolean).join(' · ');
