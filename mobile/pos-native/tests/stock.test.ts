import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { NativePendingCount, NativeStockItem } from '../../../src/modules/native-pos/stock-contracts';
import { approvable, canConfirmSame, countTasks, countedQty, diffText, dueCount, lowBarText, lowItems, lowText, movedText, movedUp, parseQty, qtyText, stockTodo, taskStatus } from '../src/domain/stock';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const bag = { purchaseUnit: 'ถุง', usageUnit: 'กรัม', usagePerPurchase: 1000 };
const piece = { purchaseUnit: 'ชิ้น', usageUnit: 'ชิ้น', usagePerPurchase: 1 };
const milk = { purchaseUnit: 'ml', usageUnit: 'ml', usagePerPurchase: 1000 };
const item = (patch: Partial<NativeStockItem> = {}): NativeStockItem => ({ ...bag, ingredientId: 'a', name: 'ผงโกโก้', category: null, frequency: 'daily', round: patch.frequency === undefined ? 'daily' : patch.frequency, autoDaily: true, moved: null, daysLeft: null, minQty: null, onHand: null, level: null, low: null, sides: ['bar'], dueSides: ['bar'], status: null, entries: [], ...patch });
const entry = (side: 'bar' | 'kitchen' | 'all', qty: number) => ({ side, qty, note: null, countedByName: 'มิ้ว', countedAt: '2027-01-02T10:00:00Z', mine: false });

describe('หน่วยนับ', () => {
  it('หน่วยเต็ม + เศษ เป็นหน่วยใช้ ไม่มีเศษทศนิยมเพี้ยน', () => {
    expect(countedQty('3', '400', bag)).toBe(3400); expect(countedQty('2.5', '', bag)).toBe(2500); expect(countedQty('', '0.3', bag)).toBe(0.3);
    expect(countedQty('0.1', '0.2', bag)).toBe(100.2); expect(countedQty('1,200', '', bag)).toBe(1_200_000);
  });
  it('ว่าง = ยังไม่กรอก · ศูนย์ = หมดจริง · ตัวอักษร/ติดลบ = ผิด', () => {
    expect(countedQty('', '', bag)).toBeNull(); expect(countedQty('0', '', bag)).toBe(0); expect(countedQty('-1', '', bag)).toBeUndefined(); expect(countedQty('2', 'ก', bag)).toBeUndefined();
    expect(parseQty(' ')).toBeNull();
  });
  it('หน่วยเดียวกันกรอกช่องเดียว ไม่คูณ', () => {
    expect(countedQty('9', '12', piece)).toBe(12); expect(countedQty('9', '3000', milk)).toBe(3000); expect(qtyText(3000, milk)).toBe('3,000 ml');
  });
  it('แสดงเป็นหน่วยเต็มกับเศษ รวมยอดติดลบ', () => {
    expect([qtyText(3400, bag), qtyText(2000, bag), qtyText(400, bag), qtyText(0, bag), qtyText(-1500, bag), qtyText(12, piece)]).toEqual(['3 ถุง 400 กรัม', '2 ถุง', '400 กรัม', '0 กรัม', '-1 ถุง 500 กรัม', '12 ชิ้น']);
  });
});

describe('รายการนับตามรอบ', () => {
  const both = item({ ingredientId: 'm', name: 'นม', sides: ['bar', 'kitchen'], dueSides: ['kitchen'], status: 'open', entries: [entry('bar', 2000)] });
  const done = item({ ingredientId: 'd', name: 'ไข่', sides: ['kitchen'], dueSides: [], status: 'pending', entries: [entry('kitchen', 12)] });
  const whole = item({ ingredientId: 'w', name: 'ถุงหิ้ว', sides: ['all'], dueSides: ['all'] });
  const items = [done, both, whole, item({ ingredientId: 'x', frequency: 'weekly' }), item({ ingredientId: 'n', frequency: null, dueSides: [] })];
  it('แยกรอบและฝั่ง ของที่ยังไม่นับขึ้นก่อน', () => {
    expect(countTasks(items, 'daily', null).map(task => `${task.key}:${task.done}`)).toEqual(['m:kitchen:false', 'w:all:false', 'd:kitchen:true', 'm:bar:true']);
    expect(countTasks(items, 'daily', 'bar').map(task => task.key)).toEqual(['w:all', 'm:bar']);
    expect([dueCount(items, 'daily'), dueCount(items, 'weekly'), dueCount(items, 'monthly')]).toEqual([2, 1, 0]);
  });
  it('บอกสถานะครบ: รออีกฝั่ง รออนุมัติ และให้นับใหม่', () => {
    const status = (source: NativeStockItem) => countTasks([source], 'daily', null).map(taskStatus);
    expect(status(both)).toEqual(['ยังไม่นับ', 'นับได้ 2 ถุง โดย มิ้ว · รออีกฝั่งนับ (ครัว)']); expect(status(done)[0]).toContain('รออนุมัติ');
    expect(status(item({ status: 'rejected', entries: [entry('bar', 5)] }))).toEqual(['ผู้จัดการให้นับใหม่']);
  });
  it('ปุ่มตรงกับระบบ: ต้องมียอดในระบบ และนับครั้งเดียวจบ', () => {
    expect([canConfirmSame(item()), canConfirmSame(item({ onHand: 0 })), canConfirmSame(item({ onHand: 500 })), canConfirmSame({ ...both, onHand: 500 }), canConfirmSame(item({ onHand: -5 }))]).toEqual([false, true, true, false, false]);
  });
});

