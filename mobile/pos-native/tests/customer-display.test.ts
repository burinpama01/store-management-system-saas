import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { billSummary } from '../src/domain/discount';
import { qrRetryMs } from '../src/domain/qr-retry';
import { displayCustomerName, displayStatus, nativeDisplaySnapshot, DISPLAY_PAID_FLASH_MS, keepPendingDisplayPayment, displayQrFor } from '../src/domain/customer-display';

const lines = [
  { name: 'ลาเต้', quantity: 2, unitSatang: 7500, choiceLabel: 'เย็น · หวานน้อย' },
  { name: 'ชีสเค้ก', quantity: 1, unitSatang: 12000 },
  { name: 'กาแฟจากแพ็ก', quantity: 1, unitSatang: 6000, passId: 'p1' },
];

it('picks idle / scanning / checkout / paid like the web display', () => {
  expect(displayStatus({ lineCount: 0, paying: false, paidAt: null, now: 1000 })).toBe('idle');
  expect(displayStatus({ lineCount: 2, paying: false, paidAt: null, now: 1000 })).toBe('scanning');
  expect(displayStatus({ lineCount: 2, paying: true, paidAt: null, now: 1000 })).toBe('checkout');
  expect(displayStatus({ lineCount: 0, paying: false, paidAt: 1000, now: 1000 + DISPLAY_PAID_FLASH_MS - 1 })).toBe('paid');
  expect(displayStatus({ lineCount: 0, paying: false, paidAt: 1000, now: 1000 + DISPLAY_PAID_FLASH_MS })).toBe('idle');
});

it('sends baht amounts, options and the discount; pass lines are free', () => {
  const snap = nativeDisplaySnapshot({ lines, totalSatang: 25000, status: 'scanning', now: new Date('2026-12-19T00:00:00Z') });
  expect(snap.items[0]).toEqual({ name: 'ลาเต้', options: ['เย็น', 'หวานน้อย'], quantity: 2, unitPrice: 75, totalPrice: 150 });
  expect(snap.items[2].totalPrice).toBe(0);
  expect(snap.subtotal).toBe(270);
  expect(snap.discount).toBe(20);
  expect(snap.total).toBe(250);
  expect(snap.payment).toBeUndefined();
});

it('shows the PromptPay QR only while paying and only when it matches the total', () => {
  const qr = { imageUri: 'data:image/png;base64,AAA', totalSatang: 27000 };
  expect(nativeDisplaySnapshot({ lines, totalSatang: 27000, status: 'checkout', qr }).payment?.imageUri).toBe(qr.imageUri);
  expect(nativeDisplaySnapshot({ lines, totalSatang: 26000, status: 'checkout', qr }).payment).toBeUndefined();
  expect(nativeDisplaySnapshot({ lines, totalSatang: 27000, status: 'scanning', qr }).payment).toBeUndefined();
});

it('the second screen shows the discounted total as soon as the discount is pressed, before the server quote', () => {
  const bill = billSummary(27000, { manualDiscountSatang: 5000 }, null);
  const snap = nativeDisplaySnapshot({ lines, totalSatang: bill.totalSatang, status: 'scanning' });
  expect([snap.subtotal, snap.discount, snap.total]).toEqual([270, 50, 220]);
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  expect(app).toContain('const displayTotal = pending ? total : summary.totalSatang;'); expect(app).toContain('? paidTotal : displayTotal, status');
});

it('shows the whole ad (never cropped) over a blurred fill', () => {
  const screen = readFileSync(new URL('../src/customer-display/CustomerDisplayScreen.tsx', import.meta.url), 'utf8');
  expect(screen).toContain('accessibilityLabel="โฆษณาร้าน" source={{ uri: slide.url }} resizeMode="contain"'); expect(screen).toContain('blurRadius={24}');
});

it('never shows the previous bill on the idle or thank-you screen', () => {
  expect(nativeDisplaySnapshot({ lines, totalSatang: 27000, status: 'paid' }).items).toEqual([]);
  expect(nativeDisplaySnapshot({ lines: [], totalSatang: 0, status: 'idle' }).items).toEqual([]);
});

it('idle ads: images only, https only (videos wait for a player in the app)', async () => {
  const { displayImageSlides } = await import('../src/domain/customer-display');
  const ads = { intervalSeconds: 8, slides: [
    { id: 'a', mediaType: 'image' as const, url: 'https://x/a.jpg', fit: 'cover' as const },
    { id: 'b', mediaType: 'video' as const, url: 'https://x/b.mp4', fit: 'cover' as const },
    { id: 'c', mediaType: 'image' as const, url: 'http://x/c.jpg', fit: 'contain' as const },
  ] };
  expect(displayImageSlides(ads).map(s => s.id)).toEqual(['a']);
  expect(displayImageSlides(null)).toEqual([]);
});

