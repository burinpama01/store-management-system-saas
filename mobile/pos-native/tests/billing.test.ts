import { expect, it } from 'vitest';
import { billingBlockText, billingNoticeText } from '../src/domain/billing';

it('blocks with owner vs staff wording and no payment call to action', () => {
  const owner = billingBlockText(true); const staff = billingBlockText(false);
  expect(owner.title).toBe('แพ็กเกจของร้านหมดอายุ');
  expect(staff.body).toContain('แจ้งเจ้าของร้าน');
  for (const t of [owner, staff]) { expect(t.body).toContain('บิลที่ยังไม่ได้รับชำระยังเก็บไว้'); expect(`${t.title}${t.body}`).not.toMatch(/ชำระเงินที่|ซื้อ|http|ต่ออายุที่/); }
});
it('warns ahead of expiry and on a failed payment', () => {
  expect(billingNoticeText(null, true)).toBeNull();
  expect(billingNoticeText({ kind: 'expiring', daysLeft: 3 }, true)!.title).toBe('แพ็กเกจของร้านจะหมดอายุในอีก 3 วัน');
  expect(billingNoticeText({ kind: 'expiring', daysLeft: 0 }, false)).toMatchObject({ title: 'แพ็กเกจของร้านจะหมดอายุวันนี้', body: 'แจ้งเจ้าของร้าน' });
  expect(billingNoticeText({ kind: 'past_due', daysLeft: null }, false)!.title).toBe('ชำระค่าแพ็กเกจรอบล่าสุดไม่สำเร็จ');
  expect(billingNoticeText({ kind: 'expiring', daysLeft: null }, true)).toBeNull();
});

it('recognises only the plan-lapsed refusal', async () => {
  const { isBillingInactive } = await import('../src/domain/billing');
  expect(isBillingInactive({ code: 'billing_inactive', canManageBilling: true })).toBe(true);
  expect(isBillingInactive(new Error('x'))).toBe(false);
  expect(isBillingInactive(null)).toBe(false);
});
it('past_due wording states status, never where or how to pay', () => {
  for (const m of [true, false]) expect(billingNoticeText({ kind: 'past_due', daysLeft: null }, m)!.body).not.toMatch(/ตรวจสอบการชำระ|ชำระที่|ต่ออายุที่/);
});
