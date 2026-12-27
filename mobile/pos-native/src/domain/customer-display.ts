import type { CustomerDisplaySnapshot, CustomerDisplayStatus } from '../../../../src/shared/customer-display/snapshot';

/** How long the "paid / thank you" screen stays before the display goes back to idle (same as web). */
export const DISPLAY_PAID_FLASH_MS = 5_000;

export interface DisplayLine { name: string; quantity: number; unitSatang: number; choiceLabel?: string; passId?: string | null }

/** Which screen the customer should see now. */
export function displayStatus(input: { lineCount: number; paying: boolean; paidAt: number | null; now: number; beamPaid?: boolean }): CustomerDisplayStatus {
  // Beam ยืนยันเงินแล้ว = ลูกค้าเห็นว่าจ่ายสำเร็จทันที ไม่ต้องรอปิดบิลเสร็จ
  if (input.beamPaid) return 'paid';
  if (input.paidAt !== null && input.now - input.paidAt < DISPLAY_PAID_FLASH_MS) return 'paid';
  if (input.lineCount === 0) return 'idle';
  return input.paying ? 'checkout' : 'scanning';
}

/**
 * ชื่อลูกค้าของบิลที่ขึ้นจอลูกค้า — เฉพาะตอนมีบิล และเฉพาะชื่อ
 * (คนอื่นที่ยืนหน้าร้านเห็นจอด้วย: ชื่อที่บันทึกเป็นเบอร์โทรไม่แสดง)
 */
export function displayCustomerName(status: CustomerDisplayStatus, name: string | null | undefined): string | undefined {
  if (status !== 'scanning' && status !== 'checkout') return undefined;
  const clean = name?.trim().slice(0, 60);
  return clean && (clean.match(/[0-9๐-๙]/g)?.length ?? 0) < 6 ? clean : undefined;
}

/** The app's bill as the shared customer-display snapshot (baht, like the web POS sends). */
export function nativeDisplaySnapshot(input: {
  lines: readonly DisplayLine[]; totalSatang: number; status: CustomerDisplayStatus;
  qr?: { imageUri: string; totalSatang: number } | null; customerName?: string; now?: Date;
}): CustomerDisplaySnapshot {
  const items = input.lines.map(line => {
    const unit = line.passId ? 0 : line.unitSatang;
    return {
      name: line.name,
      options: line.choiceLabel ? line.choiceLabel.split(' · ').filter(Boolean) : [],
      quantity: line.quantity,
      unitPrice: unit / 100,
      totalPrice: (unit * line.quantity) / 100,
    };
  });
  const subtotalSatang = input.lines.reduce((sum, line) => sum + (line.passId ? 0 : line.unitSatang * line.quantity), 0);
  const showQr = input.status === 'checkout' && input.qr && input.qr.totalSatang === input.totalSatang;
  return {
    channel: 'storeos:grocery-pos:customer-display',
    status: input.status,
    ...(input.customerName ? { customerName: input.customerName, customer: { name: input.customerName } } : {}),
    items: input.status === 'paid' || input.status === 'idle' ? [] : items,
    subtotal: subtotalSatang / 100,
    discount: Math.max(0, subtotalSatang - input.totalSatang) / 100,
    total: input.totalSatang / 100,
    ...(showQr ? { payment: { method: 'qr_promptpay' as const, amount: input.totalSatang / 100, promptPayPayload: '', imageUri: input.qr!.imageUri } } : {}),
    updatedAt: (input.now ?? new Date()).toISOString(),
  };
}

/** สไลด์โฆษณาที่จอในแอปแสดงได้ตอนนี้ (รูปภาพเท่านั้น — วิดีโอข้ามไป จนกว่าแอปจะมีตัวเล่นวิดีโอ) */
export function displayImageSlides(ads: { slides: ReadonlyArray<{ id: string; mediaType: 'image' | 'video'; url: string; fit: 'cover' | 'contain' }> } | null | undefined) {
  return (ads?.slides ?? []).filter(slide => slide.mediaType === 'image' && /^https:\/\//i.test(slide.url));
}

/**
 * จอรับผ่านเครือข่าย: POS ส่ง checkout ซ้ำโดยไม่มี QR (เช่น หน้าขาย re-render หรือผูกสมาชิกหลังโชว์ QR)
 * ยอดเท่าเดิม = คง QR เดิมไว้ (กติกาเดียวกับจอเว็บ resolveCustomerDisplayPaymentTransition) · ยอดเปลี่ยน/สถานะอื่น = ใช้ของใหม่
 */
export function keepPendingDisplayPayment(prev: CustomerDisplaySnapshot | null, next: CustomerDisplaySnapshot): CustomerDisplaySnapshot {
  if (next.status !== 'checkout') return next;
  const pending = prev?.status === 'checkout' ? prev.payment : undefined;
  if (!pending || Math.abs(next.total - pending.amount) >= 0.005) return next;
  if (!next.payment) return { ...next, payment: pending };
  // เว็บส่ง payload ก่อน แล้วตามด้วยรูป QR — รอบที่มีแค่ payload เดิมอย่าทำให้รูปที่โชว์อยู่หาย
  if (!next.payment.imageUri && pending.imageUri && next.payment.promptPayPayload === pending.promptPayPayload && Math.abs(next.payment.amount - pending.amount) < 0.005) {
    return { ...next, payment: { ...next.payment, imageUri: pending.imageUri } };
  }
  return next;
}

/**
 * QR ที่จอลูกค้าควรโชว์: พร้อมเพย์ของร้าน หรือ QR Beam ที่กำลังรอลูกค้าจ่าย (เหมือนเว็บ POS)
 * Beam โชว์เฉพาะตอนรอจ่าย (CREATED/PENDING/REQUIRES_ACTION) และมีรูปแล้ว · ยอดต้องตรงบิล (ตรวจซ้ำใน nativeDisplaySnapshot)
 */
export function displayQrFor(input: {
  method: string;
  promptPay: { imageUri: string; totalSatang: number } | null;
  beam: { imageUri: string | null; totalSatang: number; status: string } | null | undefined;
  beamPending: boolean;
}): { imageUri: string; totalSatang: number } | null {
  if (input.beamPending && input.beam?.imageUri && ['CREATED', 'PENDING', 'REQUIRES_ACTION'].includes(input.beam.status)) {
    return { imageUri: input.beam.imageUri, totalSatang: input.beam.totalSatang };
  }
  return input.method === 'qr_promptpay' ? input.promptPay : null;
}
