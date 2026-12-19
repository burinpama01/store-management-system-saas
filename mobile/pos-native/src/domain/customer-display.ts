import type { CustomerDisplaySnapshot, CustomerDisplayStatus } from '../../../../src/shared/customer-display/snapshot';

/** How long the "paid / thank you" screen stays before the display goes back to idle (same as web). */
export const DISPLAY_PAID_FLASH_MS = 5_000;

export interface DisplayLine { name: string; quantity: number; unitSatang: number; choiceLabel?: string; passId?: string | null }

/** Which screen the customer should see now. */
export function displayStatus(input: { lineCount: number; paying: boolean; paidAt: number | null; now: number }): CustomerDisplayStatus {
  if (input.paidAt !== null && input.now - input.paidAt < DISPLAY_PAID_FLASH_MS) return 'paid';
  if (input.lineCount === 0) return 'idle';
  return input.paying ? 'checkout' : 'scanning';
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
