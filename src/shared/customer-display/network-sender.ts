import type { CustomerDisplaySnapshot } from './snapshot';

/**
 * ตัวส่งบิลไปจอลูกค้าผ่านเครือข่าย (E3) — แอป POS (iPad/มือถือ/Android) และเว็บ POS ส่ง snapshot ตรงไปที่ Supabase Realtime
 * (REST broadcast) ไปยังช่องลับของจอที่จับคู่ไว้ · ไม่ผ่านเซิร์ฟเวอร์ StoreOS (ไม่กินโควตา Vercel ต่อการแตะ)
 *
 * - บิลเปลี่ยน → รอ 250 ms รวบการแตะติด ๆ กันเป็นครั้งเดียว แล้วส่ง (ส่งเฉพาะเมื่อเนื้อหาเปลี่ยนจริง)
 * - บิลที่ยังไม่จบ ส่งซ้ำทุก 20 วิ ให้จอที่เพิ่งเปิด/หลุดแล้วต่อใหม่ได้บิลล่าสุด (จอว่าง = ไม่ส่งซ้ำ)
 * - จอใหม่เพิ่มเข้ามา → ส่งบิลปัจจุบันให้ทันที
 */
export const NETWORK_DEBOUNCE_MS = 250;
export const NETWORK_RESEND_MS = 20_000;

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
  private debounce: unknown = null;
  private resend: unknown = null;
  private sending = false;

  constructor(private readonly deps: BroadcasterDeps) {}

  /** ตั้งจอปลายทาง — มีจอใหม่ = ส่งบิลปัจจุบันให้ทันที */
  setTarget(next: BroadcastTarget | null) {
    const before = new Set(this.target?.topics ?? []);
    this.target = next && next.topics.length ? next : null;
    const added = (this.target?.topics ?? []).some(topic => !before.has(topic));
    if (added && this.snapshot) { this.sentKey = ''; this.schedule(0); }
    if (!this.target) this.clearResend();
  }

  push(snapshot: CustomerDisplaySnapshot | null) {
    this.snapshot = snapshot;
    if (!this.target || !snapshot) return;
    if (snapshotKey(snapshot) === this.sentKey) return;
    this.schedule(NETWORK_DEBOUNCE_MS);
  }

  stop() {
    this.target = null;
    if (this.debounce !== null) this.deps.clearTimeout(this.debounce);
    this.debounce = null;
    this.clearResend();
  }

  private schedule(ms: number) {
    if (this.debounce !== null) this.deps.clearTimeout(this.debounce);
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
    this.resend = this.deps.setTimeout(() => { this.resend = null; this.sentKey = ''; void this.flush(); }, NETWORK_RESEND_MS);
  }

  private async flush() {
    const target = this.target;
    const snapshot = this.snapshot;
    if (!target || !snapshot) return;
    // ส่งทีละครั้ง — บิลเปลี่ยนระหว่างส่ง จะส่งรอบถัดไปหลังรอบนี้จบ
    if (this.sending) { this.schedule(NETWORK_DEBOUNCE_MS); return; }
    const key = snapshotKey(snapshot);
    if (key === this.sentKey && this.deps.now() - this.sentAt < NETWORK_RESEND_MS) { this.armResend(); return; }
    this.sending = true;
    let failed = false;
    try {
      const res = await this.deps.fetch(`${target.supabaseUrl}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { apikey: target.publishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(broadcastBody(target.topics, snapshot)),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) { this.sentKey = key; this.sentAt = this.deps.now(); }
      else { failed = true; this.deps.onError?.(res.status); }
    } catch {
      // ออฟไลน์ — รอบส่งซ้ำจะลองใหม่ (จอผ่านเครือข่ายต้องมีเน็ตทั้งสองเครื่องอยู่แล้ว)
      failed = true;
      this.deps.onError?.(null);
    } finally {
      this.sending = false;
    }
    this.armResend(failed);
  }
}
