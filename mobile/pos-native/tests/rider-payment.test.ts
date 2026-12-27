import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { riderPaymentBadge } from '../src/domain/rider';

const money = (satang: number) => '฿' + satang / 100;
it('tells the rider whether the customer paid or how much to collect', () => {
  const badge = (patch: object) => riderPaymentBadge({ paymentMethod: 'cod', totalSatang: 25000, cashHeldSatang: null, ...patch } as any, money);
  expect(badge({}).text).toBe('💰 เก็บเงินลูกค้า ฿250'); expect(badge({ paymentMethod: 'beam' }).text).toContain('ลูกค้าจ่ายแล้ว'); expect(badge({ cashHeldSatang: 20000 }).text).toContain('ถือเงินสด ฿200');
  expect(badge({}).background).not.toBe(badge({ paymentMethod: 'beam' }).background);
});
it('shows it in the job list and twice in drive mode', () => {
  const count = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8').split('{payment.text}').length - 1;
  expect(count('RiderJobs.tsx')).toBe(1); expect(count('DriveMode.tsx')).toBe(2);
});
