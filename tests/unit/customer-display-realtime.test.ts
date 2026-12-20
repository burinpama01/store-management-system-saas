import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RECEIVER_BACKOFF_MS,
  RECEIVER_HEARTBEAT_MS,
  RealtimeDisplayReceiver,
  joinMessage,
  realtimeSocketUrl,
  snapshotFromMessage,
  type SocketLike,
} from '@/shared/customer-display/realtime-receiver';
import { validateCustomerDisplayMessage } from '@/shared/customer-display/validate';
import { validateCustomerDisplayMessage as legacyValidate } from '@/modules/grocery-pos/customer-display';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor(public url: string) {}
  send(data: string) { this.sent.push(data); }
  close() { this.closed = true; }
  open() { this.readyState = 1; this.onopen?.({}); }
  reply(topic: string, status = 'ok') { this.onmessage?.({ data: JSON.stringify({ topic: `realtime:${topic}`, event: 'phx_reply', payload: { status, response: {} }, ref: '1' }) }); }
  drop() { this.readyState = 3; this.onclose?.({}); }
}

const topic = `cd-${'a'.repeat(43)}`;
const bill = { channel: 'storeos:grocery-pos:customer-display', status: 'scanning', items: [], subtotal: 0, discount: 0, total: 0, updatedAt: '2026-12-20T00:00:00.000Z' };

describe('ตัวรับบิลจอลูกค้าผ่าน Realtime', () => {
  let sockets: FakeSocket[];
  let receiver: RealtimeDisplayReceiver;
  const got: unknown[] = [];
  const statuses: string[] = [];
  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    got.length = 0;
    statuses.length = 0;
    receiver = new RealtimeDisplayReceiver(
      { supabaseUrl: 'https://abc.supabase.co/', publishableKey: 'sb_publishable_x', topic, onSnapshot: (p) => got.push(p), onStatus: (s) => statuses.push(s) },
      { createSocket: (url) => { const s = new FakeSocket(url); sockets.push(s); return s; }, setTimeout, clearTimeout: (h) => clearTimeout(h as never), setInterval, clearInterval: (h) => clearInterval(h as never) },
    );
  });
  afterEach(() => { receiver.stop(); vi.useRealTimers(); });

  it('ต่อ wss + เข้าช่องแบบ public แล้วรับเฉพาะ event snapshot ของช่องนี้', () => {
    expect(realtimeSocketUrl('https://abc.supabase.co/', 'k y')).toBe('wss://abc.supabase.co/realtime/v1/websocket?apikey=k%20y&vsn=1.0.0');
    expect(joinMessage(topic, '1').payload.config.private).toBe(false);
    receiver.start();
    sockets[0].open();
    expect(JSON.parse(sockets[0].sent[0])).toMatchObject({ topic: `realtime:${topic}`, event: 'phx_join' });
    sockets[0].reply(topic);
    expect(statuses).toEqual(['connected']);
    sockets[0].onmessage?.({ data: JSON.stringify({ topic: `realtime:${topic}`, event: 'broadcast', payload: { event: 'snapshot', payload: bill } }) });
    sockets[0].onmessage?.({ data: JSON.stringify({ topic: 'realtime:cd-other', event: 'broadcast', payload: { event: 'snapshot', payload: bill } }) });
    sockets[0].onmessage?.({ data: JSON.stringify({ topic: `realtime:${topic}`, event: 'broadcast', payload: { event: 'other', payload: bill } }) });
    sockets[0].onmessage?.({ data: 'not json' });
    expect(got).toEqual([bill]);
  });

  it('heartbeat ทุก 25 วิ · เน็ตหลุดแล้วต่อใหม่เองแบบหน่วงเพิ่มขึ้น · เข้าช่องได้แล้วรีเซ็ต', () => {
    receiver.start();
    sockets[0].open();
    sockets[0].reply(topic);
    vi.advanceTimersByTime(RECEIVER_HEARTBEAT_MS);
    expect(sockets[0].sent.some((m) => JSON.parse(m).event === 'heartbeat')).toBe(true);
    sockets[0].drop();
    expect(statuses).toEqual(['connected', 'disconnected']);
    vi.advanceTimersByTime(RECEIVER_BACKOFF_MS[0]);
    expect(sockets).toHaveLength(2);
    sockets[1].drop();
    vi.advanceTimersByTime(RECEIVER_BACKOFF_MS[0]);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(RECEIVER_BACKOFF_MS[1] - RECEIVER_BACKOFF_MS[0]);
    expect(sockets).toHaveLength(3);
    sockets[2].open();
    sockets[2].reply(topic);
    expect(statuses.at(-1)).toBe('connected');
    sockets[2].drop();
    vi.advanceTimersByTime(RECEIVER_BACKOFF_MS[0]);
    expect(sockets).toHaveLength(4);
  });

  it('เข้าช่องไม่สำเร็จ = ปิดแล้วลองใหม่ · stop แล้วไม่ต่อใหม่อีก', () => {
    receiver.start();
    sockets[0].open();
    sockets[0].reply(topic, 'error');
    expect(sockets[0].closed).toBe(true);
    receiver.stop();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });

  it('snapshotFromMessage รับ object ได้ด้วย', () => {
    expect(snapshotFromMessage({ topic: `realtime:${topic}`, event: 'broadcast', payload: { event: 'snapshot', payload: bill } }, topic)).toEqual(bill);
    expect(snapshotFromMessage(null, topic)).toBeNull();
  });
});

describe('ตัวตรวจ snapshot ย้ายไป shared', () => {
  it('ตัวเดียวกับที่เว็บใช้ และไม่มี import นอก shared (แอปคอมไพล์ได้)', () => {
    expect(legacyValidate).toBe(validateCustomerDisplayMessage);
    expect(validateCustomerDisplayMessage(bill)).toBe(true);
    expect(validateCustomerDisplayMessage({ ...bill, channel: 'x' })).toBe(false);
    for (const file of ['src/shared/customer-display/validate.ts', 'src/shared/customer-display/realtime-receiver.ts', 'src/shared/customer-display/network-sender.ts']) {
      const imports = readFileSync(file, 'utf8').match(/from ["'][^"']+["']/g) ?? [];
      expect(imports.every((line) => line.includes('./')), file).toBe(true);
    }
  });
});

describe('สำเนาในแอป POS (Metro bundle ไฟล์นอกโฟลเดอร์แอปไม่ได้)', () => {
  it('mobile/pos-native/src/customer-display/shared ตรงกับ src/shared/customer-display ทุกไฟล์', () => {
    for (const name of ['snapshot', 'validate', 'network-sender', 'realtime-receiver']) {
      expect(readFileSync(`mobile/pos-native/src/customer-display/shared/${name}.ts`, 'utf8'), name).toBe(readFileSync(`src/shared/customer-display/${name}.ts`, 'utf8'));
    }
  });
  it('แอปไม่ import โค้ดรันไทม์จากนอกโฟลเดอร์แอป (import type ได้)', () => {
    for (const file of ['mobile/pos-native/src/customer-display/NetworkDisplay.tsx', 'mobile/pos-native/src/customer-display/ReceiverMode.tsx']) {
      const runtime = (readFileSync(file, 'utf8').match(/^import (?!type ).*from '\.\.\/\.\.\/\.\.\/\.\.\/src\/.*$/gm) ?? []);
      expect(runtime, file).toEqual([]);
    }
  });
});
