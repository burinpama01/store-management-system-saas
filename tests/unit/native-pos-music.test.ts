import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  state: vi.fn(), next: vi.fn(), previous: vi.fn(), playItem: vi.fn(), playBase: vi.fn(), remove: vi.fn(), history: vi.fn(), report: vi.fn(), search: vi.fn(), add: vi.fn(), removeSong: vi.fn(),
  billing: vi.fn(), store: vi.fn(), settings: vi.fn(), log: vi.fn(), features: vi.fn(),
}));
vi.mock('@/app/player/[storeSlug]/actions', () => ({
  getPlayerStateAction: m.state, advancePlayerAction: m.next, playPreviousAction: m.previous, playQueueItemAction: m.playItem, playBaseTrackAction: m.playBase, removeQueueItemAction: m.remove,
  getPlayHistoryAction: m.history, reportPlaybackAction: m.report, searchPlayerMusicAction: m.search, addStoreSongAction: m.add, removeStoreSongAction: m.removeSong,
}));
vi.mock('@/modules/billing/billing-service', () => ({ getOrganizationBillingState: m.billing }));
vi.mock('@/modules/billing/types', () => ({ DEFAULT_BILLING_STATE: {}, getPlanFeatures: m.features }));
vi.mock('@/modules/stores/repository', () => ({ getStore: m.store }));
vi.mock('@/modules/music-requests/repository', () => ({ getMusicPlayerSettings: m.settings }));
vi.mock('@/modules/system/event-log', () => ({ logSystemEvent: m.log }));
import { isNativeMusicAllowed, nativeMusic } from '@/modules/native-pos/music';

let n = 0;
// ร้านใหม่ทุกเทสต์: ผลตรวจแพ็กเกจ/ใบอนุญาตจำไว้ 60 วิ ต่อร้าน
const scope = (permission = 'orders.manage_qr') => ({ storeId: `store-${++n}`, organizationId: 'org', userId: 'user', can: (p: string) => p === permission });
const id = 'dQw4w9WgXcQ', uuid = '99999999-9999-4999-8999-999999999999';
const track = { source: 'base', youtubeVideoId: id, title: 'เพลง' };
const everyAction = [m.state, m.next, m.previous, m.playItem, m.playBase, m.remove, m.history, m.report, m.search, m.add, m.removeSong];

beforeEach(() => {
  vi.resetAllMocks();
  m.billing.mockResolvedValue({ plan: 'x' }); m.features.mockReturnValue({ musicRequest: true }); m.store.mockResolvedValue({ data: { musicLicenseStatus: 'approved' }, error: null });
  m.settings.mockResolvedValue({ data: { playerEnabled: true }, error: null }); m.log.mockResolvedValue(undefined);
});

