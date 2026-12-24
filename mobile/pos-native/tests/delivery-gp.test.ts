import { expect, it } from 'vitest';
import { cashRoundingSatang as webRounding, percentOfSatang, riderCashHint as webHint } from '../../../src/modules/delivery-apps/gp';
import { cashRoundingSatang, gpSatang, riderCashHint } from '../src/domain/delivery-gp';
import { confirmedSale, salesFingerprint } from '../src/domain/sales';
import { emptyDraft } from '../src/domain/cart';

it('ค่า GP ในแอปตรงกับเว็บทุกสตางค์', () => {
  expect(gpSatang(28500, 16)).toBe(4560);
  for (let satang = 1; satang < 100000; satang += 13) for (const percent of [16, 15, 32.1, 30.25]) expect(gpSatang(satang, percent)).toBe(percentOfSatang(satang, percent));
});

it('เศษเงินสดของไรเดอร์: ต่างไม่ถึง 1 บาทรับตามจริง กติกาเดียวกับเว็บ', () => {
  expect([4600, 4500, 4659, 4660, 4460, 0].map(received => cashRoundingSatang(received, 4560))).toEqual([40, -60, 99, 0, 0, 0]);
  for (let received = 0; received < 9000; received += 7) expect(cashRoundingSatang(received, 4560)).toBe(webRounding(received, 4560));
});

it('คำเตือนเศษสตางค์ที่ช่องรับเงินตรงกับเว็บทุกตัวอักษร', () => {
  expect(riderCashHint(10000, 4560)).toBe('ถ้าทอน ฿54 ถ้วน ให้ใส่ ฿46 ไม่ใช่ ฿100 (ใส่ ฿100 ระบบจะคิดเงินทอน ฿54.40)');
  expect(riderCashHint(4600, 4560)).toBeNull();
  for (const total of [4500, 4560, 23940, 123940]) {
    expect(riderCashHint(null, total)).toBe(webHint(null, total));
    for (let received = 0; received < 200000; received += 170) expect(riderCashHint(received, total)).toBe(webHint(received, total));
  }
});

it('รับเงินได้เมื่อเซิร์ฟเวอร์ยืนยันแอปเดียวกับที่เลือกเท่านั้น', () => {
  const cart = { ...emptyDraft('store', 'user'), revision: 1, lines: [{ key: 'p', productId: 'p', name: 'ข้าว', quantity: 1, unitSatang: 28500, variantId: null, optionIds: [], note: '' }] };
  const selection = { deliveryAppId: 'foodman' };
  const quote = { subtotalSatang: 28500, manualDiscountSatang: 4560, couponDiscountSatang: 0, totalSatang: 23940, couponCode: null, deliveryAppId: 'foodman' };
  const fingerprint = salesFingerprint(cart, selection);
  expect(confirmedSale(cart, selection, { fingerprint, quote })).toEqual(quote);
  expect(() => confirmedSale(cart, selection, { fingerprint, quote: { ...quote, deliveryAppId: 'other' } })).toThrow('ตรวจยอด');
  expect(() => confirmedSale(cart, {}, { fingerprint, quote })).toThrow('ตรวจยอด');
  expect(() => confirmedSale(cart, {}, { fingerprint: salesFingerprint(cart, {}), quote })).toThrow('ตรวจยอด');
});
