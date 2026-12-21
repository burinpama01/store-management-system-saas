import { beforeEach, describe, expect, it, vi } from 'vitest';

// ฐานข้อมูลจำลองในหน่วยความจำ — รองรับเฉพาะคำสั่งที่ service ใช้ (eq/in/gt/lt, select/insert/update/delete)
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ rows: [] as Row[] }));

function query(table: string) {
  if (table !== 'customer_display_links') throw new Error(`unexpected table ${table}`);
  const filters: Array<(row: Row) => boolean> = [];
  let op: 'select' | 'update' | 'delete' | 'insert' = 'select';
  let patch: Row = {};
  let inserted: Row | null = null;
  let headCount = false;
  let returning = false;
  let limitN: number | null = null;
  const matches = () => db.rows.filter((row) => filters.every((f) => f(row)));
  const run = () => {
    if (op === 'insert') {
      const row = { id: crypto.randomUUID(), status: 'pending', created_at: new Date().toISOString(), ...inserted };
      db.rows.push(row);
      return { data: [row], error: null };
    }
    const hit = matches();
    if (op === 'update') {
      for (const row of hit) Object.assign(row, patch);
      return { data: returning ? hit.map((r) => ({ ...r })) : null, error: null };
    }
    if (op === 'delete') {
      db.rows = db.rows.filter((row) => !hit.includes(row));
      return { data: null, error: null };
    }
    if (headCount) return { data: null, count: hit.length, error: null };
    return { data: (limitN === null ? hit : hit.slice(0, limitN)).map((r) => ({ ...r })), error: null };
  };
  const builder: Record<string, unknown> = {
    select(_cols?: string, opts?: { count?: string; head?: boolean }) {
      if (op === 'select') headCount = Boolean(opts?.head);
      else returning = true;
      return builder;
    },
    insert(row: Row) { op = 'insert'; inserted = row; return builder; },
    update(values: Row) { op = 'update'; patch = values; return builder; },
    delete() { op = 'delete'; return builder; },
    eq(col: string, value: unknown) { filters.push((row) => row[col] === value); return builder; },
    in(col: string, values: unknown[]) { filters.push((row) => values.includes(row[col])); return builder; },
    gt(col: string, value: string) { filters.push((row) => String(row[col]) > value); return builder; },
    lt(col: string, value: string) { filters.push((row) => String(row[col]) < value); return builder; },
    order() { return builder; },
    limit(n: number) { limitN = n; return builder; },
    single() { const res = run(); return Promise.resolve({ data: (res.data as Row[])[0] ?? null, error: null }); },
    maybeSingle() { const res = run(); return Promise.resolve({ data: (res.data as Row[] | null)?.[0] ?? null, error: null }); },
    then(resolve: (value: unknown) => void, reject: (reason: unknown) => void) { try { resolve(run()); } catch (e) { reject(e); } },
  };
  return builder;
}

vi.mock('@/server/integrations/supabase/server', () => ({ createSupabaseServiceClient: async () => ({ from: query }) }));

import {
  DISPLAY_MAX_LINKS_PER_SENDER,
  DISPLAY_PAIR_MAX_PER_IP,
  DisplayPairRateLimitError,
  approveDisplayPairing,
  isSenderDeviceId,
  listSenderDisplayLinks,
  newDisplayTopic,
  normalizeDisplayCode,
  pollDisplayPairing,
  resolveDisplayToken,
  listStoreDisplayLinks,
  revokeDisplayLink,
  startDisplayPairing,
} from '@/modules/customer-display-link/service';

const store = { storeId: '10000000-0000-4000-8000-000000000001', organizationId: '20000000-0000-4000-8000-000000000002', userId: '30000000-0000-4000-8000-000000000003' };
const device = 'ipad-device-0001';

async function pairDisplay() {
  const started = await startDisplayPairing({ label: 'คอมพิวเตอร์ Windows', ipHash: null });
  const approved = await approveDisplayPairing({ code: started.code.toLowerCase().replace('-', ' '), senderDeviceId: device, ...store });
  const polled = await pollDisplayPairing({ requestId: started.requestId, secret: started.secret });
  return { started, approved, polled };
}