it('network receiver keeps the shown QR when the POS re-sends checkout without it at the same total', () => {
  const base = { channel: 'storeos:grocery-pos:customer-display' as const, items: [], subtotal: 110, discount: 0, updatedAt: 't' };
  const payment = { method: 'qr_promptpay' as const, amount: 110, promptPayPayload: '000201', imageUri: 'data:image/png;base64,AAAA' };
  const withQr = { ...base, status: 'checkout' as const, total: 110, payment };
  const resend = { ...base, status: 'checkout' as const, total: 110 };
  expect(keepPendingDisplayPayment(withQr, resend).payment).toEqual(payment);
  // ยอดเปลี่ยน = QR เดิมใช้ไม่ได้แล้ว
  expect(keepPendingDisplayPayment(withQr, { ...resend, total: 165 }).payment).toBeUndefined();
  // กลับไปสแกนสินค้า/ว่าง = ไม่แนบ QR
  expect(keepPendingDisplayPayment(withQr, { ...base, status: 'scanning', total: 110 }).payment).toBeUndefined();
  // ก่อนหน้าไม่ใช่ checkout = ไม่มี QR ให้คง
  expect(keepPendingDisplayPayment({ ...base, status: 'scanning', total: 110 }, resend).payment).toBeUndefined();
});

it('network receiver keeps the QR image when a payload-only resend of the same QR arrives', () => {
  const base = { channel: 'storeos:grocery-pos:customer-display' as const, items: [], subtotal: 110, discount: 0, updatedAt: 't' };
  const withImage = { method: 'qr_promptpay' as const, amount: 110, promptPayPayload: '000201', imageUri: 'data:image/png;base64,AAAA' };
  const prev = { ...base, status: 'checkout' as const, total: 110, payment: withImage };
  const payloadOnly = { ...base, status: 'checkout' as const, total: 110, payment: { method: 'qr_promptpay' as const, amount: 110, promptPayPayload: '000201' } };
  expect(keepPendingDisplayPayment(prev, payloadOnly).payment?.imageUri).toBe(withImage.imageUri);
  // QR ใหม่ (payload ต่าง) = ไม่เอารูปเก่ามาใช้
  expect(keepPendingDisplayPayment(prev, { ...payloadOnly, payment: { ...payloadOnly.payment, promptPayPayload: '000299' } }).payment?.imageUri).toBeUndefined();
});

it('customer display shows the Beam QR while it waits for payment, otherwise the PromptPay QR', () => {
  const pp = { imageUri: 'data:image/png;base64,PP', totalSatang: 11000 };
  const beam = { imageUri: 'data:image/png;base64,BEAM', totalSatang: 11000, status: 'PENDING' };
  expect(displayQrFor({ method: 'beam', promptPay: pp, beam, beamPending: true })?.imageUri).toBe(beam.imageUri);
  // จ่ายแล้ว/หมดอายุ = ไม่โชว์ QR Beam ค้าง
  expect(displayQrFor({ method: 'beam', promptPay: pp, beam: { ...beam, status: 'PAID' }, beamPending: true })).toBeNull();
  expect(displayQrFor({ method: 'beam', promptPay: pp, beam: { ...beam, status: 'EXPIRED' }, beamPending: true })).toBeNull();
  // ยังไม่มีรูป = ไม่โชว์
  expect(displayQrFor({ method: 'beam', promptPay: pp, beam: { ...beam, imageUri: null }, beamPending: true })).toBeNull();
  expect(displayQrFor({ method: 'qr_promptpay', promptPay: pp, beam: null, beamPending: false })).toBe(pp);
  expect(displayQrFor({ method: 'cash', promptPay: pp, beam: null, beamPending: false })).toBeNull();
});

it('shows the customer name of the bill, never on idle/paid screens and never a phone number', () => {
  expect(displayCustomerName('scanning', ' Burin ')).toBe('Burin');
  expect(displayCustomerName('checkout', 'คุณเอ 2')).toBe('คุณเอ 2');
  for (const name of [null, undefined, '  ', '0812345678', '081-234-5678', 'แอน 081 234 5678']) expect(displayCustomerName('scanning', name)).toBeUndefined();
  for (const status of ['idle', 'paid'] as const) expect(displayCustomerName(status, 'Burin')).toBeUndefined();
  expect(nativeDisplaySnapshot({ lines, totalSatang: 27000, status: 'scanning', customerName: 'Burin' }).customerName).toBe('Burin');
});

it('redraws a QR that did not appear, waiting longer each time', () => {
  expect([0, 1, 2, 3, 50].map(qrRetryMs)).toEqual([4_000, 8_000, 16_000, 30_000, 30_000]);
});
