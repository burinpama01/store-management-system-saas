import type { NativeOnlineOrder } from '../../../../src/modules/native-pos/parity-contracts';

/** ป้ายใหญ่บนการ์ด: พนักงานต้องแยก "รับที่ร้าน" กับ "ไปส่ง" ได้ในแวบเดียว (สี + ไอคอน + คำ) */
export function fulfillmentBadge(fulfillment: NativeOnlineOrder['fulfillment']): { label: string; icon: string; background: string } {
  return fulfillment === 'delivery' ? { label: 'ไปส่ง', icon: '🛵', background: '#1d5fa8' } : { label: 'รับที่ร้าน', icon: '🏪', background: '#287a65' };
}

export const isAwaitingAccept = (order: Pick<NativeOnlineOrder, 'status'>) => order.status === 'paid' || order.status === 'cod_pending';

/** ออเดอร์ที่ต้องแสดงบนการ์ด: ใบแรกที่ยังรอรับ ตามลำดับที่เซิร์ฟเวอร์เตือน */
export function cardOrder(codes: string[], orders: NativeOnlineOrder[]): NativeOnlineOrder | null {
  for (const code of codes) { const order = orders.find(item => item.code === code && isAwaitingAccept(item)); if (order) return order; }
  return null;
}

export const paymentText = (order: Pick<NativeOnlineOrder, 'paymentMethod'>, amount: string) => order.paymentMethod === 'cod' ? `เก็บเงินปลายทาง ${amount}` : `จ่ายแล้ว ${amount} — ไม่ต้องเก็บเงิน`;
