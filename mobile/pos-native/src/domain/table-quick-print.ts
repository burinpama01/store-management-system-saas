import type { NativeQuickPrintKind, NativeTableBillOrder } from '../../../../src/modules/native-pos/parity-contracts';

export type QuickPrintSelection = { kind: Exclude<NativeQuickPrintKind, 'kitchen-copy'> } | { kind: 'kitchen-copy'; orderId: string };

/** สำเนาทั้งออเดอร์ = เลือกออเดอร์ที่ครัวรับแล้วเท่านั้น; server ตรวจซ้ำสถานะ+สิทธิ์ */
export function copyableTableOrders(orders: readonly NativeTableBillOrder[]) {
  return orders.filter(order => ['preparing', 'ready', 'served'].includes(order.prepStatus) && order.lines.some(line => !line.voided));
}
export const quickPrintTitle = (selection: QuickPrintSelection): string => ({
  'table-qr': 'ใบ QR สั่งอาหารของรอบโต๊ะนี้', prebill: 'ใบแจ้งยอด (ยังไม่ชำระเงิน)',
  'kitchen-copy': 'สำเนาทั้งออเดอร์ (ทุกสถานี) — ไม่ใช่คำสั่งครัวใหม่',
})[selection.kind];

export function quickPrintMessage(state: 'confirmed' | 'submitted' | 'unknown', error?: string) {
  if (state === 'confirmed') return 'เครื่องพิมพ์ยืนยันผลพิมพ์แล้ว';
  if (state === 'submitted') return 'ส่งเอกสารไปยังเครื่อง/ระบบพิมพ์แล้ว · ยังไม่ยืนยันว่ากระดาษออกครบ กรุณาตรวจเครื่อง';
  return `ไม่ทราบผลการพิมพ์ · ตรวจเครื่องก่อนเริ่มงานใหม่ ระบบไม่ส่งซ้ำอัตโนมัติ${error ? ` (${error})` : ''}`;
}
