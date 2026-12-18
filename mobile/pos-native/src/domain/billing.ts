import type { NativeBillingNotice } from '../../../../src/modules/native-pos/parity-contracts';

/** Code the server puts in a 403 when the store's plan has lapsed (see billing-notice.ts). */
export const BILLING_INACTIVE_CODE = 'billing_inactive';

/** True when an API error is the server's plan-lapsed refusal (anything else keeps its own message). */
export function isBillingInactive(error: unknown): error is { code: string; canManageBilling?: boolean } {
  return !!error && typeof error === 'object' && (error as { code?: unknown }).code === BILLING_INACTIVE_CODE;
}

export interface BillingText { title: string; body: string; tone: 'block' | 'warn' }

// App Store 3.1.1: no link or call to action for paying outside the app — say what happens, not where to pay.
const KEPT = 'บิลที่ยังไม่ได้รับชำระยังเก็บไว้ในเครื่องนี้';

/** Full-width notice when the server refused because the plan lapsed. */
export function billingBlockText(canManage: boolean): BillingText {
  return {
    title: 'แพ็กเกจของร้านหมดอายุ',
    body: canManage
      ? `ใช้งานแอปต่อได้เมื่อแพ็กเกจของร้านกลับมาใช้งาน · ${KEPT}`
      : `แจ้งเจ้าของร้านเรื่องแพ็กเกจ แล้วลองอีกครั้ง · ${KEPT}`,
    tone: 'block',
  };
}

/** Advance warning (≤ 7 days left, or last payment failed); null = nothing to show. */
export function billingNoticeText(notice: NativeBillingNotice | null | undefined, canManage: boolean): BillingText | null {
  if (!notice) return null;
  const who = canManage ? 'ตรวจสอบแพ็กเกจของร้านก่อนถึงวันหมดอายุ' : 'แจ้งเจ้าของร้าน';
  if (notice.kind === 'past_due') return { title: 'ชำระค่าแพ็กเกจรอบล่าสุดไม่สำเร็จ', body: canManage ? 'ร้านยังใช้งานได้ชั่วคราวระหว่างรอชำระ' : 'ร้านยังใช้งานได้ชั่วคราว · แจ้งเจ้าของร้าน', tone: 'warn' };
  if (notice.daysLeft === null) return null;
  const when = notice.daysLeft <= 0 ? 'วันนี้' : `ในอีก ${notice.daysLeft} วัน`;
  return { title: `แพ็กเกจของร้านจะหมดอายุ${when}`, body: who, tone: 'warn' };
}