describe('เครื่องเล่นเพลงในแอป POS', () => {
  it('ทุกคำสั่งติดด่านเดียวกับหน้าเว็บ: สิทธิ์ แพ็กเกจ ใบอนุญาต', async () => {
    const bodies: Array<[string, unknown]> = [['music-open', undefined], ['music-state', undefined], ['music-history', undefined], ['music-search', { query: 'x' }], ['music-control', { action: 'next' }]];
    for (const [operation, body] of bodies) {
      expect((await nativeMusic(operation, body, scope('pos.use'))).status).toBe(403);
      m.features.mockReturnValueOnce({ musicRequest: false }); expect((await nativeMusic(operation, body, scope())).status).toBe(403);
      for (const status of ['pending', 'none', 'rejected']) { m.store.mockResolvedValueOnce({ data: { musicLicenseStatus: status }, error: null }); expect((await nativeMusic(operation, body, scope())).status).toBe(403); }
      m.store.mockResolvedValueOnce({ data: null, error: 'db' }); expect((await nativeMusic(operation, body, scope())).status).toBe(403);
    }
    for (const action of everyAction) expect(action).not.toHaveBeenCalled();
  });
  it('ถามแพ็กเกจและใบอนุญาตครั้งเดียวต่อ 60 วิ แต่สิทธิ์ตรวจทุกครั้ง และอ่านไม่สำเร็จไม่จำ', async () => {
    const s = scope(); for (let i = 0; i < 5; i++) expect(await isNativeMusicAllowed(s)).toBe(true);
    expect(m.store).toHaveBeenCalledTimes(1); expect(m.billing).toHaveBeenCalledTimes(1);
    expect(await isNativeMusicAllowed({ ...s, can: () => false })).toBe(false);
    const failed = scope(); m.store.mockResolvedValueOnce({ data: null, error: 'db' }); expect(await isNativeMusicAllowed(failed)).toBe(false); expect(await isNativeMusicAllowed(failed)).toBe(true);
  });
  it('บอกว่าร้านยังไม่เปิดเครื่องเล่น และลง log ตอนเปิด', async () => {
    m.settings.mockResolvedValueOnce({ data: null, error: null }); expect((await nativeMusic('music-open', undefined, scope())).body).toEqual({ playerEnabled: false });
    expect((await nativeMusic('music-open', undefined, scope())).body).toEqual({ playerEnabled: true });
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ source: 'native-pos.music', action: 'musicOpen' }));
  });
  it('ส่งต่อคำสั่งไป action เดิมของเว็บ', async () => {
    for (const fn of [m.next, m.previous, m.playItem, m.playBase]) fn.mockResolvedValue({ next: track, error: null });
    for (const fn of [m.remove, m.add, m.removeSong, m.report]) fn.mockResolvedValue({ error: null });
    const s = scope(); const run = (body: unknown) => nativeMusic('music-control', body, s);
    expect(await run({ action: 'next', interrupted: true })).toEqual({ status: 200, body: { next: { videoId: id, title: 'เพลง', source: 'base' } } }); expect(m.next).toHaveBeenCalledWith({ interrupted: true });
    await run({ action: 'previous' }); expect(m.previous).toHaveBeenCalled();
    await run({ action: 'play-request', id: uuid }); expect(m.playItem).toHaveBeenCalledWith(uuid);
    await run({ action: 'play-song', videoId: id, title: 'a' }); expect(m.playBase).toHaveBeenCalledWith(id, 'a');
    await run({ action: 'remove-request', id: uuid }); expect(m.remove).toHaveBeenCalledWith(uuid);
    await run({ action: 'add-song', videoId: id, title: 'a' }); expect(m.add).toHaveBeenCalledWith(id, 'a');
    await run({ action: 'remove-song', videoId: id }); expect(m.removeSong).toHaveBeenCalledWith(id);
    await run({ action: 'report', videoId: id, state: 'paused', positionSeconds: 4 }); expect(m.report).toHaveBeenCalledWith({ videoId: id, state: 'paused', positionSeconds: 4 });
    m.next.mockResolvedValueOnce({ next: null, error: null }); expect((await run({ action: 'next' })).body).toEqual({ next: null });
    m.next.mockResolvedValueOnce({ next: null, error: 'พัง' }); expect(await run({ action: 'next' })).toEqual({ status: 409, body: { error: 'พัง' } });
  });
  it('ปฏิเสธคำสั่งผิดรูปแบบ', async () => {
    const s = scope();
    for (const body of [undefined, {}, { action: 'x' }, { action: 'play-request', id: 'x' }, { action: 'play-song', videoId: 'bad', title: '' }, { action: 'next', storeId: 'other' }, { action: 'report', videoId: id, state: 'playing', positionSeconds: -1 }]) expect((await nativeMusic('music-control', body, s)).status).toBe(400);
    expect((await nativeMusic('music-search', { query: ' ' }, s)).status).toBe(400);
    for (const action of everyAction) expect(action).not.toHaveBeenCalled();
  });
  it('สถานะคิวไม่ส่งข้อมูลเกินที่หน้าจอใช้', async () => {
    m.state.mockResolvedValue({ nowPlaying: { secret: 1 }, upcoming: [], basePlaylist: [], interrupt: false, waitingOnBase: false, interruptBaseOnRequest: true, customerScreenEnabled: false, error: null });
    expect((await nativeMusic('music-state', undefined, scope())).body).toEqual({ upcoming: [], basePlaylist: [], interrupt: false, waitingOnBase: false, interruptBaseOnRequest: true, customerScreenEnabled: false });
  });
});
