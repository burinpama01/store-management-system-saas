import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { billError, billPhotoRequired, billTotalSatang, emptyBillLine, entryError, financeModes, searchTargets, shiftFinanceDate, toBillLines, MAX_FINANCE_IMAGE_BASE64 } from '../src/domain/finance';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const line = (patch = {}) => ({ ...emptyBillLine('k'), ingredientId: 'i', name: 'น้ำตาล', qty: '2', unit: 'ถุง', packSize: '0.5', amount: '120.50', ...patch });
describe('รายรับรายจ่ายในแอป', () => {
  it('ช่องบิลซื้อวัตถุดิบขึ้นเฉพาะสาขาที่เปิดไว้', () => {
    expect(financeModes({ bills: false }).map(m => m.id)).toEqual(['expense', 'income']); expect(financeModes({ bills: true })).toHaveLength(3);
  });
  it('วันที่ห้ามอนาคตและย้อนได้ 31 วัน', () => {
    expect(shiftFinanceDate('2026-12-27', 1, '2026-12-27')).toBeNull(); expect(shiftFinanceDate('2027-01-01', -1, '2027-01-01')).toBe('2026-12-31');
    expect(shiftFinanceDate('2026-11-26', -1, '2026-12-27')).toBeNull();
  });
  it('ตรวจฟอร์มก่อนส่ง', () => {
    expect(entryError({ amount: '', categoryId: 'c' })).toContain('จำนวนเงิน'); expect(entryError({ amount: '10', categoryId: null })).toContain('หมวด'); expect(entryError({ amount: '1,250.5', categoryId: 'c' })).toBeNull();
  });
  it('บิล: รวมยอด บังคับรูปเกิน 100 บาท และแปลงหน่วยก่อนส่ง', () => {
    expect(billTotalSatang([line(), line({ amount: '10' })])).toBe(13050);
    expect(billPhotoRequired({ photoOverSatang: 10000 }, 'receipt', 10000)).toBe(false); expect(billPhotoRequired({ photoOverSatang: 10000 }, 'receipt', 10001)).toBe(true);
    expect(billPhotoRequired({ photoOverSatang: null }, 'handwritten', 1)).toBe(true);
    expect(billError([line()], 0, true)).toContain('แนบรูป'); expect(billError([line()], 1, true)).toBeNull();
    for (const bad of [{ ingredientId: null }, { qty: '0' }, { packSize: '' }, { amount: '' }]) expect(billError([line(bad)], 1, true)).toContain('รายการที่ 1');
    expect(toBillLines([line()])).toEqual([{ ingredientId: 'i', categoryId: null, name: 'น้ำตาล', qty: 2, unit: 'ถุง', packSize: 0.5, amountSatang: 12050 }]);
    expect(toBillLines([line({ ingredientId: null, categoryId: 'c' })])[0].packSize).toBe(1);
  });
  it('ค้นวัตถุดิบจำกัด 12 ตัว', () => {
    const options = { stockOn: false, photoOverSatang: null, ingredients: Array.from({ length: 30 }, (_, i) => ({ id: String(i), name: 'นม ' + i, unit: 'ลิตร' })), categories: [{ id: 'c', name: 'ค่าน้ำ' }] };
    expect(searchTargets(options, '')).toHaveLength(12); expect(searchTargets(options, 'ค่าน้ำ')).toEqual([{ kind: 'category', id: 'c', name: 'ค่าน้ำ', unit: '' }]);
  });
  it('หน้าแสดงตามสิทธิ์จากเซิร์ฟเวอร์ กล้องเปิดได้ และเพดานรูปตรงกับเซิร์ฟเวอร์', () => {
    expect(read('../App.tsx')).toContain("{tab === 'finance' && parity?.finance && !isDemo && <Finance");
    const expo = JSON.parse(read('../app.json')).expo; expect(expo.android.blockedPermissions).not.toContain('android.permission.CAMERA');
    const picker = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-image-picker')[1]; expect(picker.cameraPermission).toContain('ถ่ายรูปใบเสร็จ');
    expect(read('../../../src/modules/native-pos/finance.ts')).toContain('MAX_FINANCE_IMAGE_BASE64 = 4_000_000'); expect(MAX_FINANCE_IMAGE_BASE64).toBe(4_000_000);
  });
});
