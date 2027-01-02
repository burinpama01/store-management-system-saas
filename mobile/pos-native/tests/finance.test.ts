import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { billError, billLineInfo, billNetSatang, billPhotoRequired, billSizeUnits, billSizeWarning, billTotalSatang, changeBillSize, emptyBillLine, entryError, financeModes, ingredientInNote, mergeScan, pickBillSize, pickBillTarget, scanTotalWarning, searchTargets, shiftFinanceDate, toBillLines, MAX_FINANCE_IMAGE_BASE64 } from '../src/domain/finance';
import { theme } from '../src/theme';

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
  it('ปุ่มเห็นชัด: ปุ่มรองมีเส้นขอบ ตัวที่เลือกมีเครื่องหมาย และสีตัวหนังสืออ่านออก', () => {
    const source = read('../src/Finance.tsx');
    expect(source).not.toContain('<Btn secondary'); expect(source).toContain('`✓ ${item.label}`'); expect(source).toContain('borderColor: theme.strong');
    const light = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
    expect(contrast(theme.strong, theme.surface)).toBeGreaterThan(4.5); expect(contrast(theme.danger, theme.surface)).toBeGreaterThan(4.5); expect(contrast(theme.muted, theme.background)).toBeGreaterThan(4.5);
  });
  it('ค้นวัตถุดิบจำกัด 12 ตัว', () => {
    const options = { stockOn: false, photoOverSatang: null, ingredients: Array.from({ length: 30 }, (_, i) => ({ id: String(i), name: 'นม ' + i, unit: 'ลิตร' })), categories: [{ id: 'c', name: 'ค่าน้ำ' }] };
    expect(searchTargets(options, '')).toHaveLength(12); expect(searchTargets(options, 'ค่าน้ำ')).toEqual([{ kind: 'category', id: 'c', name: 'ค่าน้ำ', unit: '' }]);
  });
  const milk = { id: 'm', name: 'นมสด', unit: 'ลิตร', usageUnit: 'มล.', usagePerPurchase: 1000, sizes: [{ billUnit: 'ขวด 2 ลิตร', packSize: 2 }] };
  const beans = { id: 'b', name: 'เมล็ดกาแฟ', unit: 'ถุง', usageUnit: 'กรัม', usagePerPurchase: 500 };
  it('เลือกหน่วยขนาดได้: นมยี่ห้อหนึ่งบอก มล. อีกยี่ห้อบอกลิตร ได้ยอดเท่ากัน', () => {
    expect(billSizeUnits(milk)).toEqual(['มล.']); expect(billSizeUnits(beans)).toEqual(['กรัม', 'กก.']); expect(billSizeUnits({ id: 'x', name: 'แก้ว', unit: 'แถว', usageUnit: 'ใบ', usagePerPurchase: 50 })).toEqual([]);
    expect(billSizeUnits({ id: 'o', name: 'เก่า', unit: 'ลิตร' })).toEqual([]); // เซิร์ฟเวอร์รุ่นเก่า
    const bottle = line({ ingredientId: 'm', name: 'นมสด', qty: '3', unit: 'ขวด', amount: '285' });
    const ml = changeBillSize(bottle, '2000', 'มล.', milk); const litre = changeBillSize(bottle, '2', '', milk);
    expect([ml.packSize, litre.packSize]).toEqual(['2', '2']); expect(billLineInfo(ml, milk)).toBe('รวม 6,000 มล. ตก 47.5 บาท/ลิตร'); expect(billLineInfo(litre, milk)).toBe(billLineInfo(ml, milk));
    expect(toBillLines([ml])[0]).toMatchObject({ unit: 'ขวด 2000 มล.', packSize: 2 }); expect(toBillLines([litre])[0]).toMatchObject({ unit: 'ขวด', packSize: 2 });
    expect(changeBillSize(line({ ingredientId: 'b' }), '1', 'กก.', beans).packSize).toBe('2');
    expect(billSizeWarning(changeBillSize(bottle, '2000', '', milk), milk)).toContain('มล.'); expect(billSizeWarning(ml, milk)).toBeNull();
    expect(billError([changeBillSize(bottle, '', 'มล.', milk)], 1, true)).toContain('ขนาดเท่าไร');
  });
  it('แตะขนาดที่เคยซื้อ และเปลี่ยนวัตถุดิบแล้วไม่ค้างขนาดของตัวเก่า', () => {
    const picked = pickBillSize(line({ ingredientId: 'm' }), milk.sizes[0]); expect(picked).toMatchObject({ unit: 'ขวด', packSize: '2', size: '2', sizeUnit: 'ลิตร' });
    expect(pickBillTarget(picked, { kind: 'ingredient', id: 'b', name: 'เมล็ดกาแฟ', unit: 'ถุง' })).toMatchObject({ ingredientId: 'b', unit: 'ถุง', packSize: '1', size: '', sizeUnit: '' });
    // ชื่อหน่วยมาจากบิลและไม่ใช่หน่วยซื้อ: ห้ามเดาว่า 1 ลัง = 1 ถุง
    expect(pickBillTarget(line({ ingredientId: null, rawName: 'กาแฟ', unit: 'ลัง' }), { kind: 'ingredient', id: 'b', name: 'เมล็ดกาแฟ', unit: 'ถุง' })).toMatchObject({ unit: 'ลัง', packSize: '' });
  });
  it('ผล AI: บรรทัดที่จับคู่ไม่ได้ไม่หาย ต้องยืนยันที่ไม่แน่ใจ รูปที่สองต่อท้ายและบอกของซ้ำ', () => {
    let n = 0; const key = () => `n${n++}`; const row = (over = {}) => ({ ingredientId: 'm', categoryId: null, name: 'นมสด', rawName: 'นมจืด', qty: '3', unit: 'ขวด', packSize: '2', size: '2', sizeUnit: 'ลิตร', amount: '285', check: false, ...over });
    const first = mergeScan([emptyBillLine('k')], { lines: [row(), row({ ingredientId: null, name: '', rawName: 'หลอด', amount: '40' }), row({ rawName: 'นมข้น', check: true })] }, key);
    expect(first.repeated).toBe(0); expect(first.lines.map(item => item.rawName)).toEqual(['นมจืด', 'หลอด', 'นมข้น']);
    expect(billError(first.lines, 1, true)).toContain('รายการที่ 2: เลือกวัตถุดิบ'); expect(billError([first.lines[0]!, first.lines[2]!], 1, true)).toContain('ถูกต้อง');
    expect(toBillLines([first.lines[0]!])[0]).toMatchObject({ name: 'นมจืด', unit: 'ขวด 2 ลิตร' });
    const second = mergeScan(first.lines, { lines: [row(), row({ rawName: 'น้ำตาล', amount: '25' })] }, key); expect(second.repeated).toBe(1); expect(second.lines).toHaveLength(5); expect(second.lines[3]!.check).toBe(true);
    expect(mergeScan([], { lines: [] }, key).lines).toHaveLength(1);
  });
  it('ส่วนลดกับ VAT เข้ายอดสุทธิ ยอดไม่ตรงบิลต้องเตือน ของแถม 0 บาทส่งได้', () => {
    const lines = [line({ amount: '100' }), line({ amount: '0' })]; expect(billNetSatang(lines, 1000, 630)).toBe(9630); expect(billError(lines, 1, true)).toBeNull(); expect(toBillLines(lines)[1]!.amountSatang).toBe(0);
    expect(scanTotalWarning(9630, 9700)).toBeNull(); expect(scanTotalWarning(9630, 12000)).toContain('ยอดบนบิล 120'); expect(scanTotalWarning(9630, null)).toContain('อ่านยอดรวม');
  });
  it('หมายเหตุรายจ่ายเอ่ยชื่อวัตถุดิบ = ชวนไปลงบิลซื้อ', () => {
    const options = { ingredients: [milk, beans, { id: 's', name: 'นม', unit: 'ลิตร' }] };
    expect(ingredientInNote('ซื้อ นมสด 2 ขวด', options)).toBe('นมสด'); expect(ingredientInNote('ค่าวัตถุดิบ', null)).toBe('วัตถุดิบ'); expect(ingredientInNote('ค่าไฟ', options)).toBeNull(); expect(ingredientInNote('  ', options)).toBeNull();
  });
  it('ปุ่ม AI ขึ้นตามเซิร์ฟเวอร์ รูปบิลคมกว่าใบเสร็จทั่วไป และอ่านไม่ได้รูปยังแนบอยู่', () => {
    const source = read('../src/Finance.tsx'); expect(source).toContain('{options.canScan && <>'); expect(source).toContain("pickReceiptPhoto(source, mode === 'bill' ? 'bill' : 'receipt')");
    const scan = source.slice(source.indexOf('const scanBill'), source.indexOf('const gross')); expect(scan.indexOf('setPhotos(')).toBeLessThan(scan.indexOf("'finance-bill-scan'")); expect(scan).toContain('รูปแนบไว้แล้ว');
    expect(read('../src/receipt-photo.ts')).toContain('{ receipt: 0.4, bill: 0.6 }');
  });
  it('หน้าแสดงตามสิทธิ์จากเซิร์ฟเวอร์ กล้องเปิดได้ และเพดานรูปตรงกับเซิร์ฟเวอร์', () => {
    expect(read('../App.tsx')).toContain("{tab === 'finance' && parity?.finance && !isDemo && <Finance");
    const expo = JSON.parse(read('../app.json')).expo; expect(expo.android.blockedPermissions).not.toContain('android.permission.CAMERA');
    const picker = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-image-picker')[1]; expect(picker.cameraPermission).toContain('ถ่ายรูปใบเสร็จ');
    expect(read('../../../src/modules/native-pos/finance.ts')).toContain('MAX_FINANCE_IMAGE_BASE64 = 4_000_000'); expect(MAX_FINANCE_IMAGE_BASE64).toBe(4_000_000);
  });
});
