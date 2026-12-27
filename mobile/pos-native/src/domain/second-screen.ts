/**
 * ตัวเปิดจอลูกค้าบนจอที่สองของเครื่อง (POS 2 จอ เช่น SUNMI T2 / ต่อ HDMI)
 * พบจอเมื่อไรเปิดเอง · เปิดแล้วต้องมีหน้าขึ้นจริง ไม่งั้นเปิดใหม่ 1 ครั้งแล้วบอกสาเหตุ
 */
export interface ScreenInfo { id: number; name: string; width: number; height: number }
export interface SecondScreen {
  displays(): ScreenInfo[];
  isShowing(): boolean;
  show(): Promise<boolean>;
  hide(): Promise<void>;
  onChange(cb: (event: { displays: ScreenInfo[]; showing: boolean }) => void): { remove(): void };
}
export type SecondScreenStatus = { state: 'none' | 'opening' | 'showing' } | { state: 'failed'; reason: string };
export type SecondScreenReport = (event: 'opened' | 'removed' | 'failed', extra?: Record<string, unknown>) => void;

/** เปิดแล้วต้องวาดหน้าได้ภายในเวลานี้ (เครื่อง RAM น้อยวาดช้า) */
export const RENDER_TIMEOUT_MS = 10_000;
/** เครื่องยังไม่พร้อม (หน้าแอปกำลังสร้าง) — ลองใหม่เอง ไม่เกินจำนวนครั้งนี้ */
export const NOT_READY_RETRY_MS = 3_000;
export const NOT_READY_RETRIES = 5;
/** คำสั่งเปิดจอไม่ตอบกลับภายในเวลานี้ = ถือว่าล้ม (กดเปิดใหม่ได้) */
export const SHOW_TIMEOUT_MS = 20_000;
export const SHOW_TIMEOUT_REASON = 'เครื่องไม่ตอบกลับคำสั่งเปิดจอที่สอง';
export const BLANK_REASON = 'เปิดจอแล้วแต่หน้าจอลูกค้าไม่ขึ้น (จอว่าง)';
export const NOT_READY_REASON = 'เครื่องยังไม่พร้อมเปิดจอที่สอง';

/** ค่าร้านโหลดไม่สำเร็จ = ลองใหม่ 15 วิ 30 วิ … ไม่เกิน 5 นาที (สำเร็จ = ทุก 5 นาทีเท่าเดิม) */
export const CONFIG_REFRESH_MS = 5 * 60_000;
export function configRetryMs(failures: number): number {
  return failures <= 0 ? CONFIG_REFRESH_MS : Math.min(CONFIG_REFRESH_MS, 15_000 * 2 ** (failures - 1));
}

/** ข้อความในหน้าตั้งค่า — บอกสาเหตุที่จอลูกค้าไม่ขึ้นให้ครบทุกกรณี */
export function screenStatusText({ featureOn, enabled, display, status }: { featureOn: boolean | null; enabled: boolean; display?: ScreenInfo; status: SecondScreenStatus }): string {
  if (featureOn === false) return 'แพ็กเกจของร้านยังไม่เปิดฟีเจอร์จอลูกค้า';
  if (!display) return 'ยังไม่พบจอที่สอง — เครื่อง POS 2 จอ หรือเสียบจอ HDMI/USB-C แล้วจะเปิดเอง';
  if (!enabled) return `พบ ${display.name} · ปิดอยู่ — เปิดสวิตช์เพื่อแสดงจอลูกค้า`;
  if (featureOn === null) return `พบ ${display.name} · กำลังโหลดค่าของร้าน (ต้องต่ออินเทอร์เน็ต)`;
  if (status.state === 'failed') return `พบ ${display.name} แต่เปิดไม่สำเร็จ: ${status.reason}`;
  if (status.state === 'showing') return `กำลังแสดงบน ${display.name} (${display.width}×${display.height})`;
  return `พบ ${display.name} · กำลังเปิด…`;
}

