// ฝั่งจอของการจับคู่ผ่านเครือข่าย — แยกจาก React เพื่อเทสได้
import type { CustomerDisplaySettings } from "@/modules/settings/customer-display";

export const DISPLAY_TOKEN_KEY = "storeos.customerDisplay.token";
export const DISPLAY_POLL_MS = 3_000;
/** บิลที่ยังไม่จบแต่เงียบนานกว่านี้ = เครื่องขายหลุด/ปิดแอป → จอกลับหน้าว่าง (เครื่องขายส่งซ้ำทุก 20 วิ) */
export const DISPLAY_STALE_MS = 75_000;

export interface DisplayLinkInfo {
  topic: string;
  supabaseUrl: string;
  publishableKey: string;
  settings?: CustomerDisplaySettings | null;
}

export type LinkResult = { kind: "ok"; link: DisplayLinkInfo } | { kind: "unpaired" } | { kind: "locked" } | { kind: "offline" };

export async function fetchDisplayLink(token: string, fetcher: typeof fetch = fetch): Promise<LinkResult> {
  try {
    const res = await fetcher("/api/customer-display/link", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (res.status === 401) return { kind: "unpaired" };
    if (res.status === 403) return { kind: "locked" };
    if (!res.ok) return { kind: "offline" };
    const body = (await res.json()) as Partial<DisplayLinkInfo>;
    if (typeof body.topic !== "string" || typeof body.supabaseUrl !== "string" || typeof body.publishableKey !== "string") return { kind: "offline" };
    return { kind: "ok", link: { topic: body.topic, supabaseUrl: body.supabaseUrl, publishableKey: body.publishableKey, settings: body.settings } };
  } catch {
    return { kind: "offline" };
  }
}

/** บิลที่ค้างโดยไม่มีอัปเดต → ถือว่าว่าง */
export function isStaleSnapshot(snapshot: { status?: unknown } | null, receivedAt: number, now: number): boolean {
  if (!snapshot || snapshot.status === "idle") return false;
  return now - receivedAt > DISPLAY_STALE_MS;
}

export function idleSnapshot() {
  return {
    channel: "storeos:grocery-pos:customer-display" as const,
    status: "idle" as const,
    items: [],
    subtotal: 0,
    discount: 0,
    total: 0,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * แหล่งบิลของจอ (E3W):
 * - "network" = รับจากเครื่องขายที่จับคู่ไว้เท่านั้น (ค่าเริ่มต้น — เบราว์เซอร์ทั่วไป)
 * - "latest"  = รับทั้งเครื่องนี้ (BroadcastChannel จากหน้า POS ในโปรแกรม/เบราว์เซอร์เดียวกัน) และเครื่องที่จับคู่ แสดงบิลที่อัปเดตล่าสุด
 */
export type DisplaySourceMode = "network" | "latest";
export type DisplayFeed = "local" | "network";

/** ข้อความที่จอรับได้: ต้องเป็นช่องบิลจอลูกค้าและมี status (กันข้อความอื่นที่ส่งมาทาง BroadcastChannel เดียวกัน) */
export function isDisplaySnapshotMessage(payload: unknown): payload is { status: string } {
  if (!payload || typeof payload !== "object") return false;
  const p = payload as { status?: unknown; channel?: unknown };
  return typeof p.status === "string" && p.channel === "storeos:grocery-pos:customer-display";
}

export function parseDisplaySourceMode(value: string | string[] | null | undefined): DisplaySourceMode {
  return value === "latest" ? "latest" : "network";
}

interface FeedState<T> {
  snapshot: T;
  at: number;
}

/**
 * เลือกบิลที่จะโชว์เมื่อรับหลายแหล่ง: บิลที่ยังไม่ว่าง (scanning/checkout/paid) ที่อัปเดตล่าสุด
 * ทุกแหล่งว่าง = โชว์ข้อความล่าสุด (ว่าง) · แหล่งที่เงียบเกิน DISPLAY_STALE_MS ถือว่าว่าง
 */
export function createLatestSnapshotPicker<T extends { status?: unknown }>() {
  const feeds = new Map<DisplayFeed, FeedState<T>>();
  return {
    push(feed: DisplayFeed, snapshot: T, at: number): T {
      feeds.set(feed, { snapshot, at });
      return this.pick(snapshot);
    },
    /** แหล่งที่เงียบนานเกิน → ถือว่าว่าง; คืนบิลที่ควรโชว์ถ้าเปลี่ยน (ไม่เปลี่ยน = null) */
    expire(now: number, idle: T): T | null {
      let changed = false;
      for (const [feed, state] of feeds) {
        if (isStaleSnapshot(state.snapshot, state.at, now)) {
          feeds.set(feed, { snapshot: idle, at: state.at });
          changed = true;
        }
      }
      return changed ? this.pick(idle) : null;
    },
    pick(fallback: T): T {
      let best: FeedState<T> | null = null;
      for (const state of feeds.values()) {
        if (state.snapshot.status === "idle") continue;
        // เวลาเท่ากัน = แหล่งที่ส่งมาทีหลัง (ลำดับใน Map) ชนะ — เกิดยากมากเพราะเวลาเป็นมิลลิวินาที
        if (!best || state.at >= best.at) best = state;
      }
      return best ? best.snapshot : fallback;
    },
  };
}
