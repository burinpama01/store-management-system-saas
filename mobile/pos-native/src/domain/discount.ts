/**
 * ส่วนลดท้ายบิลในแอป — ทำงานแบบเดียวกับแผงส่วนลดบนเว็บ (src/modules/pos/loyalty-coupon-ux.ts):
 * ปุ่มลัด 5/10/20% และ ฿10/20/50 แตะครั้งเดียวใช้เลย หรือกรอกเองเป็นบาท/% ผ่านแป้นตัวเลข
 * เซิร์ฟเวอร์รับเป็นสตางค์ (manualDiscountSatang) — % จึงแปลงเป็นสตางค์ที่นี่ตามยอดตอนกด
 */
export type DiscountMode = 'amount' | 'percentage';
export interface DiscountPreset { label: string; mode: DiscountMode; value: number }

export const DISCOUNT_PRESETS: readonly DiscountPreset[] = [
  { label: '5%', mode: 'percentage', value: 5 },
  { label: '10%', mode: 'percentage', value: 10 },
  { label: '20%', mode: 'percentage', value: 20 },
  { label: '฿10', mode: 'amount', value: 10 },
  { label: '฿20', mode: 'amount', value: 20 },
  { label: '฿50', mode: 'amount', value: 50 },
];

/** ปุ่มลัดที่ใช้กับยอดนี้ได้ — ส่วนลดบาทต้องน้อยกว่ายอด (บิลต้องเหลือยอดให้ชำระ) */
export function presetsFor(subtotalSatang: number): DiscountPreset[] {
  return DISCOUNT_PRESETS.filter(p => p.mode === 'percentage' || p.value * 100 < subtotalSatang);
}

/**
 * แปลงค่าที่กรอกเป็นสตางค์ — คืน null เมื่อยังใช้ไม่ได้ (ว่าง, 0, รูปแบบผิด, % เกิน 100)
 * ยอดลดถูกจำกัดไม่ให้ถึงยอดบิล เพราะระบบรับชำระไม่รับบิลยอด 0
 */
export function discountSatang(mode: DiscountMode, input: string, subtotalSatang: number): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(input)) return null;
  const value = Number(input);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (mode === 'percentage' && value > 100) return null;
  const raw = mode === 'percentage' ? Math.round((subtotalSatang * value) / 100) : Math.round(value * 100);
  if (!Number.isSafeInteger(raw) || raw <= 0) return null;
  return Math.min(raw, maxDiscountSatang(subtotalSatang));
}

/** ลดได้สูงสุด = ยอดบิล − 1 สตางค์ (ไม่มีบิลยอด 0) */
export function maxDiscountSatang(subtotalSatang: number): number {
  return Math.max(0, subtotalSatang - 1);
}

export interface BillSummary {
  subtotalSatang: number;
  manualDiscountSatang: number;
  couponCode: string | null;
  /** null = มีคูปองแต่ยังไม่ได้ตรวจยอด (ระบบคำนวณตอนกดรับชำระ) */
  couponDiscountSatang: number | null;
  /** ยอดสุทธิ — ถ้ายังไม่ได้ตรวจคูปอง เป็นยอดหลังหักส่วนลดท้ายบิลเท่านั้น */
  totalSatang: number;
  /** true = ตัวเลขมาจากระบบตรวจยอดล่าสุดแล้ว */
  confirmed: boolean;
}

/**
 * ยอดสรุปท้ายบิลแบบเว็บ: ยอดรวม → ส่วนลดท้ายบิล → คูปอง → ยอดสุทธิ
 * ใช้ผลตรวจยอดจากเซิร์ฟเวอร์เมื่อยังตรงกับบิล ไม่งั้นคิดในเครื่อง (ส่วนลดบาทหักได้เลย คูปองรอตรวจ)
 */
export function billSummary(
  subtotalSatang: number,
  selection: { manualDiscountSatang?: number; couponCode?: string | null },
  quote: { subtotalSatang: number; manualDiscountSatang: number; couponDiscountSatang: number; totalSatang: number; couponCode: string | null } | null,
): BillSummary {
  if (quote) return { subtotalSatang: quote.subtotalSatang, manualDiscountSatang: quote.manualDiscountSatang, couponCode: quote.couponCode, couponDiscountSatang: quote.couponDiscountSatang, totalSatang: quote.totalSatang, confirmed: true };
  // ไม่ให้เห็นยอด ฿0 (ระบบไม่รับบิลยอด 0) เช่นลดเต็มแล้วลบสินค้าออกทีหลัง
  const manual = Math.min(Math.max(0, selection.manualDiscountSatang ?? 0), maxDiscountSatang(subtotalSatang));
  const couponCode = selection.couponCode?.trim() || null;
  return { subtotalSatang, manualDiscountSatang: manual, couponCode, couponDiscountSatang: couponCode ? null : 0, totalSatang: subtotalSatang - manual, confirmed: false };
}

/** ปุ่มบนแป้น: ตัวเลข, จุดทศนิยม (ครั้งเดียว, ทศนิยมไม่เกิน 2), ลบ, ล้าง — ยาวไม่เกิน 8 ตัว */
export function discountKey(value: string, key: string): string {
  if (key === 'clear') return '';
  if (key === 'backspace') return value.slice(0, -1);
  if (value.length >= 8) return value;
  if (key === '.') return value.includes('.') ? value : `${value || '0'}.`;
  if (!/^\d$/.test(key)) return value;
  if (/\.\d{2}$/.test(value)) return value;
  if (value === '0') return key;
  return value + key;
}
