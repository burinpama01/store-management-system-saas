/**
 * วิดีโอโฆษณาบนจอลูกค้า: ดาวน์โหลดครั้งเดียว เก็บไว้ในเครื่อง (Cache API) แล้วเล่นจากในเครื่องทุกรอบ
 *
 * เดิมปล่อยให้ <video src="https://…supabase…"> พึ่งแคชของเบราว์เซอร์ ซึ่งเราคุมไม่ได้ — จอเปิดทั้งวัน
 * วนคลิป 3–7 MB ซ้ำ ๆ จึงกินโควตาไฟล์ของ Supabase ได้วันละหลาย GB
 *
 * - ชื่อไฟล์เป็น UUID ไม่ถูกเขียนทับ → เก็บตาม URL ได้ตลอด ไม่ต้องถามเซิร์ฟเวอร์ซ้ำ
 * - สองช่องขอคลิปเดียวกันพร้อมกัน = โหลดครั้งเดียว
 * - ที่เก็บในเครื่องเต็ม/ใช้ไม่ได้ = เก็บในหน่วยความจำจนกว่าจะปิดหน้า
 * - โหลดไม่สำเร็จ = พัก 10 นาทีก่อนลองใหม่ (ไม่วนโหลดซ้ำ)
 */
export const DISPLAY_VIDEO_CACHE = "storeos-display-video-v1";
export const DISPLAY_VIDEO_RETRY_MS = 10 * 60_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000; // ไฟล์ใหญ่สุด 50 MB บนเน็ตร้านที่ช้า

/** ไฟล์ที่กินโควตาของเราเท่านั้น — ลิงก์ภายนอก (อาจไม่เปิด CORS) เล่นตรงแบบเดิม */
export function isStoredDisplayVideo(url: string): boolean {
  return url.includes("/storage/v1/object/public/");
}

export interface DisplayVideoCacheDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  openCache: () => Promise<Pick<Cache, "match" | "put" | "keys" | "delete"> | null>;
  createObjectUrl: (blob: Blob) => string;
  revokeObjectUrl: (url: string) => void;
  now: () => number;
}

export function createDisplayVideoCache(deps: DisplayVideoCacheDeps) {
  const ready = new Map<string, Promise<string>>();
  const failedAt = new Map<string, number>();

  async function read(url: string): Promise<string> {
    // เปิดที่เก็บไม่ได้ (เบราว์เซอร์ปิดไว้) ต้องไม่ทำให้วิดีโอไม่เล่น
    const store = await deps.openCache().catch(() => null);
    const saved = await store?.match(url).catch(() => undefined);
    if (saved) return deps.createObjectUrl(await saved.blob());

    const response = await deps.fetch(url, {
      mode: "cors",
      credentials: "omit",
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    if (blob.size === 0) throw new Error("ไฟล์วิดีโอว่าง");
    await store
      ?.put(url, new Response(blob, { headers: { "Content-Type": blob.type || "video/mp4" } }))
      .catch(() => undefined); // พื้นที่เต็ม — ใช้จากหน่วยความจำไปก่อน
    return deps.createObjectUrl(blob);
  }

  return {
    /** คืน blob URL ที่เล่นซ้ำได้โดยไม่ใช้เน็ต — โหลดไม่ได้ = reject */
    load(url: string): Promise<string> {
      const existing = ready.get(url);
      if (existing) return existing;
      const failed = failedAt.get(url);
      if (failed !== undefined && deps.now() - failed < DISPLAY_VIDEO_RETRY_MS) {
        return Promise.reject(new Error("เพิ่งโหลดไม่สำเร็จ รอลองใหม่"));
      }
      const loading = read(url);
      ready.set(url, loading);
      loading.then(
        () => failedAt.delete(url),
        () => {
          failedAt.set(url, deps.now());
          ready.delete(url);
        },
      );
      return loading;
    },
    /** เน็ตเพิ่งกลับมา / ร้านแก้โฆษณา — ยอมให้ลองโหลดใหม่ทันที */
    allowRetry() {
      failedAt.clear();
    },
    /** ลบคลิปที่ร้านเลิกใช้แล้วออกจากเครื่องนี้ (ไม่แตะไฟล์บนเซิร์ฟเวอร์) */
    async prune(keep: ReadonlySet<string>): Promise<void> {
      for (const [url, loading] of [...ready]) {
        if (keep.has(url)) continue;
        ready.delete(url);
        void loading.then(deps.revokeObjectUrl, () => undefined);
      }
      try {
        const store = await deps.openCache();
        if (!store) return;
        for (const request of await store.keys()) {
          if (!keep.has(request.url)) await store.delete(request);
        }
      } catch {
        // ล้างไม่ได้ก็แค่เปลืองพื้นที่เครื่อง — ไม่กระทบจอ
      }
    },
  };
}

export type DisplayVideoCache = ReturnType<typeof createDisplayVideoCache>;

let shared: DisplayVideoCache | null = null;

/** ตัวเดียวต่อหน้าเว็บ — ช่องบน/ล่าง/โหมดเต็มจอใช้คลิปชุดเดียวกัน */
export function displayVideoCache(): DisplayVideoCache {
  shared ??= createDisplayVideoCache({
    fetch: (url, init) => fetch(url, init),
    openCache: async () => (typeof caches === "undefined" ? null : caches.open(DISPLAY_VIDEO_CACHE)),
    createObjectUrl: (blob) => URL.createObjectURL(blob),
    revokeObjectUrl: (url) => URL.revokeObjectURL(url),
    now: () => Date.now(),
  });
  return shared;
}
