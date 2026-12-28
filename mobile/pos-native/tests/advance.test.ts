import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ADVANCE_STATUS, advanceAmountError, advanceBlocked, advanceMax, cashHint, parseAdvanceAmount, quickAmounts, usableMethod } from '../src/domain/advance';
import { ADVANCE_STATUS_LABEL } from '../../../src/modules/hr/advanced/salary-advance';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const data = { availableSatang: 200050, cashMaxSatang: 100000, cashSessionOpen: true, hasProfile: true, blockedReason: null };

describe('เบิกเงินบนแอป', () => {
  it('อ่านจำนวนเงิน และไม่รับค่าที่ไม่ใช่เงิน', () => {
    expect(['1,250.50', ' 500 ', '0.01', '99.'].map(parseAdvanceAmount)).toEqual([125050, 50000, 1, 9900]);
    expect(['', '0', '-5', '1.234', 'abc', '1e3', '1.2.3'].map(parseAdvanceAmount)).toEqual(Array(7).fill(null));
  });
  it('เพดานตามวิธีรับเงิน และเงินสดไม่พอ = เหลือโอน', () => {
    expect(usableMethod(data, null)).toBe('cash'); expect(advanceMax(data, 'cash')).toBe(100000); expect(advanceMax(data, 'transfer')).toBe(200050);
    expect(usableMethod({ cashMaxSatang: 0 }, 'cash')).toBe('transfer');
    expect(advanceAmountError(100001, 100000)).toContain('1,000.00'); expect(advanceAmountError(100000, 100000)).toBeNull(); expect(advanceAmountError(null, 100000)).toContain('ใส่จำนวนเงิน');
  });
  it('ปุ่มลัดปัดลงเป็นบาทเต็ม ไม่เกินเพดาน', () => {
    expect(quickAmounts(200050).map(q => q.satang)).toEqual([50000, 100000, 200050]);
    expect(quickAmounts(150).map(q => q.satang)).toEqual([150]); expect(quickAmounts(0)).toEqual([]);
  });
  it('ขอไม่ได้ตามเงื่อนไขของเว็บ', () => {
    expect(advanceBlocked(data)).toBeNull(); expect(advanceBlocked({ ...data, hasProfile: false })).toContain('ค่าจ้าง');
    expect(advanceBlocked({ ...data, blockedReason: 'ครบจำนวนครั้ง' })).toBe('ครบจำนวนครั้ง'); expect(advanceBlocked({ ...data, availableSatang: 0 })).toContain('ยังเบิกไม่ได้');
  });
  it('คำอธิบายเงินสดและชื่อสถานะตรงกับเว็บ', () => {
    const web = read('../../../src/app/(dashboard)/my-advance/MyAdvanceView.tsx');
    expect(web).toContain(cashHint({ ...data, cashMaxSatang: 0 })); expect(web).toContain(cashHint({ ...data, cashMaxSatang: data.availableSatang }));
    expect(cashHint({ ...data, cashSessionOpen: false })).toContain('ร้านยังไม่เปิดรอบเงินสด');
    expect(ADVANCE_STATUS).toEqual(ADVANCE_STATUS_LABEL);
  });
  it('หน้าและปุ่มแสดงเฉพาะร้านที่เซิร์ฟเวอร์บอกว่าเปิดให้เบิก', () => {
    const app = read('../App.tsx');
    expect(app).toContain("{tab === 'advance' && parity?.advance && !isDemo && <MyAdvance");
    expect(app.match(/parity\?\.advance && !isDemo && <(Entry)?Button secondary label="เบิกเงิน"/g)).toHaveLength(1); expect(read('../src/domain/more-menu.ts')).toContain("[real('advance'), { id: 'advance'");
    expect(app).toMatch(/MORE_TABS = \[.*'advance'/);
  });
});
