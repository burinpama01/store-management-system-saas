import { describe, expect, it, vi } from "vitest";
import { createDisplayVideoCache, DISPLAY_VIDEO_RETRY_MS, isStoredDisplayVideo } from "@/modules/settings/customer-display-video-cache";

const A = "https://x.supabase.co/storage/v1/object/public/product-images/a.mp4";
const B = "https://x.supabase.co/storage/v1/object/public/product-images/b.mp4";

function setup(disk = new Map<string, Response>()) {
  let now = 0;
  const deps = {
    fetch: vi.fn(async () => new Response(new Blob(["video"]), { status: 200 })),
    openCache: vi.fn(async () => ({
      match: async (url: RequestInfo | URL) => disk.get(String(url))?.clone(),
      put: vi.fn(async (url: RequestInfo | URL, res: Response) => void disk.set(String(url), res)),
      keys: async () => [...disk.keys()].map((url) => ({ url }) as Request),
      delete: async (req: RequestInfo | URL) => disk.delete((req as Request).url),
    })),
    createObjectUrl: vi.fn((): string => `blob:${Math.random()}`),
    revokeObjectUrl: vi.fn(),
    now: () => now,
  };
  return { deps, disk, cache: createDisplayVideoCache(deps as never), tick: (ms: number) => (now += ms) };
}

describe("วิดีโอจอลูกค้าโหลดครั้งเดียว", () => {
  it("เล่นวน 200 รอบ สองช่องพร้อมกัน = โหลด 1 ครั้ง", async () => {
    const { cache, deps } = setup();
    await Promise.all([cache.load(A), cache.load(A)]);
    for (let i = 0; i < 200; i++) await cache.load(A);
    expect(deps.fetch).toHaveBeenCalledTimes(1);
  });

  it("ปิดเปิดจอใหม่ = ใช้ไฟล์ในเครื่อง ไม่โหลดอีก", async () => {
    const first = setup();
    await first.cache.load(A);
    const second = setup(first.disk);
    await second.cache.load(A);
    expect(second.deps.fetch).not.toHaveBeenCalled();
  });

  it("พื้นที่เครื่องเต็มหรือเบราว์เซอร์ไม่มีที่เก็บ = ยังเล่นได้และไม่โหลดซ้ำในหน้านั้น", async () => {
    for (const openCache of [
      async () => ({ match: async () => undefined, put: async () => { throw new Error("QuotaExceeded"); }, keys: async () => [], delete: async () => false }),
      async () => null,
      async () => { throw new Error("SecurityError"); },
    ]) {
      const { deps } = setup();
      const cache = createDisplayVideoCache({ ...deps, openCache } as never);
      await cache.load(A);
      await cache.load(A);
      expect(deps.fetch).toHaveBeenCalledTimes(1);
      await cache.prune(new Set([A]));
    }
  });

  it("เซิร์ฟเวอร์ปฏิเสธ (เช่น 402 โควตาเต็ม) = ไม่เก็บ และพัก 10 นาทีก่อนลองใหม่", async () => {
    const { cache, deps, disk, tick } = setup();
    deps.fetch.mockResolvedValue(new Response("quota", { status: 402 }));
    for (let i = 0; i < 5; i++) await expect(cache.load(A)).rejects.toThrow();
    expect(deps.fetch).toHaveBeenCalledTimes(1);
    expect(disk.size).toBe(0);
    tick(DISPLAY_VIDEO_RETRY_MS + 1);
    deps.fetch.mockResolvedValue(new Response(new Blob(["v"]), { status: 200 }));
    await expect(cache.load(A)).resolves.toMatch(/^blob:/);
  });

  it("เน็ตกลับมา = ลองใหม่ได้ทันที", async () => {
    const { cache, deps } = setup();
    deps.fetch.mockRejectedValueOnce(new TypeError("offline"));
    await expect(cache.load(A)).rejects.toThrow();
    cache.allowRetry();
    await cache.load(A);
    expect(deps.fetch).toHaveBeenCalledTimes(2);
  });

  it("ร้านเลิกใช้คลิป = ลบออกจากเครื่อง คลิปที่ยังใช้อยู่เก็บไว้", async () => {
    const { cache, deps, disk } = setup();
    await Promise.all([cache.load(A), cache.load(B)]);
    await cache.prune(new Set([B]));
    expect([...disk.keys()]).toEqual([B]);
    expect(deps.revokeObjectUrl).toHaveBeenCalledTimes(1);
  });

  it("ลิงก์ภายนอกไม่ผ่านที่เก็บนี้", () => {
    expect(isStoredDisplayVideo(A)).toBe(true);
    expect(isStoredDisplayVideo("https://cdn.example.com/ad.mp4")).toBe(false);
  });
});
