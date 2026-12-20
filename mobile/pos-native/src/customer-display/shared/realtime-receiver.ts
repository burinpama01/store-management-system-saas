/**
 * ตัวรับบิลจอลูกค้าผ่านเครือข่าย (E3) แบบเบา — คุยโปรโตคอล Phoenix ของ Supabase Realtime ตรง ๆ ด้วย WebSocket
 * ใช้ในแอป POS โหมด "ใช้เครื่องนี้เป็นจอลูกค้า" (React Native ไม่มี supabase-js) · ไม่มี import (แอปคอมไพล์ไฟล์นี้ด้วย)
 *
 * - เข้าช่อง (phx_join) แบบ public broadcast · heartbeat ทุก 25 วิ (server ตัดถ้าเงียบ ~60 วิ)
 * - หลุด/ปิด → ต่อใหม่เองแบบหน่วงเพิ่มขึ้น 1 → 2 → 5 → 10 → 30 วิ
 * - แจ้งสถานะ connected/disconnected ให้หน้าจอบอกลูกค้า/พนักงานได้
 */
export const RECEIVER_HEARTBEAT_MS = 25_000;
export const RECEIVER_BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 30_000] as const;

export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((event: unknown) => void) | null;
  onclose: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export interface ReceiverDeps {
  createSocket: (url: string) => SocketLike;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
}

export interface ReceiverOptions {
  supabaseUrl: string;
  publishableKey: string;
  topic: string;
  onSnapshot: (payload: unknown) => void;
  onStatus?: (status: 'connected' | 'disconnected') => void;
}

export function realtimeSocketUrl(supabaseUrl: string, publishableKey: string): string {
  return `${supabaseUrl.replace(/^http/i, 'ws').replace(/\/+$/, '')}/realtime/v1/websocket?apikey=${encodeURIComponent(publishableKey)}&vsn=1.0.0`;
}

export function joinMessage(topic: string, ref: string) {
  return {
    topic: `realtime:${topic}`,
    event: 'phx_join',
    payload: { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, postgres_changes: [], private: false } },
    ref,
    join_ref: ref,
  };
}

/** ข้อความ broadcast ของช่องนี้ event "snapshot" → payload บิล (อื่น ๆ = null) */
export function snapshotFromMessage(raw: unknown, topic: string): unknown {
  let message: unknown = raw;
  if (typeof raw === 'string') {
    try { message = JSON.parse(raw); } catch { return null; }
  }
  if (!message || typeof message !== 'object') return null;
  const m = message as { topic?: unknown; event?: unknown; payload?: { event?: unknown; payload?: unknown } };
  if (m.topic !== `realtime:${topic}` || m.event !== 'broadcast' || !m.payload || m.payload.event !== 'snapshot') return null;
  return m.payload.payload ?? null;
}

export class RealtimeDisplayReceiver {
  private socket: SocketLike | null = null;
  private heartbeat: unknown = null;
  private retry: unknown = null;
  private attempt = 0;
  private ref = 0;
  private stopped = false;
  private connected = false;

  constructor(private readonly options: ReceiverOptions, private readonly deps: ReceiverDeps) {}

  start() {
    this.stopped = false;
    this.open();
  }

  stop() {
    this.stopped = true;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      socket.onopen = null;
      try { socket.close(); } catch { /* ปิดไปแล้ว */ }
    }
    this.setConnected(false);
  }

  private nextRef() { this.ref += 1; return String(this.ref); }

  private setConnected(next: boolean) {
    if (this.connected === next) return;
    this.connected = next;
    this.options.onStatus?.(next ? 'connected' : 'disconnected');
  }

  private clearTimers() {
    if (this.heartbeat !== null) this.deps.clearInterval(this.heartbeat);
    if (this.retry !== null) this.deps.clearTimeout(this.retry);
    this.heartbeat = null;
    this.retry = null;
  }

  private open() {
    if (this.stopped) return;
    let socket: SocketLike;
    try {
      socket = this.deps.createSocket(realtimeSocketUrl(this.options.supabaseUrl, this.options.publishableKey));
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      const ref = this.nextRef();
      socket.send(JSON.stringify(joinMessage(this.options.topic, ref)));
      this.heartbeat = this.deps.setInterval(() => {
        if (socket.readyState === 1) socket.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: this.nextRef() }));
      }, RECEIVER_HEARTBEAT_MS);
    };
    socket.onmessage = (event) => {
      const raw = event.data;
      if (typeof raw === 'string' && raw.includes('"phx_reply"')) {
        try {
          const reply = JSON.parse(raw) as { topic?: string; payload?: { status?: string } };
          if (reply.topic === `realtime:${this.options.topic}`) {
            if (reply.payload?.status === 'ok') { this.attempt = 0; this.setConnected(true); }
            else socket.close();
          }
        } catch { /* ข้อความแปลก — ข้าม */ }
        return;
      }
      const snapshot = snapshotFromMessage(raw, this.options.topic);
      if (snapshot) this.options.onSnapshot(snapshot);
    };
    socket.onerror = () => { /* onclose ตามมาเสมอ */ };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.heartbeat !== null) this.deps.clearInterval(this.heartbeat);
      this.heartbeat = null;
      this.setConnected(false);
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (this.stopped) return;
    const delay = RECEIVER_BACKOFF_MS[Math.min(this.attempt, RECEIVER_BACKOFF_MS.length - 1)];
    this.attempt += 1;
    this.retry = this.deps.setTimeout(() => { this.retry = null; this.open(); }, delay);
  }
}
