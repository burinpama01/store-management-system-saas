import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Cart } from '@/modules/pos/types';

// สลับสาขาตอนหน้าขายยังเปิดค้าง: บิล/ลูกค้าของสาขาใหม่ต้องไม่ไปขึ้นจอของสาขาเดิม (Codex P1 ใน PR #216)
type Sent = { topic: string; total: number };
let sent: Sent[];
let links: (storeId: string) => Promise<{ status: number; body: unknown }>;
const cart = (storeId: string, total: number) => ({ storeId, items: [], subtotal: total, discount: 0, total }) as unknown as Cart;
const linkBody = (storeId: string) => ({ status: 200, body: { storeId, topics: ['cd-' + storeId], supabaseUrl: 'https://sb', publishableKey: 'pk' } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  sent = [];
  links = async (storeId) => linkBody(storeId);
  const store = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (h: never) => clearTimeout(h), setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
  });
  vi.stubGlobal('document', { addEventListener: vi.fn(), visibilityState: 'visible' });
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    if (url.startsWith('/api/pos/customer-display/links')) {
      const { status, body } = await links(new URL(url, 'https://x').searchParams.get('storeId') ?? '');
      return { ok: status === 200, status, json: async () => body };
    }
    for (const message of JSON.parse(init!.body!).messages) sent.push({ topic: message.topic, total: message.payload.total });
    return { ok: true, status: 202 };
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function open() {
  const { publishCustomerDisplaySnapshot } = await import('@/modules/grocery-pos/customer-display');
  const { leaveNetworkDisplay } = await import('@/modules/grocery-pos/network-display');
  return { sell: (storeId: string, total: number) => publishCustomerDisplaySnapshot(cart(storeId, total), { storeId, status: 'scanning' }), publish: publishCustomerDisplaySnapshot, leaveNetworkDisplay };
}

it('สลับสาขาแล้วบิลใหม่ไปจอของสาขาใหม่เท่านั้น แม้ไม่ได้โหลดหน้าใหม่', async () => {
  const pos = await open();
  pos.sell('a', 10); await vi.advanceTimersByTimeAsync(500);
  pos.sell('b', 20); await vi.advanceTimersByTimeAsync(500);
  expect(sent).toEqual([{ topic: 'cd-a', total: 10 }, { topic: 'cd-b', total: 20 }]);
});

it('โหลดรายการจอของสาขาใหม่ล้มเหลว = ไม่ส่งไปไหน (ไม่ใช้จอสาขาเดิม)', async () => {
  const pos = await open();
  pos.sell('a', 10); await vi.advanceTimersByTimeAsync(500);
  links = async () => ({ status: 500, body: {} });
  pos.sell('b', 20); await vi.advanceTimersByTimeAsync(60_000);
  expect(sent.every((s) => s.topic === 'cd-a' && s.total === 10)).toBe(true);
  expect(sent).toHaveLength(1);
});

it('คำตอบของสาขาเดิมที่มาช้า ไม่ถูกใช้กับสาขาใหม่', async () => {
  let release!: () => void;
  links = (storeId) => storeId === 'a' ? new Promise((resolve) => { release = () => resolve(linkBody('a')); }) : Promise.resolve(linkBody(storeId));
  const pos = await open();
  pos.sell('a', 10);
  pos.sell('b', 20); await vi.advanceTimersByTimeAsync(500);
  release(); await vi.advanceTimersByTimeAsync(500);
  pos.sell('b', 30); await vi.advanceTimersByTimeAsync(500);
  expect(sent).toEqual([{ topic: 'cd-b', total: 20 }, { topic: 'cd-b', total: 30 }]);
});

it('บิลค้างของสาขาเดิมบนหน้าจอสาขาใหม่ไม่ถูกส่ง · ออกจากหน้าขายแล้วหยุดส่งซ้ำ', async () => {
  const pos = await open();
  pos.publish(cart('a', 10), { storeId: 'b', status: 'scanning' }); await vi.advanceTimersByTimeAsync(500);
  expect(sent).toEqual([]);
  pos.sell('b', 20); await vi.advanceTimersByTimeAsync(500);
  pos.leaveNetworkDisplay('b'); await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toEqual([{ topic: 'cd-b', total: 20 }]);
});

it('โหลดรายการจอพลาดครั้งแรก (409/เน็ตหลุด) ลองใหม่เอง จอได้บิลภายในไม่กี่วินาที', async () => {
  let calls = 0;
  links = async (storeId) => { calls += 1; if (calls === 1) return { status: 409, body: {} }; if (calls === 2) throw new Error('offline'); return linkBody(storeId); };
  const pos = await open();
  pos.sell('b', 20); await vi.advanceTimersByTimeAsync(10_000);
  expect(sent).toEqual([{ topic: 'cd-b', total: 20 }]);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(calls).toBe(3);
});
