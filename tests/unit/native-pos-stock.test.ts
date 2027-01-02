import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ rpc: vi.fn(), names: vi.fn(), log: vi.fn() }));
vi.mock('@/server/integrations/supabase/server', () => ({
  createSupabaseServerClient: async () => ({ rpc: m.rpc }),
  createSupabaseServiceClient: async () => { const query = { select: () => query, eq: () => query, in: (_: string, ids: string[]) => m.names(ids) }; return { from: () => query }; },
}));
vi.mock('@/modules/system/event-log', () => ({ logSystemEvent: m.log }));
import { nativeStock, stockError } from '@/modules/native-pos/stock';

const id = (n: number) => `${n}0000000-0000-4000-8000-000000000000`;
const scope = (can: string[] = ['pos.use']) => ({ storeId: id(1), organizationId: 'org', userId: 'me', can: (p: string) => can.includes(p) });
const units = { purchaseUnit: 'ถุง', usageUnit: 'กรัม', usagePerPurchase: 1000 };
const raw = { side: 'bar', qty: 500, note: null, countedBy: 'u1', countedAt: '2027-01-02T10:00:00Z' };
const count = { requestId: id(9), ingredientId: id(2), side: 'bar', qty: 1500.5, note: '' };
beforeEach(() => { vi.resetAllMocks(); m.log.mockResolvedValue(undefined); m.names.mockResolvedValue({ data: [{ user_id: 'u1', display_name: ' มิ้ว ' }] }); m.rpc.mockResolvedValue({ data: {}, error: null }); });

