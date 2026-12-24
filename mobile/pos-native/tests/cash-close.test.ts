import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CASH_VARIANCE_NOTE_THRESHOLD, checkCashClose as webCheck } from '../../../src/modules/pos/cash-close';
import { CASH_VARIANCE_NOTE_SATANG, checkCashClose } from '../src/domain/cash-close';

describe('ปิดกะเงินสด', () => {
  it('บังคับหมายเหตุเมื่อขาดหรือเกินตั้งแต่ 100 บาท', () => {
    expect(checkCashClose(90000, 100000, '')).toEqual({ varianceSatang: -10000, noteMissing: true });
    expect(checkCashClose(110000, 100000, '   ').noteMissing).toBe(true);
    expect(checkCashClose(110000, 100000, 'ทอนผิด').noteMissing).toBe(false);
    expect(checkCashClose(90001, 100000, '').noteMissing).toBe(false);
    expect(checkCashClose(100000, 100000, '')).toEqual({ varianceSatang: 0, noteMissing: false });
  });
  it('เกณฑ์ตรงกับเว็บ', () => {
    expect(CASH_VARIANCE_NOTE_SATANG).toBe(CASH_VARIANCE_NOTE_THRESHOLD * 100);
    for (const counted of [0, 90000, 90001, 99999, 100000, 109999, 110000]) {
      expect(checkCashClose(counted, 100000, '').noteMissing).toBe(webCheck(counted / 100, 1000).needsNote);
    }
  });
  it('หน้าจอถามยืนยันทุกครั้ง และปุ่มยืนยันกดไม่ได้เมื่อขาดหมายเหตุ', () => {
    const source = readFileSync(new URL('../src/PosWorkflow.tsx', import.meta.url), 'utf8');
    expect(source).toContain('if(cash && !confirmClose){');
    expect(source).toContain('|| !!closing?.noteMissing)}');
  });
});
