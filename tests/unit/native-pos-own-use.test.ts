import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ rpc: vi.fn(), store: vi.fn(), log: vi.fn() }));
vi.mock('@/server/integrations/supabase/server', () => ({
  createSupabaseServerClient: async () => ({ rpc: m.rpc }),
  createSupabaseServiceClient: async () => { const query = { select: () => query, eq: () => query, maybeSingle: m.store }; return { from: () => query }; },
}));
vi.mock('@/modules/system/event-log', () => ({ logSystemEvent: m.log }));
import { nativeOwnUse, OWN_USE_ROUTES, ownUseAvailable } from '@/modules/native-pos/own-use';

const id = (n: number) => `${n}0000000-0000-4000-8000-000000000000`;
const scope = (can: string[] = ['pos.use']) => ({ storeId: id(1), organizationId: 'org', userId: 'me', can: (p: string) => can.includes(p) });
const menu = { productId: id(3), variantId: null, optionIds: [id(4)], quantity: 1 };
const input = { requestId: id(9), consumerId: id(2), ownCup: true, note: '', items: [menu, { ingredientId: id(5), quantity: 250.5 }] };
beforeEach(() => { vi.resetAllMocks(); m.log.mockResolvedValue(undefined); m.rpc.mockResolvedValue({ data: { repeated: false, noRecipe: [] }, error: null }); });

describe('ของใช้เองในแอป POS', () => {
  it('ปุ่มขึ้นเมื่อแพ็กเกจมีสต็อก เปิดคลัง และเปิดบันทึกการใช้แล้วเท่านั้น', async () => {
    const shown = async (data: unknown, feature = true, can = ['attendance.clock']) => { m.store.mockResolvedValue({ data }); return ownUseAvailable(scope(can), feature); };
    expect(await shown({ inventory_enabled: true, recipe_stock_mode: 'record' })).toBe(true); expect(await shown({ inventory_enabled: true, recipe_stock_mode: 'deduct' })).toBe(true);
    expect(await shown({ inventory_enabled: true, recipe_stock_mode: 'off' })).toBe(false); expect(await shown({ inventory_enabled: false, recipe_stock_mode: 'deduct' })).toBe(false);
    expect(await shown(null)).toBe(false); m.store.mockClear();
    expect(await shown({ inventory_enabled: true, recipe_stock_mode: 'deduct' }, false)).toBe(false); expect(await shown({ inventory_enabled: true, recipe_stock_mode: 'deduct' }, true, [])).toBe(false);
    expect(m.store).not.toHaveBeenCalled();
  });
  it('ไม่มีสิทธิ์ขายหรือลงเวลา = ไม่แตะฐานข้อมูล', async () => {
    for (const op of Object.keys(OWN_USE_ROUTES)) expect((await nativeOwnUse(op, input, scope([]))).status).toBe(403);
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it('บันทึกด้วยชื่อคนกินและรหัสกันซ้ำ · กดซ้ำไม่ลง log สองครั้ง', async () => {
    m.rpc.mockResolvedValueOnce({ data: { repeated: false, noRecipe: ['โซดา'] }, error: null }).mockResolvedValueOnce({ data: { repeated: true, noRecipe: [] }, error: null });
    expect(await nativeOwnUse('own-use-save', input, scope())).toEqual({ status: 200, body: { repeated: false, noRecipe: ['โซดา'] } }); await nativeOwnUse('own-use-save', input, scope());
    expect(m.rpc.mock.calls[0]).toEqual(['ingredient_own_use_create', { p_store_id: id(1), p_consumer_id: id(2), p_items: input.items, p_own_cup: true, p_note: null, p_request_id: id(9) }]);
    expect(m.log).toHaveBeenCalledTimes(1);
  });
  it('ไม่มีชื่อคนกิน จำนวนแปลก ราคา หรือรหัสร้านแทรกมา = ไม่ผ่าน', async () => {
    const bad = [{ consumerId: null }, { consumerId: undefined }, { items: [] }, { items: [{ ...menu, quantity: 1.5 }] }, { items: [{ ...menu, quantity: 0 }] }, { items: [{ ...menu, unitSatang: 1 }] }, { items: [{ ingredientId: id(5), quantity: -1 }] }, { items: Array(31).fill(menu) }, { storeId: id(8) }];
    for (const over of bad) expect((await nativeOwnUse('own-use-save', { ...input, ...over }, scope())).status).toBe(400);
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it('ดูของวันนี้ ยกเลิก และข้อผิดพลาดเป็นภาษาไทย', async () => {
    const sheet = { enabled: true, people: [], entries: [] }; m.rpc.mockResolvedValueOnce({ data: sheet, error: null });
    expect(await nativeOwnUse('own-use', undefined, scope())).toEqual({ status: 200, body: sheet }); expect(m.rpc).toHaveBeenCalledWith('ingredient_own_use_sheet', { p_store_id: id(1) });
    expect(await nativeOwnUse('own-use-cancel', { id: id(6) }, scope())).toEqual({ status: 200, body: { done: true } }); expect(m.rpc).toHaveBeenLastCalledWith('ingredient_own_use_cancel', { p_store_id: id(1), p_id: id(6) });
    for (const [code, status, text] of [['own_use_off', 409, 'ยังไม่ได้เปิด'], ['own_use_not_made', 409, 'ไม่ได้ทำเอง'], ['own_use_invalid_qty', 400, 'จำนวน'], ['own_use_too_old', 409, 'วันนี้'], ['own_use_no_person', 400, 'ชื่อคนกิน']] as const) {
      m.rpc.mockResolvedValueOnce({ data: null, error: { message: code } }); expect(await nativeOwnUse('own-use-save', input, scope())).toMatchObject({ status, body: { error: expect.stringContaining(text) } });
    }
    expect((await nativeOwnUse('own-use-x', {}, scope())).status).toBe(404);
  });
});