export function startSecondScreen({ screen, report, onStatus, renderCount }: {
  screen: SecondScreen; report: SecondScreenReport; onStatus: (status: SecondScreenStatus) => void;
  /** จำนวนครั้งที่หน้าจอลูกค้าวาดเสร็จ — เพิ่มขึ้นหลังเปิด = หน้าขึ้นจริง */
  renderCount: () => number;
}) {
  let stopped = false;
  let opening = false;
  let attempt = 0;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let reopened = false;
  let notReady = 0;
  let failedKey: string | null = null;
  let showing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reported = new Set<string>();
  const keyOf = (list: ScreenInfo[]) => list.map(d => d.id).join(',');
  const later = (ms: number, run: () => void) => { clearTimeout(timer); timer = setTimeout(() => { timer = undefined; if (!stopped) run(); }, ms); };
  const reset = () => { failedKey = null; reopened = false; notReady = 0; };

  const fail = (list: ScreenInfo[], reason: string) => {
    failedKey = keyOf(list);
    onStatus({ state: 'failed', reason });
    // สาเหตุเดิมส่ง log ครั้งเดียว (ลองใหม่ทุกครั้งที่กลับมาหน้าแอป ต้องไม่ยิงซ้ำ)
    if (reported.has(reason)) return;
    reported.add(reason);
    report('failed', { display: list[0]?.name, error: reason });
  };

  const open = () => {
    if (stopped || opening) return;
    const list = screen.displays();
    if (!list.length) { onStatus({ state: 'none' }); return; }
    if (failedKey === keyOf(list)) return;
    if (screen.isShowing()) return;
    clearTimeout(timer);
    opening = true;
    const before = renderCount();
    const mine = ++attempt;
    showTimer = setTimeout(() => { if (stopped || mine !== attempt || !opening) return; opening = false; fail(list, SHOW_TIMEOUT_REASON); }, SHOW_TIMEOUT_MS);
    onStatus({ state: 'opening' });
    void screen.show().then(shown => {
      if (mine !== attempt) return; // มีการเปิดรอบใหม่กว่าแล้ว
      const late = !opening;
      opening = false; clearTimeout(showTimer);
      if (stopped || (late && !shown)) return;
      if (late) reset(); // ตอบช้ากว่ากำหนดแต่เปิดได้จริง
      if (!shown) {
        if (++notReady > NOT_READY_RETRIES) fail(list, NOT_READY_REASON);
        else later(NOT_READY_RETRY_MS, open);
        return;
      }
      notReady = 0;
      waitForPage(list, before);
    }, (error: unknown) => {
      if (mine !== attempt) return;
      opening = false; clearTimeout(showTimer);
      if (!stopped) fail(list, error instanceof Error && error.message ? error.message.slice(0, 300) : 'show failed');
    });
  };

  const waitForPage = (list: ScreenInfo[], before: number, waited = 0) => {
    if (renderCount() > before) {
      showing = true; reopened = false;
      onStatus({ state: 'showing' });
      report('opened', { display: list[0].name, width: list[0].width, height: list[0].height });
      return;
    }
    if (waited < RENDER_TIMEOUT_MS) { later(250, () => waitForPage(list, before, waited + 250)); return; }
    if (reopened) fail(list, BLANK_REASON);
    reopened = true;
    // ปิดแล้วระบบแจ้ง showing:false → เปิดใหม่เอง (ครั้งที่สองล้มแล้ว failedKey กันวน)
    void screen.hide().then(() => { if (!stopped) open(); }, () => undefined);
  };

  const sub = screen.onChange(event => {
    if (stopped) return;
    if (!event.displays.length) {
      clearTimeout(timer);
      reset();
      if (showing) { showing = false; report('removed'); }
      onStatus({ state: 'none' });
      return;
    }
    if (failedKey !== null && failedKey !== keyOf(event.displays)) reset();
    if (!event.showing) open();
  });
  open();

  return {
    /** ลองใหม่หลังล้ม — ปุ่มในหน้าตั้งค่า และตอนกลับมาหน้าแอป */
    retry() { if (failedKey !== null) { reset(); open(); } },
    stop() {
      stopped = true;
      clearTimeout(timer); clearTimeout(showTimer);
      sub.remove();
      void screen.hide().catch(() => undefined);
    },
  };
}
