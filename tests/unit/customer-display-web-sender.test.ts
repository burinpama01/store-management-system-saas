import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  perms: vi.fn(), feature: vi.fn(), permission: vi.fn(), list: vi.fn(), approve: vi.fn(), revoke: vi.fn(), log: vi.fn(), logError: vi.fn(),
  user: vi.fn(), stores: vi.fn(), current: vi.fn(),
}));
vi.mock('@/modules/auth/guards', () => ({ getOptionalResolvedCurrentPermissions: m.perms, requireFeature: m.feature, requirePermission: m.permission }));
vi.mock('@/modules/auth/session', () => ({ getCurrentUser: m.user, getUserStores: m.stores, resolveCurrentStore: m.current }));
vi.mock('@/modules/customer-display-link/service', () => ({ listSenderDisplayLinks: m.list, approveDisplayPairing: m.approve, revokeDisplayLink: m.revoke }));
vi.mock('@/modules/system/event-log', () => ({ logSystemEvent: m.log, logActionError: m.logError }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { GET } from '@/app/api/pos/customer-display/links/route';
import { pairWebDisplayAction, revokeStoreDisplayLinkAction, unpairWebDisplayAction } from '@/app/(dashboard)/settings/customer-display/display-link-actions';
import { promptPayQrImage, webDisplayDeviceId, WEB_DISPLAY_DEVICE_KEY } from '@/modules/grocery-pos/network-display';
import { isCustomerDisplayQrImage } from '@/shared/customer-display/validate';

const ctx = { storeId: 's1', organizationId: 'o1' };
const allow = (can = true) => m.perms.mockResolvedValue({ ctx, resolved: { can: () => can } });

beforeEach(() => {
  vi.clearAllMocks();
  m.feature.mockResolvedValue(undefined);
  m.permission.mockResolvedValue(undefined);
  m.user.mockResolvedValue({ id: 'u1' });
  m.stores.mockResolvedValue({ organizations: [], stores: [], memberships: [] });
  m.current.mockResolvedValue(ctx);
});

describe('GET /api/pos/customer-display/links (เว็บ POS ถามช่องของจอ)', () => {
  it('ไม่ล็อกอิน 401 · ไม่มี pos.use 403 · แพ็กเกจไม่มีฟีเจอร์ 403', async () => {
    m.perms.mockResolvedValue(null);
    expect((await GET(new Request('https://x/api/pos/customer-display/links?deviceId=web-abcdefgh'))).status).toBe(401);
    allow(false);
    expect((await GET(new Request('https://x/api/pos/customer-display/links?deviceId=web-abcdefgh'))).status).toBe(403);
    allow();
    m.feature.mockRejectedValue(new Error('NEXT_REDIRECT'));
    expect((await GET(new Request('https://x/api/pos/customer-display/links?deviceId=web-abcdefgh'))).status).toBe(403);
  });

  it('คืน topic ของเบราว์เซอร์นี้ในสาขานี้เท่านั้น · deviceId ที่ไม่ใช่ web- ไม่ถาม DB', async () => {
    allow();
    m.list.mockResolvedValue([{ topic: 'cd-1' }, { topic: 'cd-2' }]);
    const res = await GET(new Request('https://x/api/pos/customer-display/links?deviceId=web-abcdefgh'));
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await res.json()).topics).toEqual(['cd-1', 'cd-2']);
    expect(m.list).toHaveBeenCalledWith({ storeId: 's1', senderDeviceId: 'web-abcdefgh' });
    m.list.mockClear();
    await GET(new Request('https://x/api/pos/customer-display/links?deviceId=ipad-device-0001'));
    expect(m.list).not.toHaveBeenCalled();
  });
});

describe('หน้าขายค้างข้ามการสลับสาขา', () => {
  it('ถามจอของสาขาที่ไม่ใช่สาขาปัจจุบัน = 409 ไม่อ่านรายการจอ', async () => {
    allow();
    m.list.mockResolvedValue([]);
    expect((await GET(new Request('https://x/api/pos/customer-display/links?deviceId=web-abcdefgh&storeId=s2'))).status).toBe(409);
    expect(m.list).not.toHaveBeenCalled();
    const res = await GET(new Request('https://x/api/pos/customer-display/links?deviceId=web-abcdefgh&storeId=s1'));
    expect((await res.json()).storeId).toBe('s1');
  });
});

describe('หลังร้าน: จับคู่จอกับเว็บ POS / ยกเลิกจอ', () => {
  it('จับคู่ต้อง pos.use + ฟีเจอร์ และผูกกับสาขาปัจจุบัน + บันทึก log', async () => {
    m.approve.mockResolvedValue({ ok: true, linkId: 'l1', label: 'คอมพิวเตอร์ Windows' });
    expect(await pairWebDisplayAction({ code: 'ABCDEF', deviceId: 'web-abcdefgh' })).toEqual({ error: null });
    expect(m.permission).toHaveBeenCalledWith('pos.use');
    expect(m.feature).toHaveBeenCalledWith('customerDisplay');
    expect(m.approve).toHaveBeenCalledWith({ code: 'ABCDEF', senderDeviceId: 'web-abcdefgh', userId: 'u1', storeId: 's1', organizationId: 'o1' });
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'display-link.approved' }));
    expect((await pairWebDisplayAction({ code: 'ABCDEF', deviceId: 'ipad-1234567' })).error).toBeTruthy();
  });

  it('ยกเลิกจอต้อง settings.manage_store · จำกัดสาขาปัจจุบัน', async () => {
    m.revoke.mockResolvedValue(true);
    expect(await revokeStoreDisplayLinkAction('l1')).toEqual({ error: null });
    expect(m.permission).toHaveBeenCalledWith('settings.manage_store');
    expect(m.revoke).toHaveBeenCalledWith({ linkId: 'l1', storeId: 's1', userId: 'u1' });
    m.revoke.mockResolvedValue(false);
    expect((await revokeStoreDisplayLinkAction('l1')).error).toBeTruthy();
  });
});

