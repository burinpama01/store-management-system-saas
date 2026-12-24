import { describe, expect, it } from 'vitest';
import * as web from '../../../src/modules/pos/cash-received';
import { CASH_NOTES, addCashNote, bahtText, cashShortfall } from '../src/domain/cash-received';

describe('รับเงินสด', () => {
  it('กดธนบัตรแล้วบวกทีละใบ รวมเศษสตางค์', () => {
    expect(addCashNote('', 100)).toBe('100');
    expect(addCashNote('100', 20)).toBe('120');
    expect(addCashNote('45.50', 20)).toBe('65.50');
    expect(addCashNote('abc', 50)).toBe('50');
  });
  it('บอกยอดที่ขาดเฉพาะเมื่อกรอกแล้วและยังไม่ครบ', () => {
    expect(cashShortfall('', 8500)).toBeNull();
    expect(cashShortfall('80', 8500)).toBe(500);
    expect(cashShortfall('85', 8500)).toBeNull();
    expect(cashShortfall('100', 8500)).toBeNull();
  });
  it('ผลตรงกับเว็บ', () => {
    expect([...CASH_NOTES]).toEqual([...web.CASH_NOTES]);
    for (const value of ['', '20', '45.5', '100']) {
      for (const note of CASH_NOTES) expect(Number(addCashNote(value, note))).toBe(Number(web.addCashNote(value, note)));
      const short = web.cashShortfall(value, 85.25);
      expect(cashShortfall(value, 8525)).toBe(short === null ? null : Math.round(short * 100));
    }
    expect(bahtText(8525)).toBe('85.25');
  });
});
