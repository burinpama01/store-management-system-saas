import { beforeEach, describe, expect, it, vi } from 'vitest';
import QRCode from 'qrcode';
import type { NativeTableQuickPrintSnapshot, NativeTableQuickPrintInput } from '@/modules/native-pos/parity-contracts';

const mocks = vi.hoisted(() => ({
  store: vi.fn(), table: vi.fn(), settings: vi.fn(), bills: vi.fn(), billing: vi.fn(),
  kitchenScope: vi.fn(), promptpayId: vi.fn(), open: vi.fn(), settle: vi.fn(), add: vi.fn(), kitchenClaim: vi.fn(),
}));
vi.mock('@/modules/stores/repository', () => ({ getStore: mocks.store, getTable: mocks.table, getReceiptSettings: mocks.settings }));
vi.mock('@/app/pos/actions', () => ({ listTableBillsAction: mocks.bills, openTableAction: mocks.open, settleWholeTableAction: mocks.settle, addItemsToTableAction: mocks.add }));
vi.mock('@/modules/qr-ordering/kitchen-stations', () => ({ resolveKitchenStationScope: mocks.kitchenScope }));
vi.mock('@/modules/billing/billing-service', () => ({ readBillingStateStrict: mocks.billing }));
vi.mock('@/modules/printing/table-quick-print-policy', () => ({ readQuickPrintPromptPayId: mocks.promptpayId }));
vi.mock('@/modules/billing/types', () => ({ DEFAULT_BILLING_STATE: {}, canUseFeature: () => true }));
vi.mock('@/app/api/print/direct-claim/route', () => ({ POST: mocks.kitchenClaim }));

import { nativeTableQuickPrint } from '@/modules/native-pos/table-quick-print';

const storeId = 'store-1', organizationId = 'org-1', tableId = 'table-1', orderId = 'order-1';
const scope = { storeId, organizationId, userId: 'user-1', role: 'manager', can: (_permission: string) => true };
const store = { id: storeId, organizationId, isActive: true, qrOrderingEnabled: true, qrOrderingMode: 'session_printed', name: 'ร้านทดสอบ', slug: 'test-store' };
const table = { id: tableId, storeId, organizationId, label: 'โต๊ะ A', number: 'A1', isActive: true, qrEnabled: true, currentSessionId: 's-1', sessionStartedAt: '2026-01-01T09:00:00Z' };
const item = { id: 'line1', productName: 'ข้าว', modifiers: [], quantity: 1, unitPrice: 120, totalPrice: 120 };
const order = { id: orderId, tableId, orderNumber: 'Q1', prepStatus: 'preparing', status: 'open', total: 120, items: [item, { ...item, id: 'void-line', productName: 'ยกเลิกแล้ว', totalPrice: 80, voided: true }] };
const ticket = { id: 'ticket1', label: 'T1', total: 50, itemCount: 1, items: [{ name: 'ชา', modifierNames: [], quantity: 1, unitPrice: 50, totalPrice: 50 }] };
const bill = { tableId, tableNumber: table.label, qrOrders: [order], tickets: [ticket], qrTotal: 120, ticketTotal: 50, grandTotal: 160 };
const promptpayId = mocks.promptpayId;
const qr = vi.spyOn(QRCode, 'toDataURL');
const call = (kind: NativeTableQuickPrintInput['kind'], extra: Partial<NativeTableQuickPrintInput> = {}, s = scope) => nativeTableQuickPrint({ tableId, kind, dots: 384, ...extra }, s, 'https://example.test');
const snapshot = (result: {body:unknown;status:number}) => result.body as NativeTableQuickPrintSnapshot;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.store.mockResolvedValue({ data: store, error: null });
  mocks.table.mockResolvedValue({ data: table, error: null });
  mocks.settings.mockResolvedValue({ data: null, error: null });
  mocks.bills.mockResolvedValue({ bills: [bill], error: null });
  mocks.billing.mockResolvedValue({});
  mocks.kitchenScope.mockResolvedValue({ canSeeAll: true, stationIds: [] });
  promptpayId.mockResolvedValue(null);
});

