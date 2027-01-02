import type { NativeCountFrequency, NativeCountSide, NativePendingCount, NativeStockBadge, NativeStockItem, NativeStockUnits } from '../../../../src/modules/native-pos/stock-contracts';

/** ถามตัวเลขจุดแดงทุก 5 นาที ขณะแอปเปิดอยู่ (บันทึก/อนุมัติแล้วถามใหม่ทันที) */
export const STOCK_POLL_MS = 5 * 60_000;
export const EMPTY_STOCK_BADGE: NativeStockBadge = { due: 0, low: 0, lowNames: [], pending: 0 };
export const FREQUENCIES: Array<{ id: NativeCountFrequency; label: string; round: string }> = [
  { id: 'daily', label: 'รายวัน', round: 'วันนี้' },
  { id: 'weekly', label: 'รายอาทิตย์', round: 'อาทิตย์นี้' },
  { id: 'monthly', label: 'รายเดือน', round: 'เดือนนี้' },
];
export const SIDE_LABEL: Record<NativeCountSide, string> = { bar: 'บาร์', kitchen: 'ครัว', all: 'รวมทั้งร้าน' };

const round4 = (value: number) => Math.round((value + Number.EPSILON) * 10_000) / 10_000;
export const number = (value: number) => value.toLocaleString('th-TH', { maximumFractionDigits: 2 });

/** ช่องกรอกจำนวน: ว่าง = null · ติดลบ/ตัวอักษร = NaN */
export function parseQty(text: string): number | null {
  const clean = text.replace(/[,\s]/g, '');
  if (!clean) return null;
  return /^\d{1,8}(\.\d{0,4})?$/.test(clean) ? Number(clean) : NaN;
}
/** 1 หน่วยซื้อ = 1 หน่วยใช้ (ขนมชิ้น แก้วสีแดง) หรือชื่อหน่วยเดียวกัน (นม ml/ml) กรอกช่องเดียว */
export const singleUnit = (unit: NativeStockUnits) => unit.usagePerPurchase === 1 || unit.purchaseUnit.trim() === unit.usageUnit.trim();
/** ยอดที่นับ (หน่วยใช้) จากช่องหน่วยเต็มกับช่องเศษ — null = ยังไม่กรอก · undefined = กรอกผิด */
export function countedQty(full: string, rest: string, unit: NativeStockUnits): number | null | undefined {
  const a = singleUnit(unit) ? null : parseQty(full); const b = parseQty(rest);
  if (Number.isNaN(a) || Number.isNaN(b)) return undefined;
  if (a === null && b === null) return null;
  return round4((a ?? 0) * unit.usagePerPurchase + (b ?? 0));
}
/** 3400 กรัม → "3 ถุง 400 กรัม" · ไม่ครบหน่วยซื้อ → "400 กรัม" */
export function qtyText(qty: number, unit: NativeStockUnits): string {
  if (singleUnit(unit) || Math.abs(qty) < unit.usagePerPurchase) return `${number(qty)} ${unit.usageUnit}`;
  const sign = qty < 0 ? '-' : ''; const size = Math.abs(qty);
  const full = Math.floor(round4(size / unit.usagePerPurchase)); const rest = round4(size - full * unit.usagePerPurchase);
  return `${sign}${number(full)} ${unit.purchaseUnit}${rest > 0 ? ` ${number(rest)} ${unit.usageUnit}` : ''}`;
}

