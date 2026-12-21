import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ resolve: vi.fn(), billing: vi.fn(), settings: vi.fn(), ads: vi.fn(), log: vi.fn(), canUse: vi.fn(), serviceDb: { service: true } }));
vi.mock('@/modules/customer-display-link/service', () => ({ resolveDisplayToken: m.resolve }));
vi.mock('@/modules/billing/billing-service', () => ({ getOrganizationBillingState: m.billing }));
vi.mock('@/modules/billing/types', () => ({ DEFAULT_BILLING_STATE: {}, canUseFeature: m.canUse }));
vi.mock('@/modules/settings/repository', () => ({ getCustomerDisplaySettings: m.settings }));
vi.mock('@/modules/ad-self-serve/server', () => ({ withLiveStoreAds: m.ads, serviceDb: async () => m.serviceDb }));
vi.mock('@/modules/system/event-log', () => ({ logSystemEvent: m.log }));

import { isCustomerDisplayQrImage, validateCustomerDisplayMessage } from '@/modules/grocery-pos/customer-display';
import { createLatestSnapshotPicker, fetchDisplayLink, isDisplaySnapshotMessage, idleSnapshot, isStaleSnapshot, parseDisplaySourceMode, DISPLAY_STALE_MS } from '@/app/display/display-link-client';
import { GET as linkRoute } from '@/app/api/customer-display/link/route';

const read = (path: string) => readFileSync(path, 'utf8');
const base = { channel: 'storeos:grocery-pos:customer-display', status: 'checkout', items: [{ name: 'ลาเต้', options: [], quantity: 1, unitPrice: 75, totalPrice: 75 }], subtotal: 75, discount: 0, total: 75, updatedAt: '2026-12-20T00:00:00.000Z' };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

beforeEach(() => {
  vi.clearAllMocks();
  m.canUse.mockReturnValue(true);
  m.billing.mockResolvedValue({});
  m.settings.mockResolvedValue({ data: { adEnabled: true }, error: null });
  m.ads.mockImplementation(async (settings: unknown) => settings);
});

