import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLANK_REASON, CONFIG_REFRESH_MS, configRetryMs, NOT_READY_REASON, NOT_READY_RETRIES, NOT_READY_RETRY_MS, RENDER_TIMEOUT_MS, screenStatusText, SHOW_TIMEOUT_MS, SHOW_TIMEOUT_REASON, startSecondScreen, type ScreenInfo, type SecondScreenStatus } from '../src/domain/second-screen';

const T2: ScreenInfo = { id: 1, name: 'HDMI Screen', width: 1920, height: 1080 };

/** จอจำลอง: แจ้ง event แบบเดียวกับโมดูล Android (เปิด/ปิด/เสียบ/ถอด) */
function device(list: ScreenInfo[] = [T2], page: 'draws' | 'blank' = 'draws') {
  let showing = false; let renders = 0; let cb: (e: { displays: ScreenInfo[]; showing: boolean }) => void = () => undefined;
  const d = { list, page, status: [] as SecondScreenStatus[], report: vi.fn(),
    emit: () => cb({ displays: d.list, showing }),
    show: vi.fn(async () => { showing = true; if (d.page === 'draws') renders += 1; d.emit(); return true; }),
    hide: vi.fn(async () => { showing = false; d.emit(); }),
    start: () => startSecondScreen({ report: d.report, onStatus: s => d.status.push(s), renderCount: () => renders,
      screen: { displays: () => d.list, isShowing: () => showing, show: () => d.show(), hide: () => d.hide(), onChange: next => { cb = next; return { remove: () => { cb = () => undefined; } }; } } }),
    last: () => d.status.at(-1),
  };
  return d;
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('เปิดจอที่สองเอง', () => {
  it('เครื่อง 2 จอ (SUNMI T2): เปิดทันทีโดยไม่ต้องกดอะไร', async () => {
    const d = device(); d.start(); await wait(0);
    expect(d.show).toHaveBeenCalledTimes(1);
    expect(d.last()).toEqual({ state: 'showing' });
    expect(d.report).toHaveBeenCalledExactlyOnceWith('opened', { display: 'HDMI Screen', width: 1920, height: 1080 });
  });

  it('ยังไม่มีจอ → เสียบทีหลังเปิดเอง · ถอดแล้วเสียบใหม่เปิดอีก', async () => {
    const d = device([]); d.start(); await wait(0);
    expect(d.show).not.toHaveBeenCalled();
    d.list = [T2]; d.emit(); await wait(0);
    expect(d.last()).toEqual({ state: 'showing' });
    d.list = []; await d.hide();
    expect(d.last()).toEqual({ state: 'none' });
    expect(d.report).toHaveBeenLastCalledWith('removed');
    d.list = [T2]; d.emit(); await wait(0);
    expect(d.show).toHaveBeenCalledTimes(2);
  });

  it('คำสั่งเปิดจอค้างไม่ตอบ → บอกว่าล้ม แล้วกดเปิดใหม่ได้', async () => {
    const d = device(); d.show.mockImplementationOnce(() => new Promise(() => undefined));
    const control = d.start(); await wait(SHOW_TIMEOUT_MS);
    expect(d.last()).toEqual({ state: 'failed', reason: SHOW_TIMEOUT_REASON });
    control.retry(); await wait(0);
    expect(d.last()).toEqual({ state: 'showing' });
    await wait(SHOW_TIMEOUT_MS * 2);
    expect(d.last()).toEqual({ state: 'showing' }); expect(d.show).toHaveBeenCalledTimes(2);
  });

  it('ตอบช้ากว่ากำหนดแต่เปิดได้จริง → กลับเป็นกำลังแสดง ไม่เปิดซ้ำ', async () => {
    const d = device(); const real = d.show.getMockImplementation()!;
    d.show.mockImplementationOnce(async () => { await new Promise(r => setTimeout(r, SHOW_TIMEOUT_MS + 5_000)); return real(); });
    d.start(); await wait(SHOW_TIMEOUT_MS + 6_000);
    expect(d.last()).toEqual({ state: 'showing' }); expect(d.show).toHaveBeenCalledTimes(1);
  });

  it('หน้าแอปยังสร้างไม่เสร็จ → ลองใหม่เอง แต่ไม่วนไม่จบ', async () => {
    const d = device(); d.show.mockResolvedValueOnce(false); d.start(); await wait(NOT_READY_RETRY_MS);
    expect(d.last()).toEqual({ state: 'showing' });
    const never = device(); never.show.mockResolvedValue(false); never.start(); await wait(NOT_READY_RETRY_MS * 50);
    expect(never.show).toHaveBeenCalledTimes(NOT_READY_RETRIES + 1);
    expect(never.last()).toEqual({ state: 'failed', reason: NOT_READY_REASON });
  });

  it('จอเปิดแต่ว่าง → เปิดใหม่ 1 ครั้ง แล้วบอกสาเหตุ ไม่บอกว่าแสดงอยู่', async () => {
    const d = device([T2], 'blank'); d.start(); await wait(RENDER_TIMEOUT_MS * 6);
    expect(d.show).toHaveBeenCalledTimes(2);
    expect(d.last()).toEqual({ state: 'failed', reason: BLANK_REASON });
    expect(d.status).not.toContainEqual({ state: 'showing' });
    expect(d.report).toHaveBeenCalledExactlyOnceWith('failed', { display: 'HDMI Screen', error: BLANK_REASON });
  });

  it('จอว่างครั้งแรกแต่เปิดใหม่แล้วขึ้น → ใช้งานต่อได้', async () => {
    const d = device([T2], 'blank'); d.start(); await wait(RENDER_TIMEOUT_MS - 500);
    d.page = 'draws'; await wait(2000);
    expect(d.last()).toEqual({ state: 'showing' });
    expect(d.report).not.toHaveBeenCalledWith('failed', expect.anything());
  });

  it('เปิดล้ม → ไม่วน · ลองใหม่ได้ · log สาเหตุเดิมครั้งเดียว', async () => {
    const d = device(); d.show.mockRejectedValue(new Error('no display')); const c = d.start(); await wait(60_000); d.emit(); await wait(0);
    expect(d.show).toHaveBeenCalledTimes(1);
    c.retry(); await wait(0);
    expect(d.show).toHaveBeenCalledTimes(2);
    expect(d.report).toHaveBeenCalledTimes(1);
    d.show.mockReset(); d.show.mockImplementation(async () => { d.page = 'draws'; return false; });
    c.stop(); c.retry(); await wait(60_000);
    expect(d.show).not.toHaveBeenCalled();
  });

  it('ปิดสวิตช์/ออกจากร้าน → ซ่อนจอ และไม่เปิดกลับเอง', async () => {
    const d = device(); const c = d.start(); await wait(0);
    c.stop(); await wait(60_000);
    expect(d.hide).toHaveBeenCalledTimes(1);
    expect(d.show).toHaveBeenCalledTimes(1);
  });
});

it('ค่าร้านโหลดไม่สำเร็จลองใหม่เร็ว แต่ปกติยังทุก 5 นาที (ไม่เพิ่มคำขอ)', () => {
  expect([0, 1, 2, 3].map(configRetryMs)).toEqual([CONFIG_REFRESH_MS, 15_000, 30_000, 60_000]);
  expect(configRetryMs(50)).toBe(CONFIG_REFRESH_MS);
});

it('หน้าตั้งค่าบอกสาเหตุที่จอลูกค้าไม่ขึ้นแยกกันทุกกรณี', () => {
  const base = { featureOn: true, enabled: true, display: T2, status: { state: 'none' } as SecondScreenStatus };
  const texts = [
    screenStatusText({ ...base, featureOn: false }), screenStatusText({ ...base, display: undefined }), screenStatusText({ ...base, enabled: false }),
    screenStatusText({ ...base, featureOn: null }), screenStatusText({ ...base, status: { state: 'failed', reason: BLANK_REASON } }),
    screenStatusText({ ...base, status: { state: 'showing' } }), screenStatusText({ ...base, status: { state: 'opening' } }),
  ];
  expect(new Set(texts).size).toBe(texts.length);
  expect(texts[4]).toContain(BLANK_REASON);
});

it('โฆษณาโหลดไม่ขึ้นเลย → หน้าต้อนรับ ไม่ใช่จอว่าง', () => {
  const source = readFileSync(new URL('../src/customer-display/CustomerDisplayScreen.tsx', import.meta.url), 'utf8');
  expect(source).toContain('if (!slide) return fallback;');
  expect(source).toContain('fallback={welcome}');
});

it('โมดูล Android หาจอที่ไม่ประกาศเป็นจอนำเสนอด้วย แต่ไม่ใช้จอส่วนตัวของแอปอื่น', () => {
  const kt = readFileSync(new URL('../modules/customer-display/android/src/main/java/expo/modules/customerdisplay/CustomerDisplayModule.kt', import.meta.url), 'utf8');
  expect(kt).toMatch(/DISPLAY_CATEGORY_PRESENTATION\)\.filter\(usable\)\s*\.ifEmpty/);
  expect(kt).toContain('Display.FLAG_PRIVATE) == 0');
});
