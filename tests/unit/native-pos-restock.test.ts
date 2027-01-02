import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ rpc: vi.fn(), access: vi.fn(), store: vi.fn(), create: vi.fn(), receive: vi.fn(), change: vi.fn(), log: vi.fn() }));
vi.mock('@/app/(dashboard)/costing/restock-actions', () => ({ createRestockOrderAction: m.create, receiveRestockOrderAction: m.receive, changeRestockOrderAction: m.change }));
vi.mock('@/modules/inventory/access', () => ({ getInventoryAccess: m.access }));
vi.mock('@/modules/stores/repository', () => ({ getStore: m.store }));
vi.mock('@/modules/system/event-log', () => ({ logSystemEvent: m.log }));
vi.mock('@/server/integrations/supabase/server', () => ({ createSupabaseServerClient: async () => ({ rpc: m.rpc }), createSupabaseServiceClient: async () => ({}) }));
import { nativeRestock, RESTOCK_ROUTES } from '@/modules/native-pos/restock';
import type { NativeRestock } from '@/modules/native-pos/stock-contracts';

const id = (n: number) => `${n}0000000-0000-4000-8000-000000000000`;
const scope = (can = ['pos.use']) => ({ storeId: id(1), organizationId: 'org', userId: 'me', can: (p: string) => can.includes(p) });
const units = { purchaseUnit: 'แถว', usageUnit: 'ใบ', usagePerPurchase: 50 };
const item = (over = {}) => ({ ...units, ingredientId: id(2), name: 'แก้ว', source: 'supplier', supplierName: 'ร้านส่ง', leadDays: 7, safetyDays: 2, minQty: 200, targetQty: 400, lotQty: 50, backupNearby: true, backupLotQty: 50, backupNote: 'แปะสติกเกอร์', level: -10, low: 'out', countedAt: null, dailyUse: 20, suggestedMin: 180, incomingQty: 0, action: 'buy', buyQty: 250, short: null, ...over });
const sheet = { inventoryEnabled: true, canConfigure: false, settings: {}, items: [item(), item({ ingredientId: id(3), name: 'ฝา', action: 'count' }), item({ ingredientId: id(4), name: 'หลอด', action: null, short: { orderId: id(5), expectedOn: '2027-01-09', days: 3, qty: 100 } })], orders: [{ ...units, orderId: id(5), ingredientId: id(4), name: 'หลอด', source: 'supplier', supplierName: null, qty: 1000, receivedQty: 0, orderedOn: '2027-01-01', expectedOn: '2027-01-01', note: null, overdueDays: 1 }] };
const allow = (over = {}) => m.access.mockResolvedValue({ ctx: { storeId: id(1) }, decision: { allowed: true, canManageSuppliers: true, ...over } });
beforeEach(() => {
  vi.resetAllMocks(); vi.useFakeTimers({ now: new Date('2027-01-01T18:00:00Z') }); // 01:00 วันที่ 2 เวลาไทย
  m.rpc.mockResolvedValue({ data: sheet, error: null }); m.store.mockResolvedValue({ data: { timezone: 'Asia/Bangkok' }, error: null }); allow();
  for (const fn of [m.create, m.receive, m.change]) fn.mockResolvedValue({ error: null });
});

describe('ต้องสั่งในแอป POS', () => {
  it('แยกกลุ่ม คำนวณวันของถึงตามเวลาสาขา ยอดติดลบเป็น 0', async () => {
    const body = (await nativeRestock('restock', undefined, scope())).body as NativeRestock;
    expect(body).toMatchObject({ canEdit: true, today: '2027-01-02', count: ['ฝา'], buy: [{ name: 'แก้ว', level: 0, out: true, expectedOn: '2027-01-09' }], short: [{ name: 'หลอด', backup: true, note: 'แปะสติกเกอร์', qty: 100 }], orders: [{ from: 'สั่งร้านส่ง', overdueDays: 1 }] });
    expect(JSON.stringify(body)).not.toMatch(/price|cost/i);
  });
  it('ไม่ใช่ผู้จัดการ แพ็กเกจไม่มีสต็อก หรือคนละสาขา = ไม่เห็น', async () => {
    for (const op of Object.keys(RESTOCK_ROUTES)) expect((await nativeRestock(op, {}, scope([]))).status).toBe(403);
    m.access.mockResolvedValue({ ctx: { storeId: id(1) }, decision: { allowed: false, message: 'ไม่มีสิทธิ์' } }); expect((await nativeRestock('restock', undefined, scope())).status).toBe(403);
    m.access.mockResolvedValue({ ctx: { storeId: id(9) }, decision: { allowed: true, canManageSuppliers: true } }); expect((await nativeRestock('restock', undefined, scope())).status).toBe(403);
    expect(m.rpc).not.toHaveBeenCalled();
    allow({ canManageSuppliers: false }); expect((await nativeRestock('restock', undefined, scope())).body).toMatchObject({ canEdit: false });
  });
  it('สั่งแล้ว รับแล้ว เลื่อนวัน หยุดรอ ใช้ action เดียวกับเว็บ · ข้อมูลผิดไม่ส่งต่อ', async () => {
    const order = { requestId: id(6), ingredientId: id(2), qty: 1000, expectedOn: '2027-01-09', source: 'supplier', note: '' };
    expect((await nativeRestock('restock-order', order, scope())).status).toBe(200); expect(m.create).toHaveBeenCalledWith({ ...order, note: null });
    await nativeRestock('restock-receive', { requestId: id(6), orderId: id(5), qty: 100 }, scope()); expect(m.receive).toHaveBeenCalledWith({ requestId: id(6), orderId: id(5), qty: 100 });
    await nativeRestock('restock-change', { orderId: id(5), action: 'stop', expectedOn: null }, scope()); expect(m.change).toHaveBeenCalledWith({ orderId: id(5), action: 'stop', expectedOn: null });
    for (const [op, body] of [['restock-order', { ...order, qty: 0 }], ['restock-order', { ...order, expectedOn: 'พรุ่งนี้' }], ['restock-receive', { orderId: id(5), qty: 1 }], ['restock-change', { orderId: id(5), action: 'delete', expectedOn: null }]] as const) expect((await nativeRestock(op, body, scope())).status).toBe(400);
    expect(m.create).toHaveBeenCalledTimes(1); expect(m.receive).toHaveBeenCalledTimes(1); expect(m.change).toHaveBeenCalledTimes(1);
    m.receive.mockResolvedValue({ error: 'รายการนี้จบไปแล้ว' }); expect(await nativeRestock('restock-receive', { requestId: id(6), orderId: id(5), qty: 1 }, scope())).toEqual({ status: 409, body: { error: 'รายการนี้จบไปแล้ว' } });
  });
});