describe('สต็อกวัตถุดิบในแอป POS', () => {
  it('ไม่มีสิทธิ์ขายหรือลงเวลา = ไม่แตะฐานข้อมูล; พนักงานครัวที่ลงเวลาได้อย่างเดียวนับได้', async () => {
    for (const op of ['stock', 'stock-badge', 'stock-count', 'stock-decide', 'stock-configure']) expect((await nativeStock(op, count, scope([]))).status).toBe(403);
    expect(m.rpc).not.toHaveBeenCalled();
    m.rpc.mockResolvedValue({ data: { status: 'pending', repeated: false }, error: null });
    expect(await nativeStock('stock-count', count, scope(['attendance.clock']))).toEqual({ status: 200, body: { status: 'pending' } });
  });
  it('เติมชื่อคนนับ ไม่ส่งรหัสผู้ใช้ออกไป และชื่ออ่านไม่ได้ก็ยังเปิดหน้าได้', async () => {
    const data = { enabled: true, canManage: false, items: [{ ...units, ingredientId: id(2), name: 'ผงโกโก้', entries: [raw, { ...raw, side: 'kitchen', countedBy: 'me' }] }], pending: [] };
    m.rpc.mockResolvedValue({ data, error: null });
    const res = await nativeStock('stock', undefined, scope()); const body = res.body as { items: Array<{ entries: unknown[] }> };
    expect(m.rpc).toHaveBeenCalledWith('ingredient_count_sheet', { p_store_id: id(1) }); expect(m.names).toHaveBeenCalledWith(['u1', 'me']);
    expect(body.items[0].entries).toEqual([expect.objectContaining({ countedByName: 'มิ้ว', mine: false }), expect.objectContaining({ countedByName: 'พนักงาน', mine: true })]);
    expect(JSON.stringify(body)).not.toContain('countedBy"');
    m.names.mockRejectedValue(new Error('down')); expect((await nativeStock('stock', undefined, scope())).status).toBe(200);
  });
  it('จุดแดงส่งตัวเลขจากฐานข้อมูลตรง ๆ', async () => {
    const badge = { due: 2, low: 1, lowNames: ['นม'], pending: 0 }; m.rpc.mockResolvedValue({ data: badge, error: null });
    expect(await nativeStock('stock-badge', undefined, scope())).toEqual({ status: 200, body: badge });
  });
  it('บันทึกยอดนับพร้อมรหัสกันซ้ำ และ log เฉพาะครั้งที่เขียนจริง', async () => {
    m.rpc.mockResolvedValueOnce({ data: { status: 'pending', repeated: false }, error: null }).mockResolvedValueOnce({ data: { status: 'pending', repeated: true }, error: null });
    await nativeStock('stock-count', count, scope()); await nativeStock('stock-count', count, scope());
    expect(m.rpc.mock.calls[0]).toEqual(['ingredient_count_save', { p_store_id: id(1), p_ingredient_id: id(2), p_side: 'bar', p_qty: 1500.5, p_note: null, p_request_id: id(9) }]);
    expect(m.log).toHaveBeenCalledTimes(1);
    m.rpc.mockClear();
    for (const bad of [{ qty: -1 }, { qty: '5' }, { qty: null }, { side: 'roof' }, { requestId: 'x' }, { storeId: id(8) }]) expect((await nativeStock('stock-count', { ...count, ...bad }, scope())).status).toBe(400);
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it('บอกเหตุที่ขาดได้ด้วยรหัสคำขอเดียวกัน · เก็บเหตุไม่ได้ก็ยังถือว่านับแล้ว', async () => {
    m.rpc.mockResolvedValueOnce({ data: { status: 'pending', repeated: false }, error: null }).mockResolvedValueOnce({ data: true, error: null });
    expect((await nativeStock('stock-count', { ...count, reason: 'own_use' }, scope())).status).toBe(200);
    expect(m.rpc.mock.calls[1]).toEqual(['ingredient_count_set_reason', { p_store_id: id(1), p_ingredient_id: id(2), p_request_id: id(9), p_reason: 'own_use' }]);
    m.rpc.mockResolvedValueOnce({ data: { status: 'pending', repeated: true }, error: null }).mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    expect((await nativeStock('stock-count', { ...count, reason: 'waste' }, scope())).status).toBe(200);
    m.rpc.mockClear(); expect((await nativeStock('stock-count', { ...count, reason: 'ขี้เกียจ' }, scope())).status).toBe(400); expect(m.rpc).not.toHaveBeenCalled();
  });
  it('อนุมัติทีละรายการ: บางรายการไม่ผ่านไม่ล้มทั้งชุด ผลนับเก่าบอกให้นับใหม่', async () => {
    const counts = [2, 3, 4].map((n) => ({ countId: id(n), expectedQty: n }));
    m.rpc.mockResolvedValueOnce({ data: { status: 'approved' }, error: null }).mockResolvedValueOnce({ data: null, error: { message: 'count_self_approval' } }).mockResolvedValueOnce({ data: { status: 'superseded' }, error: null });
    const res = await nativeStock('stock-decide', { decision: 'approve', counts, note: '' }, scope());
    expect(res).toMatchObject({ status: 200, body: { done: 1, failed: [{ countId: id(3), error: expect.stringContaining('ของตัวเอง') }, { countId: id(4), error: expect.stringContaining('นับใหม่') }] } });
    expect(m.rpc.mock.calls[0][1]).toEqual({ p_store_id: id(1), p_count_id: id(2), p_decision: 'approve', p_expected_qty: 2, p_note: null });
    m.rpc.mockResolvedValue({ data: null, error: { message: 'count_forbidden' } });
    expect((await nativeStock('stock-decide', { decision: 'reject', counts, note: '' }, scope())).status).toBe(409);
  });
  it('ตั้งรอบนับ/ขั้นต่ำ: ส่งเฉพาะช่องที่แก้ ล้างค่าด้วย null ได้ และไม่รับรายการว่าง', async () => {
    m.rpc.mockResolvedValue({ data: 2, error: null });
    const items = [{ ingredientId: id(2), frequency: 'daily' }, { ingredientId: id(3), minQty: null }, { ingredientId: id(4), autoDaily: false }];
    expect(await nativeStock('stock-configure', { items }, scope())).toEqual({ status: 200, body: { saved: 2 } });
    expect(m.rpc).toHaveBeenCalledWith('ingredient_count_configure', { p_store_id: id(1), p_items: items });
    for (const bad of [[], [{ ingredientId: id(2) }], [{ ingredientId: id(2), frequency: 'yearly' }], [{ ingredientId: id(2), minQty: -1 }], [{ ingredientId: id(2), autoDaily: 'no' }]]) expect((await nativeStock('stock-configure', { items: bad }, scope())).status).toBe(400);
  });
  it('ข้อความผิดพลาดเป็นภาษาไทย ไม่ส่งข้อความ SQL ดิบ', () => {
    expect(stockError('count_invalid_side')).toMatchObject({ status: 409 }); expect(stockError('count_inventory_disabled')).toMatchObject({ status: 409, body: { error: expect.stringContaining('ยังไม่ได้เปิดคลัง') } });
    expect(JSON.stringify(stockError('relation "ingredient_counts" does not exist'))).not.toContain('relation');
  });
  it('ไม่รู้จักคำสั่ง = 404', async () => { expect((await nativeStock('stock-x', {}, scope())).status).toBe(404); });
});