export type CountTask = { key: string; item: NativeStockItem; side: NativeCountSide; done: boolean };
/** รายการนับของรอบ: วัตถุดิบละหนึ่งแถวต่อฝั่ง ที่ยังไม่นับขึ้นก่อน · เลือกฝั่งแล้วยังเห็นของที่นับรวมทั้งร้าน */
export function countTasks(items: NativeStockItem[], frequency: NativeCountFrequency, side: NativeCountSide | null): CountTask[] {
  const tasks = items.filter(item => item.round === frequency).flatMap(item => item.sides
    .filter(value => side === null || value === side || value === 'all')
    .map(value => ({ key: `${item.ingredientId}:${value}`, item, side: value, done: !item.dueSides.includes(value) })));
  return [...tasks.filter(task => !task.done), ...tasks.filter(task => task.done)];
}
export const dueCount = (items: NativeStockItem[], frequency: NativeCountFrequency) => items.filter(item => item.round === frequency && item.dueSides.length > 0).length;
const label = (frequency: NativeCountFrequency | null) => FREQUENCIES.find(value => value.id === frequency)?.label ?? '';
/** ของในหมวดนี้ที่ตอนนี้ขึ้นไปนับรายวันแทน */
export const movedUp = (items: NativeStockItem[], frequency: NativeCountFrequency) => items.filter(item => item.frequency === frequency && frequency !== 'daily' && item.round === 'daily').length;
/** บอกพนักงานว่าทำไมของชิ้นนี้อยู่รอบนี้ (null = อยู่หมวดของตัวเอง) */
export function movedText(item: NativeStockItem): string | null {
  if (!item.moved) return null;
  if (item.moved === 'started') return `นับค้างไว้ ครบแล้วย้ายไป${label(item.frequency)}`;
  const why = item.moved === 'out' ? 'ของหมด' : item.moved === 'low' ? 'ใกล้หมด' : `ใช้เร็ว ${(item.daysLeft ?? 0) < 1 ? 'อาจหมดวันนี้' : `เหลือใช้ราว ${Math.floor(item.daysLeft!)} วัน`}`;
  return `ขึ้นจาก${label(item.frequency)}: ${why}`;
}
export const hasSides = (items: NativeStockItem[]) => items.some(item => item.sides.some(side => side !== 'all'));
/** ปุ่ม "ตรงกับระบบ" ใช้ได้เมื่อรู้ยอดและนับครั้งเดียวจบ — ของสองฝั่งระบบรู้แค่ยอดรวม ต้องกรอกเอง */
export const canConfirmSame = (item: NativeStockItem): item is NativeStockItem & { onHand: number } => item.onHand !== null && item.onHand >= 0 && item.sides.length === 1;

export function taskStatus(task: CountTask): string {
  const { item, side } = task;
  if (!task.done) return item.status === 'rejected' ? 'ผู้จัดการให้นับใหม่' : 'ยังไม่นับ';
  const entry = item.entries.find(value => value.side === side);
  const qty = entry ? `นับได้ ${qtyText(entry.qty, item)} โดย ${entry.countedByName}` : 'นับแล้ว';
  const state = item.status === 'open' ? `รออีกฝั่งนับ (${item.dueSides.map(value => SIDE_LABEL[value]).join(', ')})` : item.status === 'pending' ? 'รออนุมัติ' : item.status === 'matched' ? 'ตรงกับระบบ' : item.status === 'approved' ? 'อนุมัติแล้ว' : 'มียอดใหม่กว่าแล้ว';
  return `${qty} · ${state}`;
}

/** ของหมดขึ้นก่อน แล้วตามด้วยใกล้หมด */
export const lowItems = (items: NativeStockItem[]) => [...items.filter(item => item.low === 'out'), ...items.filter(item => item.low === 'low')];
export function lowText(item: NativeStockItem): string {
  const min = item.minQty === null ? '' : ` · ขั้นต่ำ ${qtyText(item.minQty, item)}`;
  return item.low === 'out' ? `หมด${min}` : `เหลือ ${qtyText(item.level ?? 0, item)}${min}`;
}
/** แถบเตือนบนหน้าขาย (null = ไม่ขึ้น) */
export function lowBarText(badge: NativeStockBadge): string | null {
  if (badge.low <= 0) return null;
  const more = badge.low - badge.lowNames.length;
  return `ของใกล้หมด ${badge.low} รายการ${badge.lowNames.length ? `: ${badge.lowNames.join(', ')}${more > 0 ? ` และอีก ${more}` : ''}` : ''}`;
}
/** จุดแดงของสต็อก: งานนับรายวันที่เหลือ + ผลนับที่ผู้จัดการต้องตรวจ */
export const stockTodo = (badge: NativeStockBadge) => badge.due + badge.pending;

export function diffText(count: NativePendingCount): string {
  if (count.systemQty === null) return 'ยังไม่มียอดในระบบ อนุมัติแล้วจะเป็นยอดเริ่มต้น';
  const diff = round4(count.countedQty - count.systemQty);
  const now = `ในระบบ ${qtyText(count.systemQty, count)}`;
  return diff === 0 ? `${now} · ตรงกัน` : `${now} · ${diff > 0 ? 'เกิน' : 'ขาด'} ${qtyText(Math.abs(diff), count)}`;
}
export const approvable = (pending: NativePendingCount[]) => pending.filter(count => !count.isOwn);
