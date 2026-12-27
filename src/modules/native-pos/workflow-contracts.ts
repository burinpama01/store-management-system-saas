import type { NativeLine, NativeOrder } from './contracts';
export interface NativeCashSession { id: string; status: string; openingSatang: number; expectedSatang: number | null; openedAt: string; closingSatang?: number; varianceSatang?: number }
export interface NativeTicket { id: string; label: string; updatedAt: string; totalSatang: number; lineCount: number; resumable: boolean; blockedReason?: string }
export type NativeSavedTicket = NativeTicket;
export interface NativeTicketResume { id: string; label: string; lines: NativeLine[]; checkoutOperationId: string; /** มีเมื่อราคาสินค้าเปลี่ยนหลังพักบิล: ยอดเดิมก่อนเปลี่ยน */ previousTotalSatang?: number }
/** ข้อมูลเสริมบนใบเสร็จ — optional ทั้งหมด (เซิร์ฟเวอร์รุ่นเก่าไม่มี) */
export interface NativeReceiptExtras {
  /** ออร์เดอร์ที่เท่าไหร่ของวันตามเวลาร้าน */
  queueNumber?: number;
  cashierName?: string;
  tableNumber?: string;
  /** มีเมื่อร้านเปิดแสดง VAT ในตั้งค่าใบเสร็จ (VAT รวมในราคา) */
  vat?: { ratePercent: number; vatSatang: number; beforeVatSatang: number };
  /** บิลผูกลูกค้าที่ได้แต้ม (เหมือนใบเสร็จเว็บ): แต้มที่ได้จากบิลนี้ + คงเหลือ ณ ตอนเปิดใบเสร็จ */
  loyalty?: { pointsEarned: number; pointsBalance?: number };
  /** ภารกิจสะสมที่บิลนี้ถูกนับ — ข้อความจัดรูปแล้วจากเซิร์ฟเวอร์ (สูงสุด 3) */
  missions?: { name: string; progress: string; note: string }[];
}
export interface NativeOrderDetail extends NativeOrder, NativeReceiptExtras { subtotalSatang: number; discountSatang: number; note?: string; payments: { method: string; status: string; amountSatang: number; receivedSatang?: number; changeSatang?: number }[] }