beforeEach(() => { db.rows = []; });

describe('customer display link helpers', () => {
  it('normalizes the code the cashier types and validates device ids', () => {
    expect(normalizeDisplayCode(' abc def ')).toBe('ABC-DEF');
    expect(normalizeDisplayCode('ABC-DEF')).toBe('ABC-DEF');
    expect(normalizeDisplayCode('ABCDE')).toBeNull();
    expect(normalizeDisplayCode(123)).toBeNull();
    expect(isSenderDeviceId('2f6c1d2e-6a2b-4b8e-9b9e-1f2a3b4c5d6e')).toBe(true);
    expect(isSenderDeviceId('short')).toBe(false);
    expect(isSenderDeviceId('bad id with spaces')).toBe(false);
  });

  it('makes a secret topic matching the database check (cd- + base64url of 32 bytes)', () => {
    const topic = newDisplayTopic();
    expect(topic).toMatch(/^cd-[A-Za-z0-9_-]{40,64}$/);
    expect(newDisplayTopic()).not.toBe(topic);
  });
});

describe('customer display pairing flow', () => {
  it('display code → cashier approves → display gets a token once → token resolves to the secret topic', async () => {
    const { started, approved, polled } = await pairDisplay();
    expect(started.code).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
    expect(approved).toMatchObject({ ok: true, label: 'คอมพิวเตอร์ Windows' });
    expect(polled.status).toBe('paired');
    if (polled.status !== 'paired') throw new Error('not paired');
    expect(polled).toMatchObject({ storeId: store.storeId, organizationId: store.organizationId });
    // ความลับไม่เก็บเป็นข้อความดิบ
    const row = db.rows[0];
    expect(JSON.stringify(row)).not.toContain(started.secret);
    expect(JSON.stringify(row)).not.toContain(polled.token);
    // token ได้ครั้งเดียว — ถามซ้ำ (เช่น แท็บที่สอง) ไม่ได้ token ใหม่
    expect((await pollDisplayPairing({ requestId: started.requestId, secret: started.secret })).status).toBe('gone');

    const link = await resolveDisplayToken(polled.token);
    expect(link).toMatchObject({ storeId: store.storeId, topic: row.topic });
    expect(await resolveDisplayToken('x'.repeat(43))).toBeNull();
  });

  it('wrong secret, wrong code and expired codes do not pair', async () => {
    const started = await startDisplayPairing({ ipHash: null });
    expect(await pollDisplayPairing({ requestId: started.requestId, secret: 'wrong' })).toEqual({ status: 'gone' });
    expect((await pollDisplayPairing({ requestId: started.requestId, secret: started.secret })).status).toBe('pending');
    expect(await approveDisplayPairing({ code: 'ZZZ-ZZZ', senderDeviceId: device, ...store })).toMatchObject({ ok: false });
    expect(await approveDisplayPairing({ code: started.code, senderDeviceId: 'bad', ...store })).toMatchObject({ ok: false });
    db.rows[0].expires_at = new Date(Date.now() - 1000).toISOString();
    expect(await approveDisplayPairing({ code: started.code, senderDeviceId: device, ...store })).toMatchObject({ ok: false });
    expect((await pollDisplayPairing({ requestId: started.requestId, secret: started.secret })).status).toBe('expired');
  });

  it('lists the links of this sender device only, and revoking stops the token', async () => {
    const { polled } = await pairDisplay();
    if (polled.status !== 'paired') throw new Error('not paired');
    expect(await listSenderDisplayLinks({ storeId: store.storeId, senderDeviceId: device })).toHaveLength(1);
    expect(await listSenderDisplayLinks({ storeId: store.storeId, senderDeviceId: 'other-device-01' })).toHaveLength(0);
    expect(await listSenderDisplayLinks({ storeId: '90000000-0000-4000-8000-000000000009', senderDeviceId: device })).toHaveLength(0);

    const linkId = db.rows[0].id as string;
    // สาขาอื่นยกเลิกไม่ได้
    expect(await revokeDisplayLink({ linkId, storeId: '90000000-0000-4000-8000-000000000009', userId: store.userId })).toBe(false);
    expect(await revokeDisplayLink({ linkId, storeId: store.storeId, userId: store.userId, senderDeviceId: 'web-other-device-1' })).toBe(false);
    expect(await revokeDisplayLink({ linkId, storeId: store.storeId, userId: store.userId, senderDeviceId: device })).toBe(true);
    expect(await resolveDisplayToken(polled.token)).toBeNull();
    expect(await listSenderDisplayLinks({ storeId: store.storeId, senderDeviceId: device })).toHaveLength(0);
  });

  it('an approved display that never picked up its token drops out of the sender list after the pickup window', async () => {
    const started = await startDisplayPairing({ ipHash: null });
    await approveDisplayPairing({ code: started.code, senderDeviceId: device, ...store });
    expect(await listSenderDisplayLinks({ storeId: store.storeId, senderDeviceId: device })).toHaveLength(1);
    db.rows[0].expires_at = new Date(Date.now() - 1000).toISOString();
    expect(await listSenderDisplayLinks({ storeId: store.storeId, senderDeviceId: device })).toHaveLength(0);
  });

  it('limits links per sender device and new codes per IP', async () => {
    for (let i = 0; i < DISPLAY_MAX_LINKS_PER_SENDER; i += 1) await pairDisplay();
    const extra = await startDisplayPairing({ ipHash: null });
    expect(await approveDisplayPairing({ code: extra.code, senderDeviceId: device, ...store })).toMatchObject({ ok: false });

    db.rows = [];
    const ipHash = 'a'.repeat(64);
    for (let i = 0; i < DISPLAY_PAIR_MAX_PER_IP; i += 1) await startDisplayPairing({ ipHash });
    await expect(startDisplayPairing({ ipHash })).rejects.toBeInstanceOf(DisplayPairRateLimitError);
  });
});

