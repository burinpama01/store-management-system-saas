import { expect, it } from 'vitest';
import { ONLINE_ALERT_REMIND_MS, acknowledgeOnlineAlert, initialOnlineAlert, onlineAlertStep } from '../src/domain/online-alert';

const snap = (codes: string[], waiting = codes.length) => ({ codes, waiting });

it('stays quiet with no waiting orders', () => {
  const r = onlineAlertStep(initialOnlineAlert(), snap([]), 1000, false);
  expect(r.chime).toBe(false);
  expect(r.banner).toBeNull();
});

it('alerts on first poll when orders already wait, then reminds only after the remind interval', () => {
  let r = onlineAlertStep(initialOnlineAlert(), snap(['A1']), 1000, false);
  expect(r.chime).toBe(true);
  expect(r.banner).toEqual({ waiting: 1, codes: ['A1'] });
  r = onlineAlertStep(r.state, snap(['A1']), 1000 + 15_000, false);
  expect(r.chime).toBe(false);
  expect(r.banner).not.toBeNull();
  r = onlineAlertStep(r.state, snap(['A1']), 1000 + ONLINE_ALERT_REMIND_MS, false);
  expect(r.chime).toBe(true);
});

it('chimes immediately for a new order even inside the remind window', () => {
  let r = onlineAlertStep(initialOnlineAlert(), snap(['A1']), 1000, false);
  r = onlineAlertStep(r.state, snap(['A1', 'A2']), 5000, false);
  expect(r.chime).toBe(true);
  expect(r.banner?.codes).toEqual(['A1', 'A2']);
});

it('acknowledging silences until a new order arrives', () => {
  let r = onlineAlertStep(initialOnlineAlert(), snap(['A1']), 1000, false);
  let state = acknowledgeOnlineAlert(r.state);
  r = onlineAlertStep(state, snap(['A1']), 1000 + ONLINE_ALERT_REMIND_MS * 3, false);
  expect(r.chime).toBe(false);
  expect(r.banner).toBeNull();
  r = onlineAlertStep(r.state, snap(['A1', 'A2']), 1000 + ONLINE_ALERT_REMIND_MS * 4, false);
  expect(r.chime).toBe(true);
  expect(r.banner?.codes).toEqual(['A2']);
  state = acknowledgeOnlineAlert(r.state);
  expect(onlineAlertStep(state, snap(['A1', 'A2']), 9e9, false).banner).toBeNull();
});

it('viewing the online tab acknowledges everything silently', () => {
  let r = onlineAlertStep(initialOnlineAlert(), snap(['A1', 'A2']), 1000, true);
  expect(r.chime).toBe(false);
  expect(r.banner).toBeNull();
  r = onlineAlertStep(r.state, snap(['A1', 'A2']), 1000 + ONLINE_ALERT_REMIND_MS, false);
  expect(r.chime).toBe(false);
  expect(r.banner).toBeNull();
});

it('detects new orders beyond the five codes the server returns', () => {
  const five = ['A1', 'A2', 'A3', 'A4', 'A5'];
  let r = onlineAlertStep(initialOnlineAlert(), snap(five, 7), 1000, false);
  expect(r.banner?.waiting).toBe(7);
  const state = acknowledgeOnlineAlert(r.state);
  r = onlineAlertStep(state, snap(five, 7), 2000, false);
  expect(r.banner).toBeNull();
  r = onlineAlertStep(r.state, snap(five, 8), 3000, false);
  expect(r.chime).toBe(true);
  expect(r.banner?.waiting).toBe(8);
});

it('does not alert when an old order shifts into the first five after one is accepted', () => {
  let r = onlineAlertStep(initialOnlineAlert(), snap(['A1', 'A2', 'A3', 'A4', 'A5'], 7), 1000, false);
  const state = acknowledgeOnlineAlert(r.state);
  r = onlineAlertStep(state, snap(['A2', 'A3', 'A4', 'A5', 'A6'], 6), 5000, false);
  expect(r.chime).toBe(false);
  expect(r.banner).toBeNull();
});

it('แถบเตือนกับแถบอื่นในหน้าเดียวกันใช้ key ไม่ซ้ำ — key ซ้ำทำให้แถบค้างซ้อนกันและถามเซิร์ฟเวอร์หลายเท่า', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const keys = ['OnlineAlert', 'QrAlert', 'SalesTargetBar', 'MusicPlayer'].map(name => app.match(new RegExp('<' + name + ' key=\\{(`[^`]+`)'))?.[1]);
  expect(keys.every(Boolean)).toBe(true);
  expect(new Set(keys).size).toBe(keys.length);
});
