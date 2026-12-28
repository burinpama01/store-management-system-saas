// ออเดอร์ออนไลน์ใหม่เด้งเป็นการ์ด บอกชัดว่ารับที่ร้านหรือไปส่ง
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const slots: any[] = []; let at = 0; let queue: Array<() => void> = [];
  const same = (a?: any[], b?: any[]) => !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  return {
    sound: { play: vi.fn(), pause: vi.fn(), remove: vi.fn(), seekTo: vi.fn(async () => undefined) },
    vibrate: vi.fn(), cancelVibration: vi.fn(),
    useRef: (v: any) => (slots[at] ??= { current: v }, slots[at++]),
    useState: (v: any) => { const i = at++; slots[i] ??= { v }; return [slots[i].v, (n: any) => { slots[i].v = typeof n === 'function' ? n(slots[i].v) : n; }]; },
    useEffect: (fn: () => any, deps?: any[]) => { const i = at++; const old = slots[i]; if (old && same(old.deps, deps)) return; queue.push(() => { old?.clean?.(); slots[i] = { deps, clean: fn() }; }); },
    render(fn: () => any) { at = 0; const out = fn(); const run = queue; queue = []; run.forEach(f => f()); return out; },
    unmount() { slots.forEach(s => s?.clean?.()); slots.length = 0; queue = []; },
  };
});
vi.mock('react', async original => { const actual = await original<any>(); const hooks = { useRef: h.useRef, useState: h.useState, useEffect: h.useEffect }; return { ...actual, ...hooks, default: { ...actual, ...hooks } }; });
vi.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) }, Text: 'Text', View: 'View', Vibration: { vibrate: h.vibrate, cancel: h.cancelVibration } }));
vi.mock('expo-audio', () => ({ createAudioPlayer: () => h.sound, setAudioModeAsync: async () => undefined }));
vi.mock('../src/ParityUi', () => ({ Btn: 'Btn', ui: {} }));
vi.mock('../src/theme', () => ({ theme: {} }));
vi.mock('../src/OnlineOrderCard', () => ({ OnlineOrderCard: 'OnlineOrderCard' }));

// Metro แปลง require(mp3) เป็นเลข asset — ใน node ให้คืนค่าแทน
await vi.hoisted(async () => { const { Module } = await import('node:module'); (Module as any)._extensions['.mp3'] = (mod: any) => { mod.exports = 1; }; });

import { cardOrder, fulfillmentBadge, paymentText } from '../src/domain/online-order-card';
import { OnlineAlert, QrAlert, QR_ALERT_POLL_MS } from '../src/OnlineAlert';
import { ONLINE_ALERT_POLL_MS } from '../src/domain/online-alert';

const pending = (...codes: string[]) => ({ waiting: codes.length, codes });
const request = vi.fn(); const opened = vi.fn(); const accepted = vi.fn();
let viewingOnline = false;
const draw = (Alert: any = OnlineAlert) => h.render(() => { const el = Alert({ request, viewingOnline, onOpen: opened, onAccepted: accepted }); return el.type(el.props); });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); request.mockReset(); viewingOnline = false; });
afterEach(() => { h.unmount(); vi.useRealTimers(); });

const order = (code: string, patch: any = {}) => ({ id: 'id-' + code, code, status: 'paid', fulfillment: 'pickup', paymentMethod: 'beam', items: [], totalSatang: 100, ...patch });
/** เซิร์ฟเวอร์จำลอง: waiting = รหัสที่ยังรอรับ */
let waiting: string[] = []; let queue: any[] = []; let acceptFails = false;
const count = (operation: string) => request.mock.calls.filter(call => call[0] === operation).length;
beforeEach(() => { waiting = ['A1']; queue = [order('A1')]; acceptFails = false;
  request.mockImplementation(async (operation: string, body: any) => {
    if (operation === 'online-orders') return { orders: queue, cashHeld: [] };
    if (operation === 'online-accept') { if (acceptFails) throw new Error('มีคนรับไปแล้ว'); waiting = waiting.filter(code => 'id-' + code !== body.id); return { orderId: 'bill', orderNumber: '1' }; }
    return pending(...waiting);
  }); });
const card = async (Alert?: any) => { draw(Alert); await wait(0); draw(Alert); await wait(0); return draw(Alert); };

