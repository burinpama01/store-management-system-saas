import { expect, it } from 'vitest';
import { riderActions, riderBeamNext, riderCashTotal } from '../src/domain/rider';

it('offers claim on open jobs and finish actions only on my jobs out for delivery', () => {
  expect(riderActions({ mine: false, status: 'accepted', paymentMethod: 'cod' })).toEqual(['claim']);
  expect(riderActions({ mine: true, status: 'out_for_delivery', paymentMethod: 'cod' })).toEqual(['complete', 'fail']);
  expect(riderActions({ mine: true, status: 'out_for_delivery', paymentMethod: 'beam' })).toEqual(['complete']);
  // งานส่งแล้วที่ยังถือเงินสดค้าง: ไม่มีปุ่ม (ให้แคชเชียร์กดรับเงินคืน)
  expect(riderActions({ mine: true, status: 'completed', paymentMethod: 'cod' })).toEqual([]);
  expect(riderActions({ mine: false, status: 'preparing', paymentMethod: 'beam' })).toEqual(['claim']);
});

it('sums only cash still held', () => {
  const job = (cashHeldSatang: number | null) => ({ cashHeldSatang }) as Parameters<typeof riderCashTotal>[0][number];
  expect(riderCashTotal([job(12550), job(null), job(1000)])).toBe(13550);
  expect(riderCashTotal([])).toBe(0);
});

it('never offers a new QR once the customer may have paid', () => {
  expect(riderBeamNext({ status: 'PAID', done: true })).toBe('done');
  expect(riderBeamNext({ status: 'PAID', done: false })).toBe('poll');
  expect(riderBeamNext({ status: 'PENDING', done: false })).toBe('poll');
  expect(riderBeamNext({ status: 'REVIEW_REQUIRED', done: false })).toBe('review');
  expect(riderBeamNext({ status: 'LATE_PAID', done: false })).toBe('review');
  for (const status of ['EXPIRED', 'CANCELLED', 'FAILED']) expect(riderBeamNext({ status, done: false })).toBe('stop');
});