describe('ขึ้นรายวันเองเมื่อใกล้หมดหรือหมดเร็ว', () => {
  const up = (patch: Partial<NativeStockItem>) => item({ frequency: 'weekly', round: 'daily', moved: 'low', ...patch });
  it('ไปอยู่รายการรายวันและนับเป็นงานค้าง ไม่เหลือในหมวดเดิม', () => {
    const items = [up({ ingredientId: 'u' }), item({ ingredientId: 'w', frequency: 'weekly' }), item({ ingredientId: 'd' })];
    expect(countTasks(items, 'daily', null).map(task => task.item.ingredientId)).toEqual(['u', 'd']); expect(countTasks(items, 'weekly', null).map(task => task.item.ingredientId)).toEqual(['w']);
    expect([dueCount(items, 'daily'), dueCount(items, 'weekly'), movedUp(items, 'weekly'), movedUp(items, 'daily'), movedUp(items, 'monthly')]).toEqual([2, 1, 1, 0, 0]);
  });
  it('บอกเหตุผลให้พนักงานเห็นทุกแบบ', () => {
    expect([up({}), up({ moved: 'out', frequency: 'monthly' }), up({ moved: 'fast', daysLeft: 2.5 }), up({ moved: 'fast', daysLeft: 0.4 }), item({ frequency: 'monthly', round: 'weekly', moved: 'started' }), item()].map(movedText)).toEqual([
      'ขึ้นจากรายอาทิตย์: ใกล้หมด', 'ขึ้นจากรายเดือน: ของหมด', 'ขึ้นจากรายอาทิตย์: ใช้เร็ว เหลือใช้ราว 2 วัน', 'ขึ้นจากรายอาทิตย์: ใช้เร็ว อาจหมดวันนี้', 'นับค้างไว้ ครบแล้วย้ายไปรายเดือน', null]);
  });
});

describe('ของใกล้หมดและจุดแดง', () => {
  it('ของหมดขึ้นก่อน และบอกขั้นต่ำ', () => {
    const list = lowItems([item({ name: 'ก', low: 'low', level: 800, minQty: 1000 }), item({ name: 'ข' }), item({ name: 'ค', low: 'out', level: 0 })]);
    expect(list.map(value => `${value.name} ${lowText(value)}`)).toEqual(['ค หมด', 'ก เหลือ 800 กรัม · ขั้นต่ำ 1 ถุง']);
  });
  it('แถบบนหน้าขายขึ้นเฉพาะเมื่อมีของใกล้หมด', () => {
    expect(lowBarText({ due: 3, low: 0, lowNames: [], pending: 0 })).toBeNull();
    expect(lowBarText({ due: 0, low: 5, lowNames: ['นม', 'ไข่', 'กะทิ'], pending: 0 })).toBe('ของใกล้หมด 5 รายการ: นม, ไข่, กะทิ และอีก 2');
    expect(lowBarText({ due: 0, low: 1, lowNames: ['นม'], pending: 0 })).toBe('ของใกล้หมด 1 รายการ: นม');
  });
  it('จุดแดงนับงานที่ต้องทำ ไม่รวมของใกล้หมด (ไม่งั้นนับครบแล้วจุดก็ไม่หาย)', () => { expect(stockTodo({ due: 2, low: 9, lowNames: [], pending: 1 })).toBe(3); });
});

describe('อนุมัติผลนับ', () => {
  const count = (patch: Partial<NativePendingCount>): NativePendingCount => ({ ...bag, countId: 'c', ingredientId: 'a', name: 'ผงโกโก้', frequency: 'daily', periodStart: '2027-01-02', countedQty: 800, systemQty: 1000, isOwn: false, entries: [], ...patch });
  it('บอกขาด/เกิน และครั้งแรกเป็นยอดเริ่มต้น', () => {
    expect(diffText(count({}))).toBe('ในระบบ 1 ถุง · ขาด 200 กรัม'); expect(diffText(count({ countedQty: 2500 }))).toBe('ในระบบ 1 ถุง · เกิน 1 ถุง 500 กรัม');
    expect(diffText(count({ systemQty: null }))).toContain('ยอดเริ่มต้น');
  });
  it('อนุมัติทั้งหมดไม่รวมผลนับของตัวเอง', () => { expect(approvable([count({}), count({ isOwn: true })])).toHaveLength(1); });
});

describe('ต่อเข้ากับแอป', () => {
  const app = read('../App.tsx'); const screen = read('../src/Stock.tsx');
  it('หน้า จุดแดง และแถบเตือนขึ้นเฉพาะร้านที่เซิร์ฟเวอร์บอกว่าใช้ได้', () => {
    expect(app).toContain("{tab === 'stock' && parity?.stock && !isDemo && <Stock"); expect(app).toMatch(/MORE_TABS = \[.*'stock'/);
    expect(app).toContain('if (!parity?.stock || isDemo || !session || !boot?.store) return;'); expect(app).toContain("{tab === 'sale' && parity?.stock && !isDemo && <StockLowBar");
    expect(read('../src/domain/more-menu.ts')).toContain("[real('stock'), { id: 'stock'"); expect(read('../src/MoreMenu.tsx')).toContain("{item.id === 'stock' && <Badge corner count={stockDue}");
  });
  it('จัดรอบนับได้ครบ: หมวด ขั้นต่ำ และสวิตช์ขึ้นรายวันเอง', () => {
    expect(screen).toContain('set(item.ingredientId, { autoDaily: !auto })'); expect(screen).toContain('...(autoDaily === undefined ? {} : { autoDaily })'); expect(screen).toContain('{movedText(item) && <Text style={st.moved}>');
  });
  it('รหัสคำขอเปลี่ยนเมื่อแก้ตัวเลขเท่านั้น กดซ้ำหลังเน็ตหลุดเป็นคำขอเดิม', () => {
    expect(screen).toContain('...patch, requestId: Crypto.randomUUID() }'); expect(screen).toContain('const requestId = draft?.requestId ?? Crypto.randomUUID();');
  });
});