describe('เว็บ POS ส่งบิลไปจอผ่านเครือข่าย', () => {
  it('รหัสเบราว์เซอร์ขึ้นต้น web- และจำไว้', () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    const first = webDisplayDeviceId(storage);
    expect(first).toMatch(/^web-[0-9a-f-]{36}$/);
    expect(map.get(WEB_DISPLAY_DEVICE_KEY)).toBe(first);
    expect(webDisplayDeviceId(storage)).toBe(first);
    expect(webDisplayDeviceId(null)).toBeNull();
  });

  it('ต่อเข้ากับ publishCustomerDisplaySnapshot ที่ทุกหน้าขายเรียกอยู่แล้ว · หน้าหลังร้านมีการ์ดจอผ่านเครือข่าย', () => {
    expect(readFileSync('src/modules/grocery-pos/customer-display.ts', 'utf8')).toContain('pushNetworkDisplaySnapshot(snapshot, input.storeId)');
    const page = readFileSync('src/app/(dashboard)/settings/customer-display/page.tsx', 'utf8');
    expect(page).toContain('<NetworkDisplayLinks');
    expect(page).toContain('listStoreDisplayLinks');
  });
});

describe('promptPayQrImage (แอปที่เป็นจอวาด QR จาก payload เองไม่ได้)', () => {
  it('สร้าง PNG data URI ที่ผ่านเกณฑ์รูป QR ของจอ และใช้แคชเมื่อ payload เดิม', async () => {
    const payload = '00020101021229370016A000000677010111011300665500160465802TH530376454061100.006304ABCD';
    const first = await promptPayQrImage(payload);
    expect(first).toMatch(/^data:image\/png;base64,/);
    expect(isCustomerDisplayQrImage(first)).toBe(true);
    expect(await promptPayQrImage(payload)).toBe(first);
  });
});

describe('หน้าขาย: พนักงานจับคู่/ยกเลิกจอของเครื่องตัวเอง', () => {
  const staffOnly = () => m.permission.mockImplementation(async (key: string) => { if (key !== 'pos.use') throw new Error(`Missing permission: ${key}`); });

  it('พนักงาน (มีแค่ pos.use) จับคู่ได้ และยกเลิกได้เฉพาะจอของเบราว์เซอร์นี้', async () => {
    staffOnly();
    m.approve.mockResolvedValue({ ok: true, linkId: 'l1', label: null });
    m.revoke.mockResolvedValue(true);
    expect(await pairWebDisplayAction({ code: 'ABCDEF', deviceId: 'web-abcdefgh' })).toEqual({ error: null });
    expect(await unpairWebDisplayAction({ linkId: 'l1', deviceId: 'web-abcdefgh' })).toEqual({ error: null });
    expect(m.revoke).toHaveBeenCalledWith({ linkId: 'l1', storeId: 's1', userId: 'u1', senderDeviceId: 'web-abcdefgh' });
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'display-link.revoked', actorUserId: 'u1' }));
  });

  it('ยกเลิกจอทั้งสาขายังเป็นของผู้จัดการ · deviceId ผิดรูปแบบไม่แตะ DB', async () => {
    staffOnly();
    expect((await revokeStoreDisplayLinkAction('l1')).error).toContain('settings.manage_store');
    expect((await unpairWebDisplayAction({ linkId: 'l1', deviceId: 'ipad-device-0001' })).error).toBeTruthy();
    expect(m.revoke).not.toHaveBeenCalled();
  });

  it('แพ็กเกจปิดฟีเจอร์แล้ว: จับคู่ใหม่ไม่ได้ แต่ยังยกเลิกจอเก่าได้', async () => {
    m.feature.mockRejectedValue(new Error('แพ็กเกจไม่รองรับ'));
    m.revoke.mockResolvedValue(true);
    expect((await pairWebDisplayAction({ code: 'ABCDEF', deviceId: 'web-abcdefgh' })).error).toBe('แพ็กเกจไม่รองรับ');
    expect(await unpairWebDisplayAction({ linkId: 'l1', deviceId: 'web-abcdefgh' })).toEqual({ error: null });
  });

  it('ปุ่มจับคู่ในหน้าขายทั้งสองแบบขึ้นเฉพาะร้านที่มีฟีเจอร์จอลูกค้า', () => {
    expect(readFileSync('src/app/pos/PosTerminal.tsx', 'utf8')).toContain('{customerDisplayEnabled ? <DisplayPairingPanel /> : null}');
    expect(readFileSync('src/app/pos/grocery/GroceryPosTerminal.tsx', 'utf8')).toContain('{customerDisplayEnabled ? <DisplayPairingButton');
  });

  it('รายการจอสำหรับหน้าขายมีแค่ id/ชื่อ/สถานะ', async () => {
    allow();
    m.list.mockResolvedValue([{ id: 'l1', label: 'คอม', status: 'paired', topic: 'cd-1', pairedAt: null, lastSeenAt: null }]);
    const res = await GET(new Request('https://x/api/pos/customer-display/links?deviceId=web-abcdefgh'));
    expect((await res.json()).displays).toEqual([{ id: 'l1', label: 'คอม', status: 'paired' }]);
  });
});
