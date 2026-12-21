import type { CustomerDisplaySnapshot } from './snapshot';

/**
 * ตัวส่งบิลไปจอลูกค้าผ่านเครือข่าย (E3) — แอป POS (iPad/มือถือ/Android) และเว็บ POS ส่ง snapshot ตรงไปที่ Supabase Realtime
 * (REST broadcast) ไปยังช่องลับของจอที่จับคู่ไว้ · ไม่ผ่านเซิร์ฟเวอร์ StoreOS (ไม่กินโควตา Vercel ต่อการแตะ)
 *
 * - บิลเปลี่ยน → ส่งแทบทันที (รอ 40 ms รวบการเปลี่ยนในจังหวะเดียวกัน) · แตะรัว ๆ ส่งไม่ถี่กว่าทุก 250 ms แต่จอขยับตามตลอด
 * - ส่งไม่สำเร็จ → ลองใหม่ใน 1, 2, 5, 10, 20 วิ (ไม่ปล่อยให้จอค้างบิลเก่า)
 * - บิลที่ยังไม่จบ ส่งซ้ำทุก 20 วิ ให้จอที่เพิ่งเปิด/หลุดแล้วต่อใหม่ได้บิลล่าสุด (จอว่าง = ไม่ส่งซ้ำ)
 * - จอใหม่เพิ่มเข้ามา → ส่งบิลปัจจุบันให้ทันที
 */
export const NETWORK_DEBOUNCE_MS = 250;
export const NETWORK_COALESCE_MS = 40;
export const NETWORK_RESEND_MS = 20_000;
export const NETWORK_RETRY_MS = [1_000, 2_000, 5_000, 10_000, 20_000] as const;
/** เน็ตสะดุดแล้วคำขอค้าง: ตัดทิ้งเร็วแล้วส่งบิลล่าสุดแทน */
export const NETWORK_TIMEOUT_MS = 5_000;

/** โหลดรายการจอครั้งแรกของสาขาไม่สำเร็จ: ลองใหม่เร็ว ๆ ไม่ปล่อยจอว่างรอรอบ 5 นาที · ครบแล้วกลับไปใช้รอบปกติ */
export const LINKS_RETRY_MS = [3_000, 6_000, 12_000, 30_000, 60_000] as const;

export interface BroadcastTarget { supabaseUrl: string; publishableKey: string; topics: readonly string[] }

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number }>;

export interface BroadcasterDeps {
  fetch: Fetch;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  now: () => number;
  onError?: (status: number | null) => void;
}

/** เนื้อหาบิลโดยไม่นับเวลา — ใช้ตัดสินว่าต้องส่งใหม่ไหม */
export function snapshotKey(snapshot: CustomerDisplaySnapshot | null): string {
  if (!snapshot) return '';
  return JSON.stringify({ ...snapshot, updatedAt: '' });
}

export function broadcastBody(topics: readonly string[], snapshot: CustomerDisplaySnapshot) {
  return { messages: topics.map(topic => ({ topic, event: 'snapshot', payload: snapshot })) };
}

export class DisplayBroadcaster {
  private target: BroadcastTarget | null = null;
  private snapshot: CustomerDisplaySnapshot | null = null;
  private sentKey = '';
  private sentAt = 0;
  private startedAt = -Infinity;
  private failures = 0;
  private debounce: unknown = null;
  private dueAt = 0;
  private resend: unknown = null;
  private sending = false;
  /** ขยับเมื่อจอปลายทางเพิ่ม/เปลี่ยนสาขา — ผลของการส่งรอบก่อนหน้าใช้ตัดสินว่าจอใหม่ได้บิลแล้วไม่ได้ */
  private generation = 0;

  constructor(private readonly deps: BroadcasterDeps) {}

  /** ตั้งจอปลายทาง — มีจอใหม่ = ส่งบิลปัจจุบันให้ทันที */
  setTarget(next: BroadcastTarget | null) {
    const before = new Set(this.target?.topics ?? []);
    this.target = next && next.topics.length ? next : null;
    const added = (this.target?.topics ?? []).some(topic => !before.has(topic));
    if (added) { this.generation += 1; this.sentKey = ''; if (this.snapshot) this.schedule(0); }
    if (!this.target) this.clearResend();
  }

