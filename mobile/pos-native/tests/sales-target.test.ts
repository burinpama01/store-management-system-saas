import { expect, it } from 'vitest';
import { salesTargetView } from '../src/domain/sales-target';

it('hides the bar when the store has not turned it on', () => {
  expect(salesTargetView(null)).toBeNull();
  expect(salesTargetView({ enabled: false })).toBeNull();
});
it('shows sales, distance to the next bonus and progress like the web', () => {
  const v = salesTargetView({ enabled: true, sales: 4200, currentBonus: 50, nextTier: { minSales: 5000, amount: 100 }, remaining: 800, topTier: { minSales: 8000, amount: 300 }, bonusMode: 'per_person' })!;
  expect(v.sales).toBe('ยอดขายวันนี้ ฿4,200');
  expect(v.message).toBe('อีก ฿800 ถึงโบนัส +100/คน · ตอนนี้ได้ +50/คน');
  expect(v.percent).toBe(84);
});
it('says when the top tier or a store record is reached, with the split wording', () => {
  expect(salesTargetView({ enabled: true, sales: 9000, currentBonus: 300, nextTier: null, topTier: { minSales: 8000, amount: 300 }, bonusMode: 'split' })!.message).toBe('ถึงขั้นสูงสุดแล้ว 🎉 โบนัส +300 (รวม หารตามคนเข้างาน)');
  const rec = salesTargetView({ enabled: true, sales: 9000, isRecord: true, recordBonus: 200, nextTier: null, topTier: { minSales: 8000, amount: 300 } })!;
  expect(rec.message).toBe('👑 ทำสถิติสูงสุดของร้าน! โบนัสสถิติ +200/คน');
  expect(rec.percent).toBe(100);
});
it('shows an empty bar, not a full one, when no tier is set and nothing is sold yet', () => {
  expect(salesTargetView({ enabled: true, sales: 0, nextTier: null, topTier: null })!.percent).toBe(0);
});
