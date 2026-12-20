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