  push(snapshot: CustomerDisplaySnapshot | null) {
    this.snapshot = snapshot;
    if (!this.target || !snapshot) return;
    if (snapshotKey(snapshot) === this.sentKey) return;
    this.schedule(this.nextDelay());
  }

  stop() {
    this.reset();
  }

  /** เปลี่ยนสาขา/ออกจากหน้าขาย: ลืมทั้งจอและบิลเดิม — บิลของสาขาหนึ่งต้องไม่ไปขึ้นจอของอีกสาขา */
  reset() {
    this.generation += 1;
    this.target = null;
    this.snapshot = null;
    this.sentKey = '';
    this.failures = 0;
    if (this.debounce !== null) this.deps.clearTimeout(this.debounce);
    this.debounce = null;
    this.clearResend();
  }

  private nextDelay() {
    return Math.max(NETWORK_COALESCE_MS, this.startedAt + NETWORK_DEBOUNCE_MS - this.deps.now());
  }

  /** มีรอบที่จะถึงก่อนอยู่แล้ว = ใช้รอบนั้น (แตะรัว ๆ ต้องไม่เลื่อนการส่งออกไปเรื่อย ๆ) */
  private schedule(ms: number) {
    const due = this.deps.now() + ms;
    if (this.debounce !== null) {
      if (this.dueAt <= due) return;
      this.deps.clearTimeout(this.debounce);
    }
    this.dueAt = due;
    this.debounce = this.deps.setTimeout(() => { this.debounce = null; void this.flush(); }, ms);
  }

  private clearResend() {
    if (this.resend !== null) this.deps.clearTimeout(this.resend);
    this.resend = null;
  }

  /** retry = ส่งไม่สำเร็จ: ลองใหม่แม้เป็นจอว่าง (ไม่งั้นจอค้างบิลเก่าที่จ่ายแล้ว) */
  private armResend(retry = false) {
    this.clearResend();
    if (!this.target || !this.snapshot || (!retry && this.snapshot.status === 'idle')) return;
    const delay = retry ? NETWORK_RETRY_MS[Math.min(this.failures, NETWORK_RETRY_MS.length) - 1] : NETWORK_RESEND_MS;
    this.resend = this.deps.setTimeout(() => { this.resend = null; this.sentKey = ''; void this.flush(); }, delay);
  }

  private async flush() {
    const target = this.target;
    const snapshot = this.snapshot;
    if (!target || !snapshot) return;
    // ส่งทีละครั้ง — บิลเปลี่ยนระหว่างส่ง จะส่งต่อทันทีที่รอบนี้จบ (ดูท้ายฟังก์ชัน)
    if (this.sending) return;
    const key = snapshotKey(snapshot);
    if (key === this.sentKey && this.deps.now() - this.sentAt < NETWORK_RESEND_MS) { this.armResend(); return; }
    this.sending = true;
    const generation = this.generation;
    this.startedAt = this.deps.now();
    let failed = false;
    try {
      const res = await this.deps.fetch(`${target.supabaseUrl}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { apikey: target.publishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(broadcastBody(target.topics, snapshot)),
        signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
      });
      if (res.ok && generation === this.generation) { this.sentKey = key; this.sentAt = this.deps.now(); }
      else if (!res.ok) { failed = true; this.deps.onError?.(res.status); }
    } catch {
      // ออฟไลน์ — รอบส่งซ้ำจะลองใหม่ (จอผ่านเครือข่ายต้องมีเน็ตทั้งสองเครื่องอยู่แล้ว)
      failed = true;
      this.deps.onError?.(null);
    } finally {
      this.sending = false;
    }
    if (generation !== this.generation) {
      if (this.target && this.snapshot) this.schedule(0);
      return;
    }
    this.failures = failed ? this.failures + 1 : 0;
    this.armResend(failed);
    if (!failed && this.target && this.snapshot && snapshotKey(this.snapshot) !== key) this.schedule(this.nextDelay());
  }
}
