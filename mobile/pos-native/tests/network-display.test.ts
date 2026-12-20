import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisplayBroadcaster, NETWORK_DEBOUNCE_MS, NETWORK_RESEND_MS, broadcastBody, snapshotKey } from '../../../src/shared/customer-display/network-sender';
import type { CustomerDisplaySnapshot } from '../../../src/shared/customer-display/snapshot';

const snap = (status: CustomerDisplaySnapshot['status'], total = 75, updatedAt = '2026-12-20T00:00:00.000Z'): CustomerDisplaySnapshot => ({
  channel: 'storeos:grocery-pos:customer-display', status, items: status === 'idle' ? [] : [{ name: 'ลาเต้', options: [], quantity: 1, unitPrice: total, totalPrice: total }], subtotal: total, discount: 0, total, updatedAt,
});
const target = { supabaseUrl: 'https://p.supabase.co', publishableKey: 'pk', topics: ['cd-a'] };

type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number }>;
let fetchMock: ReturnType<typeof vi.fn<FetchFn>>;
let sender: DisplayBroadcaster;
const flush = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn<FetchFn>().mockResolvedValue({ ok: true, status: 202 });
  sender = new DisplayBroadcaster({ fetch: fetchMock, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: h => clearTimeout(h as ReturnType<typeof setTimeout>), now: () => Date.now() });
});
afterEach(() => { sender.stop(); vi.useRealTimers(); });

const sentPayloads = () => fetchMock.mock.calls.map(call => JSON.parse(call[1].body).messages[0].payload as CustomerDisplaySnapshot);

describe('network display broadcaster (E3)', () => {
  it('posts one Realtime broadcast per burst of taps, to every paired topic, with the publishable key', async () => {
    sender.setTarget({ ...target, topics: ['cd-a', 'cd-b'] });
    sender.push(snap('scanning', 75));
    sender.push(snap('scanning', 150));
    sender.push(snap('scanning', 225));
    await vi.advanceTimersByTimeAsync(NETWORK_DEBOUNCE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://p.supabase.co/realtime/v1/api/broadcast');
    expect(init.headers).toEqual({ apikey: 'pk', 'Content-Type': 'application/json' });
    const body = JSON.parse(init.body);
    expect(body.messages.map((msg: { topic: string; event: string }) => [msg.topic, msg.event])).toEqual([['cd-a', 'snapshot'], ['cd-b', 'snapshot']]);
    expect(body.messages[0].payload.total).toBe(225);
  });

  it('does not resend the same bill when only the timestamp changed', async () => {
    sender.setTarget(target);
    sender.push(snap('scanning', 75, 'a'));
    await vi.advanceTimersByTimeAsync(NETWORK_DEBOUNCE_MS);
    sender.push(snap('scanning', 75, 'b'));
    await vi.advanceTimersByTimeAsync(NETWORK_DEBOUNCE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(snapshotKey(snap('idle', 0, 'x'))).toBe(snapshotKey(snap('idle', 0, 'y')));
  });

  it('repeats an open bill every 20 s for displays that just joined, but stays quiet when idle', async () => {
    sender.setTarget(target);
    sender.push(snap('checkout'));
    await vi.advanceTimersByTimeAsync(NETWORK_DEBOUNCE_MS);
    await vi.advanceTimersByTimeAsync(NETWORK_RESEND_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    sender.push(snap('idle', 0));
    await vi.advanceTimersByTimeAsync(NETWORK_DEBOUNCE_MS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(NETWORK_RESEND_MS * 3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries a failed send even for the idle screen (so a paid bill does not stay on the display)', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });
    sender.setTarget(target);
    sender.push(snap('idle', 0));
    await vi.advanceTimersByTimeAsync(NETWORK_DEBOUNCE_MS);
    await flush();
    await vi.advanceTimersByTimeAsync(NETWORK_RESEND_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentPayloads()[1].status).toBe('idle');
  });

  it('sends the current bill right away to a newly paired display; no target = no traffic', async () => {
    sender.push(snap('scanning'));
    await vi.advanceTimersByTimeAsync(NETWORK_RESEND_MS);
    expect(fetchMock).not.toHaveBeenCalled();
    sender.setTarget(target);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    sender.setTarget({ ...target, topics: ['cd-a', 'cd-new'] });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    sender.setTarget(null);
    await vi.advanceTimersByTimeAsync(NETWORK_RESEND_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('builds the broadcast body the display listens for (event "snapshot")', () => {
    expect(broadcastBody(['cd-a'], snap('idle', 0))).toEqual({ messages: [{ topic: 'cd-a', event: 'snapshot', payload: snap('idle', 0) }] });
  });
});

describe('network display wiring', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const ui = readFileSync(new URL('../src/customer-display/NetworkDisplay.tsx', import.meta.url), 'utf8');
  it('runs only for a signed-in store with the customer display feature, never in demo mode — iOS included', () => {
    expect(app).toContain("useNetworkDisplay({ active: signedIn && !isDemo && !!displayStoreId && displayConfig?.enabled === true");
    expect(app).toContain("if (!signedIn || isDemo || !session || !displayStoreId) { setDisplayConfig(null); return; }");
    expect(app).toContain('{!isDemo && session && <NetworkDisplaySettings');
  });
  it('pairs with the code typed by the cashier and this device id; lists and unlinks via parity ops', () => {
    expect(ui).toContain("request('display-pair', { code: compact, deviceId: id })");
    expect(ui).toContain("'display-links', { deviceId: id }");
    expect(ui).toContain("request('display-unlink', { id: link.id })");
  });
});

describe('โหมดใช้เครื่องนี้เป็นจอลูกค้า (ReceiverMode)', () => {
  const source = readFileSync('src/customer-display/ReceiverMode.tsx', 'utf8');
  const app = readFileSync('App.tsx', 'utf8');
  it('จับคู่ด้วยรหัสบนจอ → token → รับบิล Realtime ต่อใหม่เอง + ตรวจ snapshot', () => {
    for (const fragment of ['/api/customer-display/pair/start', '/api/customer-display/pair/poll', '/api/customer-display/link', 'RealtimeDisplayReceiver', 'validateCustomerDisplayMessage(payload)', 'useKeepAwake()', 'STALE_MS', "result.kind === 'unpaired'"]) {
      expect(source).toContain(fragment);
    }
  });
  it('เข้าโหมดได้จากหน้าเข้าสู่ระบบ (ไม่ต้องล็อกอิน) และจำโหมดไว้', () => {
    expect(app).toContain('label="ใช้เครื่องนี้เป็นจอลูกค้า"');
    expect(app).toContain('AsyncStorage.getItem(DISPLAY_MODE_KEY)');
    expect(app).toContain('if (displayMode) return <ReceiverMode');
  });
});
