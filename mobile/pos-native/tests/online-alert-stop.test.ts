// เครื่องหนึ่งกดรับออเดอร์แล้ว เครื่องอื่นที่กำลังเล่นเสียงยาว ≈29 วิ ต้องหยุดเอง — รันคอมโพเนนต์จริงด้วย hook runner เล็ก ๆ
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const slots: any[] = []; let at = 0; let queue: Array<() => void> = [];
  const same = (a?: any[], b?: any[]) => !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  return {
    sound: { play: vi.fn(), pause: vi.fn(), remove: vi.fn(), seekTo: vi.fn(async () => undefined) },
    vibrate: vi.fn(), cancelVibration: vi.fn(),
    useRef: (v: any) => (slots[at] ??= { current: v }, slots[at++]),
    useState: (v: any) => { const i = at++; slots[i] ??= { v }; return [slots[i].v, (n: any) => { slots[i].v = n; }]; },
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

import { OnlineAlert, QrAlert, QR_ALERT_POLL_MS } from '../src/OnlineAlert';
import { ONLINE_ALERT_POLL_MS } from '../src/domain/online-alert';

const pending = (...codes: string[]) => ({ waiting: codes.length, codes });
const request = vi.fn();
let viewingOnline = false;
const draw = (Alert: any = OnlineAlert) => h.render(() => { const el = Alert({ request, viewingOnline, onOpen: () => undefined }); return el.type(el.props); });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => { vi.useFakeTimers(); vi.clearAllMocks(); request.mockReset(); viewingOnline = false; });
afterEach(() => { h.unmount(); vi.useRealTimers(); });

it('stops the long sound on the next poll once another device accepted the order', async () => {
  request.mockResolvedValueOnce(pending('A1')).mockResolvedValue(pending());
  draw(); await wait(0);
  expect(h.sound.play).toHaveBeenCalledTimes(1);
  expect(draw()).not.toBeNull();
  expect(h.sound.pause).not.toHaveBeenCalled();
  await wait(ONLINE_ALERT_POLL_MS);
  expect(h.sound.pause).toHaveBeenCalledTimes(1);
  expect(h.cancelVibration).toHaveBeenCalledTimes(1);
  expect(draw()).toBeNull();
  await wait(ONLINE_ALERT_POLL_MS * 2);
  expect(h.sound.pause).toHaveBeenCalledTimes(1); // ไม่มีเสียงค้าง = ไม่สั่งซ้ำ
});

it('keeps ringing while another order still waits', async () => {
  request.mockResolvedValueOnce(pending('A1', 'A2')).mockResolvedValue(pending('A2'));
  draw(); await wait(ONLINE_ALERT_POLL_MS);
  expect(h.sound.pause).not.toHaveBeenCalled();
  expect(draw()).not.toBeNull();
});

it('a failed poll never silences the alert', async () => {
  request.mockResolvedValueOnce(pending('A1')).mockRejectedValue(new Error('offline'));
  draw(); await wait(ONLINE_ALERT_POLL_MS * 3);
  expect(request.mock.calls.length).toBeGreaterThan(2);
  expect(h.sound.pause).not.toHaveBeenCalled();
  expect(draw()).not.toBeNull();
});

it('does not start playing when the order is accepted before seekTo finishes', async () => {
  let ready = () => undefined as void;
  h.sound.seekTo.mockImplementationOnce(() => new Promise<undefined>(resolve => { ready = () => resolve(undefined); }));
  request.mockResolvedValueOnce(pending('A1')).mockResolvedValue(pending());
  draw(); await wait(ONLINE_ALERT_POLL_MS);
  ready(); await wait(0);
  expect(h.sound.play).not.toHaveBeenCalled();
});

it('opening the online tab silences the sound', async () => {
  request.mockResolvedValue(pending('A1'));
  draw(); await wait(0);
  viewingOnline = true; draw();
  expect(h.sound.pause).toHaveBeenCalledTimes(1);
});

it('the QR alert stops the same way', async () => {
  request.mockResolvedValueOnce(pending('Q1')).mockResolvedValue(pending());
  draw(QrAlert); await wait(QR_ALERT_POLL_MS);
  expect(h.sound.pause).toHaveBeenCalledTimes(1);
});