describe('รอบแก้หลังรีวิว + หลังร้าน', () => {
  beforeEach(() => { db.rows = []; });

  it('แถว approved ที่จอไม่มารับ token จนหมดอายุ ถูกเก็บกวาด ไม่กินโควตา 5 จอ', async () => {
    for (let i = 0; i < DISPLAY_MAX_LINKS_PER_SENDER; i += 1) {
      const started = await startDisplayPairing({ label: null, ipHash: null });
      expect((await approveDisplayPairing({ code: started.code, senderDeviceId: device, ...store })).ok).toBe(true);
    }
    const blocked = await startDisplayPairing({ label: null, ipHash: null });
    expect((await approveDisplayPairing({ code: blocked.code, senderDeviceId: device, ...store })).ok).toBe(false);
    // จอไม่มารับเกิน 1 ชม. หลังหมดเวลารับ
    for (const row of db.rows) if (row.status === 'approved') row.expires_at = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const next = await startDisplayPairing({ label: null, ipHash: null });
    expect(db.rows.filter((row) => row.status === 'approved')).toHaveLength(0);
    expect((await approveDisplayPairing({ code: next.code, senderDeviceId: device, ...store })).ok).toBe(true);
  });

  it('token สั้นกว่า 43 ตัว ไม่ถาม DB', async () => {
    expect(await resolveDisplayToken('x'.repeat(42))).toBeNull();
  });

  it('หลังร้านเห็นทุกจอของสาขา แยกเว็บ/แอป ไม่ส่งชื่อช่องออกไป', async () => {
    await pairDisplay();
    const started = await startDisplayPairing({ label: 'เบราว์เซอร์ Android', ipHash: null });
    await approveDisplayPairing({ code: started.code, senderDeviceId: 'web-1234567890abcdef', ...store });
    const links = await listStoreDisplayLinks(store.storeId);
    expect(links.map((link) => link.senderKind).sort()).toEqual(['app', 'web']);
    expect(JSON.stringify(links)).not.toContain('cd-');
    expect(await listStoreDisplayLinks('10000000-0000-4000-8000-000000000099')).toEqual([]);
  });
});