it('pops a card for a new order and loads its details once, not on every poll', async () => {
  const view = await card(); expect(view.type).toBe('OnlineOrderCard'); expect(view.props.order.code).toBe('A1');
  await wait(ONLINE_ALERT_POLL_MS * 4); draw(); await wait(0); expect(count('online-orders')).toBe(1);
});
it('accepting prints the kitchen ticket, silences the sound and closes the card', async () => {
  const view = await card(); view.props.onAccept(); view.props.onAccept(); await wait(0);
  expect(count('online-accept')).toBe(1); expect(accepted).toHaveBeenCalledWith('bill'); expect(h.sound.pause).toHaveBeenCalled(); expect(draw()).toBeNull();
});
it('moves on to the next waiting order', async () => {
  waiting = ['A1', 'A2']; queue = [order('A1'), order('A2', { fulfillment: 'delivery' })];
  const view = await card(); expect(view.props.waiting).toBe(2); view.props.onAccept(); await wait(0);
  const next = draw(); expect(next.props.order.code).toBe('A2'); expect(next.props.waiting).toBe(1);
});
it('keeps the card with the reason when accepting fails', async () => {
  acceptFails = true; const view = await card(); view.props.onAccept(); await wait(0);
  const after = draw(); expect(after.props.error).toBe('มีคนรับไปแล้ว'); expect(after.props.busy).toBe(false); expect(accepted).not.toHaveBeenCalled();
});
it('closes by itself when another device accepted the order', async () => {
  await card(); waiting = []; await wait(ONLINE_ALERT_POLL_MS); expect(draw()).toBeNull();
});
it('"later" hides the card until another order arrives; "see all" opens the online page', async () => {
  (await card()).props.onLater(); expect(draw()).toBeNull(); await wait(ONLINE_ALERT_POLL_MS); expect(draw()).toBeNull();
  waiting = ['A1', 'A2']; queue = [order('A1'), order('A2')]; await wait(ONLINE_ALERT_POLL_MS); draw(); await wait(0);
  const view = draw(); expect(view.props.order.code).toBe('A2'); view.props.onOpen(); expect(opened).toHaveBeenCalledTimes(1);
});
it('falls back to the banner when details cannot load, and QR orders keep their banner', async () => {
  request.mockImplementation(async (operation: string) => { if (operation === 'online-orders') throw new Error('offline'); return pending('A1'); });
  expect((await card()).type).toBe('View'); h.unmount();
  request.mockClear(); expect((await card(QrAlert)).type).toBe('View'); expect(count('online-orders')).toBe(0); expect(QR_ALERT_POLL_MS).toBeGreaterThan(0);
});
it('tells pickup and delivery apart by word, icon and colour', () => {
  const pickup = fulfillmentBadge('pickup'), delivery = fulfillmentBadge('delivery');
  expect(pickup.label).toBe('รับที่ร้าน'); expect(delivery.label).toBe('ไปส่ง'); expect(pickup.background).not.toBe(delivery.background); expect(pickup.icon).not.toBe(delivery.icon);
  expect(cardOrder(['A1', 'A2'], [order('A1', { status: 'accepted' }), order('A2')] as any)?.code).toBe('A2'); expect(cardOrder(['X'], [order('A1')] as any)).toBeNull();
  expect(paymentText({ paymentMethod: 'cod' }, '฿1')).toContain('เก็บเงินปลายทาง'); expect(paymentText({ paymentMethod: 'beam' }, '฿1')).toContain('ไม่ต้องเก็บเงิน');
});

it('an order arriving while accept is in flight is kept, and a failed detail load is retried', async () => {
  let fail = true; let release: () => void = () => undefined; const base = request.getMockImplementation()!;
  request.mockImplementation(async (operation: string, body: any) => {
    if (operation === 'online-orders' && fail) throw new Error('offline');
    if (operation === 'online-accept') await new Promise<void>(done => { release = done; });
    return base(operation, body);
  });
  expect((await card()).type).toBe('View');
  fail = false; await wait(ONLINE_ALERT_POLL_MS); draw(); await wait(0);
  const view = draw(); expect(view.type).toBe('OnlineOrderCard');
  view.props.onAccept(); await wait(0);
  waiting = ['A1', 'B2']; queue = [order('A1'), order('B2')]; await wait(ONLINE_ALERT_POLL_MS); draw(); await wait(0); draw();
  release(); await wait(0);
  expect(draw().props.order.code).toBe('B2');
});
