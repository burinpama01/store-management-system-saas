// เว็บ POS → จอลูกค้าผ่านเครือข่าย (E3) — ส่ง snapshot เดียวกับ BroadcastChannel ไปช่อง Realtime ของจอที่จับคู่กับเบราว์เซอร์นี้
// เริ่มเองตอน POS ส่งบิลครั้งแรก (ไม่ต้องแก้หน้าขายทุกหน้า) · รายการจอถามใหม่ทุก 5 นาที / ตอนกลับมาที่แท็บ
// ไม่มีจอที่จับคู่ = ไม่ยิงอะไรเลยนอกจากถามรายการ (1 ครั้ง/5 นาทีขณะเปิด POS)
import { DisplayBroadcaster, LINKS_RETRY_MS } from "@/shared/customer-display/network-sender";
import type { CustomerDisplaySnapshot } from "@/shared/customer-display/snapshot";

export const WEB_DISPLAY_DEVICE_KEY = "storeos.webPos.deviceId";
const LINKS_REFRESH_MS = 5 * 60_000;

/** รหัสสุ่มของเบราว์เซอร์นี้ (ขึ้นต้น web- ให้หลังร้านแยกได้ว่าเป็นเว็บ POS) */
export function webDisplayDeviceId(storage: Pick<Storage, "getItem" | "setItem"> | null = safeStorage()): string | null {
  if (!storage) return null;
  const saved = storage.getItem(WEB_DISPLAY_DEVICE_KEY);
  if (saved && /^web-[A-Za-z0-9_-]{8,60}$/.test(saved)) return saved;
  if (typeof crypto === "undefined" || typeof crypto.randomUUID !== "function") return null;
  const next = `web-${crypto.randomUUID()}`;
  try {
    storage.setItem(WEB_DISPLAY_DEVICE_KEY, next);
  } catch {
    return null;
  }
  return next;
}

function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

let sender: DisplayBroadcaster | null = null;
/** สาขาของบิลที่กำลังส่ง — จอปลายทางต้องเป็นของสาขานี้เท่านั้น */
let currentStoreId: string | null = null;
/** สาขานี้ได้รายการจอแล้ว (แม้ไม่มีจอ) */
let linksLoaded = false;
let linkRetries = 0;
let retryTimer: number | null = null;
let started = false;
let disabled = false;
let lastSnapshot: CustomerDisplaySnapshot | null = null;

function retryLinks() {
  if (linksLoaded || retryTimer !== null || linkRetries >= LINKS_RETRY_MS.length) return;
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    void refreshLinks();
  }, LINKS_RETRY_MS[linkRetries++]);
}

async function refreshLinks() {
  const storeId = currentStoreId;
  if (disabled || !sender || !storeId) return;
  const deviceId = webDisplayDeviceId();
  if (!deviceId) return;
  try {
    const res = await fetch(`/api/pos/customer-display/links?deviceId=${encodeURIComponent(deviceId)}&storeId=${encodeURIComponent(storeId)}`, { cache: "no-store" });
    // สลับสาขาระหว่างรอคำตอบ = คำตอบนี้เป็นของสาขาเดิม ทิ้ง
    if (currentStoreId !== storeId) return;
    // ไม่มีสิทธิ์/แพ็กเกจไม่มีฟีเจอร์ = เลิกถามจนกว่าจะโหลดหน้าใหม่
    if (res.status === 401 || res.status === 403) {
      disabled = true;
      sender.setTarget(null);
      return;
    }
    if (!res.ok) return retryLinks();
    const body = (await res.json()) as { storeId?: string; topics?: string[]; supabaseUrl?: string; publishableKey?: string };
    if (currentStoreId !== storeId || body.storeId !== storeId) return;
    if (!body.supabaseUrl || !body.publishableKey || !Array.isArray(body.topics)) return;
    linksLoaded = true;
    sender.setTarget({ supabaseUrl: body.supabaseUrl, publishableKey: body.publishableKey, topics: body.topics });
    sender.push(lastSnapshot);
  } catch {
    // ออฟไลน์ — ลองใหม่
    if (currentStoreId === storeId) retryLinks();
  }
}

function start() {
  if (started || typeof window === "undefined" || typeof fetch === "undefined") return;
  started = true;
  sender = new DisplayBroadcaster({
    fetch: (url, init) => fetch(url, init),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number),
    now: () => Date.now(),
  });
  window.setInterval(() => void refreshLinks(), LINKS_REFRESH_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void refreshLinks();
  });
}

function changeStore(storeId: string | null) {
  if (currentStoreId === storeId) return;
  currentStoreId = storeId;
  lastSnapshot = null;
  disabled = false;
  linksLoaded = false;
  linkRetries = 0;
  if (retryTimer !== null) window.clearTimeout(retryTimer);
  retryTimer = null;
  sender?.reset();
  void refreshLinks();
}

/** ออกจากหน้าขายของสาขานี้ — หยุดส่งซ้ำบิลเดิม (จอกลับไปหน้าว่างเองใน ~75 วิ) */
export function leaveNetworkDisplay(storeId: string) {
  if (currentStoreId === storeId) changeStore(null);
}

/** เรียกจาก publishCustomerDisplaySnapshot ทุกครั้งที่บิลเปลี่ยน · storeId = สาขาที่หน้าขายกำลังแสดง */
export function pushNetworkDisplaySnapshot(snapshot: CustomerDisplaySnapshot, storeId: string) {
  if (!storeId) return;
  start();
  changeStore(storeId);
  lastSnapshot = snapshot;
  sender?.push(snapshot);
  // จอที่เป็นแอป POS วาด QR จาก payload เองไม่ได้ (อ่านแค่รูป imageUri) → แนบรูป QR ที่สร้างจาก payload ตามไปอีกรอบ
  const payload = snapshot.payment?.promptPayPayload?.trim();
  if (snapshot.payment && payload && !snapshot.payment.imageUri) {
    void promptPayQrImage(payload).then((imageUri) => {
      // บิลเปลี่ยนไปแล้วระหว่างสร้างรูป = ทิ้ง ไม่ส่งของเก่าทับ
      if (!imageUri || lastSnapshot !== snapshot || !snapshot.payment) return;
      const withImage: CustomerDisplaySnapshot = { ...snapshot, payment: { ...snapshot.payment, imageUri } };
      lastSnapshot = withImage;
      sender?.push(withImage);
    });
  }
}

let qrCache: { payload: string; imageUri: string } | null = null;

/** PNG data URI ของ QR พร้อมเพย์ (เล็ก ~2–5KB ผ่านเกณฑ์ isCustomerDisplayQrImage) · สร้างไม่ได้ = null */
export async function promptPayQrImage(payload: string): Promise<string | null> {
  if (qrCache?.payload === payload) return qrCache.imageUri;
  try {
    const QRCode = await import("qrcode");
    const imageUri = await QRCode.toDataURL(payload, { width: 360, margin: 2, errorCorrectionLevel: "M" });
    if (!/^data:image\/png;base64,/.test(imageUri)) return null;
    qrCache = { payload, imageUri };
    return imageUri;
  } catch {
    return null;
  }
}

/** หลังร้านจับคู่จอกับเบราว์เซอร์นี้แล้ว — ให้ POS ที่เปิดอยู่ในแท็บอื่นของเบราว์เซอร์เดียวกันรู้ตอนกลับมาดูแท็บ */
export function refreshNetworkDisplayLinks() {
  void refreshLinks();
}