describe('Native POS table quick print (read-only)', () => {
  it('rejects unauthorized POS or another store/org before reading bills', async () => {
    expect((await call('prebill', {}, { ...scope, can: () => false })).status).toBe(403);
    expect(mocks.store).not.toHaveBeenCalled();
    mocks.table.mockResolvedValue({ data: { ...table, storeId: 'other' }, error: null });
    expect((await call('prebill')).status).toBe(404);
    expect(mocks.bills).not.toHaveBeenCalled();
    mocks.table.mockResolvedValue({ data: { ...table, organizationId: 'other' }, error: null });
    expect((await call('table-qr')).status).toBe(404);
  });
  it('prints current active session token and rejects a new/expired session during validation', async () => {
    const first = await call('table-qr');
    expect(first.status).toBe(200);
    expect(qr).toHaveBeenCalledWith('https://example.test/qr/test-store/table-1?s=s-1', expect.any(Object));
    expect(snapshot(first).lines.some(l => l.qrImageUri?.startsWith('data:image/png;base64,'))).toBe(true);
    const fingerprint = snapshot(first).fingerprint;
    expect(await call('table-qr', { expectedFingerprint: fingerprint })).toEqual({ body: { valid: true }, status: 200 });
    mocks.table.mockResolvedValue({ data: { ...table, currentSessionId: 's-2' }, error: null });
    expect((await call('table-qr', { expectedFingerprint: fingerprint })).status).toBe(409);
    mocks.table.mockResolvedValue({ data: { ...table, sessionExpiresAt: '2000-01-01T00:00:00Z' }, error: null });
    expect((await call('table-qr')).status).toBe(409);
    mocks.table.mockResolvedValue({ data: { ...table, currentSessionId: null }, error: null });
    expect((await call('table-qr')).status).toBe(409);
    expect(mocks.open).not.toHaveBeenCalled();
  });
  it('requires an active round for permanent table-bound QR too', async () => {
    mocks.store.mockResolvedValue({ data: { ...store, qrOrderingMode: 'table_bound' }, error: null });
    expect((await call('table-qr')).status).toBe(200);
    expect(qr).toHaveBeenCalledWith('https://example.test/qr/test-store/table-1', expect.any(Object));
    mocks.table.mockResolvedValue({ data: { ...table, sessionStartedAt: null }, error: null });
    expect((await call('table-qr')).status).toBe(409);
  });
  it('builds an unpaid prebill from current QR lines and POS tickets; no PromptPay for Beam-only', async () => {
    const result = await call('prebill');
    expect(result.status).toBe(200);
    const lines = snapshot(result).lines;
    expect(lines.some(l => l.text.includes('ใบแจ้งยอด (ยังไม่ชำระเงิน)'))).toBe(true);
    expect(lines.find(l => l.text.includes('รวมสุทธิ'))?.right).toBe('160.00');
    expect(lines.some(l => l.text.includes('ข้าว'))).toBe(true);
    expect(lines.some(l => l.text.includes('ชา'))).toBe(true);
    expect(lines.some(l => l.text.includes('ยกเลิกแล้ว') || l.text.includes('ใบเสร็จรับเงิน'))).toBe(false);
    expect(lines.some(l => l.qrImageUri)).toBe(false);
    expect(qr).not.toHaveBeenCalled();
    expect(promptpayId).toHaveBeenCalledWith(storeId, organizationId, undefined);
    expect(mocks.settle).not.toHaveBeenCalled();
  });
  it('locks PromptPay to server totals and invalidates same-total changed content and gateway policy', async () => {
    promptpayId.mockResolvedValue('0812345678');
    const result = await call('prebill');
    expect(result.status).toBe(200);
    const first = snapshot(result);
    expect(first.lines.some(l => l.qrImageUri)).toBe(true);
    expect(first.lines.some(l => l.text === 'ยอดชำระ 160.00 บาท')).toBe(true);
    expect(await call('prebill', { expectedFingerprint: first.fingerprint })).toEqual({ body: { valid: true }, status: 200 });
    const renamed = { ...bill, qrOrders: [{ ...order, items: [{ ...item, productName: 'เมนูใหม่' }] }] };
    mocks.bills.mockResolvedValue({ bills: [renamed], error: null });
    expect((await call('prebill', { expectedFingerprint: first.fingerprint })).status).toBe(409);
    mocks.bills.mockResolvedValue({ bills: [bill], error: null });
    promptpayId.mockResolvedValue(null);
    expect((await call('prebill', { expectedFingerprint: first.fingerprint })).status).toBe(409);
  });
  it('prints explicitly selected accepted order as a whole-order COPY only, with no money or dispatch', async () => {
    const result = await call('kitchen-copy', { orderId });
    expect(result.status).toBe(200);
    const lines = snapshot(result).lines;
    expect(lines.some(l => l.text.includes('COPY') && l.text.includes('ทุกสถานี'))).toBe(true);
    expect(lines.some(l => l.text.includes('1 x ข้าว'))).toBe(true);
    expect(lines.some(l => l.text.includes('ชา') || l.text.includes('ยกเลิกแล้ว') || l.text.includes('120.00') || l.qrImageUri)).toBe(false);
    expect(mocks.kitchenClaim).not.toHaveBeenCalled();
    expect(mocks.add).not.toHaveBeenCalled();
    expect(mocks.settle).not.toHaveBeenCalled();
  });
  it('rejects missing, wrong table, pending kitchen and station-restricted copy', async () => {
    expect((await call('kitchen-copy')).status).toBe(400);
    expect((await call('kitchen-copy', { orderId: 'different' })).status).toBe(404);
    mocks.bills.mockResolvedValue({ bills: [{ ...bill, qrOrders: [{ ...order, prepStatus: 'new' }] }], error: null });
    expect((await call('kitchen-copy', { orderId })).status).toBe(409);
    mocks.bills.mockResolvedValue({ bills: [{ ...bill, qrOrders: [{ ...order, tableId: 'other' }] }], error: null });
    expect((await call('kitchen-copy', { orderId })).status).toBe(404);
    mocks.bills.mockResolvedValue({ bills: [bill], error: null });
    mocks.kitchenScope.mockResolvedValue({ canSeeAll: false, stationIds: ['station1'] });
    expect((await call('kitchen-copy', { orderId })).status).toBe(403);
    expect((await call('kitchen-copy', { orderId }, { ...scope, can: p => p === 'pos.use' })).status).toBe(403);
  });
});
