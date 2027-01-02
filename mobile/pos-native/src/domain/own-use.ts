import type { NativeCountReason, NativeOwnUseEntry, NativeOwnUseItem, NativeOwnUseSaved } from '../../../../src/modules/native-pos/stock-contracts';
import type { Draft } from './cart';
import { number } from './stock';

/** ใช้เองได้เฉพาะบิลหน้าร้านที่ยังไม่มีอะไรผูกไว้ — null = ใช้ได้ · บิลโต๊ะ บิลพัก บิลที่สร้าง QR แล้วต้องไปทางเดิม */
export function ownUseBlocked(draft: Draft | null, state: { pending: boolean; table: boolean }): string | null {
  if (!draft?.lines.length) return 'เลือกเมนูก่อน';
  if (state.table) return 'บิลโต๊ะกดใช้เองไม่ได้';
  if (state.pending) return 'บิลนี้รอตรวจผลรับเงิน กดใช้เองไม่ได้';
  if (draft.parking || draft.resuming || draft.checkoutOperationId) return 'บิลที่พักไว้กดใช้เองไม่ได้';
  if (draft.lines.some(line => line.passId)) return 'บิลนี้ใช้แพ็กของลูกค้าอยู่ กดใช้เองไม่ได้';
  if (draft.lines.length > 30 || draft.lines.some(line => line.quantity > 100)) return 'รายการเยอะเกินไป แบ่งบันทึกทีละส่วน';
  return null;
}
/** ไม่ส่งราคา: เซิร์ฟเวอร์คิดวัตถุดิบตามสูตรเอง */
export const ownUseItems = (draft: Draft): NativeOwnUseItem[] => draft.lines.map(({ productId, variantId, optionIds, quantity }) => ({ productId, variantId, optionIds: [...optionIds], quantity }));
/** บิลเดิม = รหัสเดิม กดซ้ำหลังเน็ตหลุดจึงไม่ตัดสองรอบ */
export const ownUseKey = (draft: Draft): string => `${draft.storeId}:${draft.userId}:${draft.revision}:${JSON.stringify(ownUseItems(draft))}`;

export function ownUseDone(saved: NativeOwnUseSaved, name: string): string {
  if (saved.repeated) return 'รายการนี้บันทึกไปแล้วก่อนหน้านี้ ตรวจชื่อได้ที่หน้าสต็อก แท็บใช้เอง';
  return `บันทึกใช้เองของ ${name} แล้ว ไม่นับเป็นยอดขาย${saved.noRecipe.length ? ` · ${saved.noRecipe.join(', ')} ยังไม่มีสูตร จึงยังไม่ได้ตัดวัตถุดิบ` : ''}`;
}
export const ownUseTitle = (entry: NativeOwnUseEntry): string => `${[entry.name, ...entry.options].join(' ')} ${number(entry.quantity)} ${entry.unit}`;
export const ownUseDetail = (entry: NativeOwnUseEntry): string => `${entry.consumerName} · ${new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(entry.createdAt))} น.${entry.ownCup ? ' · แก้วส่วนตัว' : ''}`;

/** เหตุที่ของขาดตอนนับ — ใช้แยกของเสียในรายงาน */
export const COUNT_REASONS: Array<{ id: NativeCountReason; label: string }> = [
  { id: 'own_use', label: 'ใช้เองแต่ลืมบันทึก' }, { id: 'waste', label: 'หก เสีย หรือทิ้ง' }, { id: 'bill', label: 'บิลซื้อยังไม่ลง' }, { id: 'unknown', label: 'ไม่ทราบ' },
];
export const reasonText = (reason: NativeCountReason | null | undefined): string => COUNT_REASONS.find(item => item.id === reason)?.label ?? '';
