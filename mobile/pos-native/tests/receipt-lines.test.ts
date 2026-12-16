import { expect, it } from 'vitest';
import { receiptLineView } from '../src/domain/receipt-lines';

const base = { key: 'k', productId: 'p', variantId: null, optionIds: [], note: '' };
it('splits options into their own priced rows that add up to the line total', () => {
  // ชามะนาว ใหญ่ 55 (+ไข่มุก 10, หวานน้อย 0) × 2 = 130
  const view = receiptLineView({ ...base, name: 'ชามะนาว', quantity: 2, unitSatang: 6500, choiceLabel: 'ใหญ่ · ไข่มุก · หวานน้อย', choices: [{ name: 'ไข่มุก', priceSatang: 1000 }, { name: 'หวานน้อย', priceSatang: 0 }] });
  expect(view).toEqual({ name: 'ชามะนาว (ใหญ่)', quantity: 2, priceSatang: 11000, choices: [{ name: 'ไข่มุก', priceSatang: 2000 }, { name: 'หวานน้อย', priceSatang: 0 }] });
  expect(view.priceSatang + view.choices.reduce((s, c) => s + c.priceSatang, 0)).toBe(13000);
});
it('falls back to one row with the old label for older servers, pass lines and splits that do not add up', () => {
  const old = { ...base, name: 'ชา', quantity: 1, unitSatang: 4500, choiceLabel: 'เย็น' };
  expect(receiptLineView(old)).toEqual({ name: 'ชา', quantity: 1, priceSatang: 4500, choices: [], label: 'เย็น' });
  expect(receiptLineView({ ...old, passId: 'x', choices: [{ name: 'เย็น', priceSatang: 500 }] }).choices).toEqual([]);
  expect(receiptLineView({ ...old, unitSatang: 0, choices: [{ name: 'เย็น', priceSatang: 500 }] }).priceSatang).toBe(0);
  expect(receiptLineView({ ...old, unitSatang: 0, choices: [{ name: 'เย็น', priceSatang: 500 }] }).label).toBe('เย็น');
});
it('keeps a plain item without options as one row', () => {
  expect(receiptLineView({ ...base, name: 'น้ำเปล่า', quantity: 3, unitSatang: 1000, choices: [] })).toEqual({ name: 'น้ำเปล่า', quantity: 3, priceSatang: 3000, choices: [] });
});