describe('customer display snapshot from the native app', () => {
  it('accepts the app QR as a data-URI image (empty EMV payload) but not links or scripts', () => {
    expect(validateCustomerDisplayMessage({ ...base, payment: { method: 'qr_promptpay', amount: 75, promptPayPayload: '', imageUri: PNG } })).toBe(true);
    expect(validateCustomerDisplayMessage({ ...base, payment: { method: 'qr_promptpay', amount: 75, promptPayPayload: '' } })).toBe(false);
    expect(isCustomerDisplayQrImage('https://evil.example/qr.png')).toBe(false);
    expect(isCustomerDisplayQrImage('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isCustomerDisplayQrImage(`data:image/png;base64,${'A'.repeat(200_001)}`)).toBe(false);
    expect(isCustomerDisplayQrImage(PNG)).toBe(true);
  });

  it('the shared screen renders the image QR only when there is no EMV payload', () => {
    const screen = read('src/app/pos/grocery/display/CustomerDisplayScreen.tsx');
    expect(screen).toContain('isCustomerDisplayQrImage(payment.imageUri) && !payment.promptPayPayload.trim()');
    // ค่าเริ่มต้นยังเป็น BroadcastChannel ในเครื่องเดียวกัน — /pos/display เดิมไม่เปลี่ยนพฤติกรรม
    expect(screen).toContain('source = LOCAL_SOURCE');
    expect(screen).toContain('new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL)');
  });
});

describe('network display client', () => {
  it('maps link responses: 401 = unpaired, 403 = feature locked, bad body/5xx/throw = offline', async () => {
    const res = (status: number, body: unknown = {}) => async () => new Response(JSON.stringify(body), { status });
    expect(await fetchDisplayLink('t', res(401) as typeof fetch)).toEqual({ kind: 'unpaired' });
    expect(await fetchDisplayLink('t', res(403) as typeof fetch)).toEqual({ kind: 'locked' });
    expect(await fetchDisplayLink('t', res(500) as typeof fetch)).toEqual({ kind: 'offline' });
    expect(await fetchDisplayLink('t', res(200, { topic: 1 }) as typeof fetch)).toEqual({ kind: 'offline' });
    expect(await fetchDisplayLink('t', (async () => { throw new Error('net'); }) as typeof fetch)).toEqual({ kind: 'offline' });
    const ok = await fetchDisplayLink('tok', res(200, { topic: 'cd-x', supabaseUrl: 'https://s.supabase.co', publishableKey: 'pk', settings: null }) as typeof fetch);
    expect(ok).toEqual({ kind: 'ok', link: { topic: 'cd-x', supabaseUrl: 'https://s.supabase.co', publishableKey: 'pk', settings: null } });
  });

  it('a bill left open with no update goes back to idle; idle never goes stale', () => {
    expect(isStaleSnapshot({ status: 'scanning' }, 0, DISPLAY_STALE_MS + 1)).toBe(true);
    expect(isStaleSnapshot({ status: 'scanning' }, 0, DISPLAY_STALE_MS - 1)).toBe(false);
    expect(isStaleSnapshot({ status: 'idle' }, 0, DISPLAY_STALE_MS * 10)).toBe(false);
    expect(isStaleSnapshot(null, 0, DISPLAY_STALE_MS * 10)).toBe(false);
    expect(validateCustomerDisplayMessage(idleSnapshot())).toBe(true);
  });
});

describe('GET /api/customer-display/link', () => {
  const req = (token?: string) => new Request('https://x.test/api/customer-display/link', { headers: token ? { authorization: `Bearer ${token}` } : {} });

  it('401 without a valid token, 403 when the plan lost the feature', async () => {
    m.resolve.mockResolvedValue(null);
    expect((await linkRoute(req())).status).toBe(401);
    expect((await linkRoute(req('bad'))).status).toBe(401);
    m.resolve.mockResolvedValue({ linkId: 'l', topic: 'cd-x', storeId: 's', organizationId: 'o' });
    m.canUse.mockReturnValue(false);
    expect((await linkRoute(req('good'))).status).toBe(403);
  });

  it('returns the secret topic and ads; an ads read error keeps the old ads (settings undefined)', async () => {
    m.resolve.mockResolvedValue({ linkId: 'l', topic: 'cd-x', storeId: 's', organizationId: 'o' });
    const okRes = await linkRoute(req('good'));
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body).toMatchObject({ topic: 'cd-x', settings: { adEnabled: true } });
    // จอไม่มี session → ต้องอ่าน settings ผ่าน service client ไม่งั้น RLS ตัดโฆษณาทิ้ง
    expect(m.settings).toHaveBeenCalledWith('s', 'o', m.serviceDb);
    expect(okRes.headers.get('cache-control')).toBe('no-store');
    m.settings.mockResolvedValue({ data: null, error: { message: 'x' } });
    const kept = await (await linkRoute(req('good'))).json();
    expect('settings' in kept).toBe(false);
  });
});

describe('public routes', () => {
  it('only the display page and its three pairing/link endpoints skip the login redirect', () => {
    const mw = read('src/server/integrations/supabase/middleware.ts');
    expect(mw).toContain('request.nextUrl.pathname === "/display" ||');
    expect(mw).toContain('request.nextUrl.pathname === "/api/customer-display/pair/start" ||');
    expect(mw).toContain('request.nextUrl.pathname === "/api/customer-display/pair/poll" ||');
    expect(mw).toContain('request.nextUrl.pathname === "/api/customer-display/link" ||');
    expect(mw).not.toContain('startsWith("/display")');
    expect(mw).not.toContain('startsWith("/api/customer-display/")');
  });

  it('migration keeps the table service-role only and hashes secrets', () => {
    const sql = read('supabase/migrations/20261227120000_customer_display_links.sql');
    expect(sql).toContain('enable row level security');
    expect(sql).toContain('revoke all on public.customer_display_links from anon, authenticated');
    expect(sql).toContain('display_secret_hash text not null check (length(display_secret_hash) = 64)');
    expect(sql).toContain("topic ~ '^cd-[A-Za-z0-9_-]{40,64}$'");
  });
});

describe('E3W: จอรวมบิลเครื่องนี้ + เครื่องที่จับคู่ (source=latest)', () => {
  const snap = (status: string, total = 0) => ({ status, total });
  it('isDisplaySnapshotMessage: รับเฉพาะช่องบิลจอลูกค้า', () => {
    expect(isDisplaySnapshotMessage({ channel: 'storeos:grocery-pos:customer-display', status: 'scanning' })).toBe(true);
    expect(isDisplaySnapshotMessage({ channel: 'other', status: 'scanning' })).toBe(false);
    expect(isDisplaySnapshotMessage({ status: 'scanning' })).toBe(false);
    expect(isDisplaySnapshotMessage(null)).toBe(false);
  });
  it('parseDisplaySourceMode: latest เท่านั้นที่เปิดโหมดรวม ค่าอื่น = network', () => {
    expect(parseDisplaySourceMode('latest')).toBe('latest');
    expect(parseDisplaySourceMode(undefined)).toBe('network');
    expect(parseDisplaySourceMode(['latest'])).toBe('network');
    expect(parseDisplaySourceMode('local')).toBe('network');
  });
  it('โชว์บิลที่ยังไม่ว่างและอัปเดตล่าสุด; อีกเครื่องว่างไม่ทับบิลที่กำลังขาย', () => {
    const p = createLatestSnapshotPicker<{ status?: unknown; total?: number }>();
    const ipad = snap('scanning', 75);
    expect(p.push('network', ipad, 1000)).toBe(ipad);
    // เครื่องนี้ส่ง "ว่าง" ทีหลัง → ยังโชว์บิล iPad
    expect(p.push('local', snap('idle'), 2000)).toBe(ipad);
    // เครื่องนี้เริ่มขาย (ใหม่กว่า) → โชว์เครื่องนี้
    const here = snap('checkout', 120);
    expect(p.push('local', here, 3000)).toBe(here);
    // iPad อัปเดตทีหลัง → กลับไปโชว์ iPad
    const ipad2 = snap('scanning', 150);
    expect(p.push('network', ipad2, 4000)).toBe(ipad2);
    // ทั้งสองว่าง → ว่าง
    p.push('local', snap('idle'), 5000);
    const idle = snap('idle');
    expect(p.push('network', idle, 6000)).toBe(idle);
  });
  it('แหล่งที่เงียบเกินเวลา (เครื่องขายหลุด) ถือว่าว่าง และกลับไปโชว์อีกแหล่ง', () => {
    const p = createLatestSnapshotPicker<{ status?: unknown }>();
    const here = snap('scanning');
    p.push('local', here, 0);
    const ipad = snap('scanning');
    p.push('network', ipad, 1000);
    const idle = snap('idle');
    // iPad (ใหม่กว่า) หลุด → กลับไปที่เครื่องนี้ ซึ่งก็เงียบเกินแล้วเหมือนกัน → ว่าง
    expect(p.expire(1000 + DISPLAY_STALE_MS + 1, idle)).toBe(idle);
    // ไม่มีอะไรเปลี่ยน = null
    expect(p.expire(1000 + DISPLAY_STALE_MS + 2, idle)).toBeNull();
  });
});
