import { afterEach, describe, expect, it, vi } from "vitest";
import { computeOrsRoute, orsInstructionTh, parseOrsRoute } from "@/modules/online-orders/route-ors";

// "_p~iF~ps|U_ulLnnqC_mqNvxq`@" = 3 จุดตัวอย่างของ Google (precision 5 เหมือน ORS encodedpolyline)
const geometry = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";
const orsBody = {
  routes: [
    {
      summary: { distance: 1534.6, duration: 312.4 },
      geometry,
      segments: [
        {
          steps: [
            { distance: 400.2, type: 11, name: "Sukhumvit Road", way_points: [0, 1] },
            { distance: 1100, type: 0, name: "-", way_points: [1, 2] },
            { distance: 0, type: 10, name: "-", way_points: [2, 2] },
          ],
        },
      ],
    },
  ],
};

describe("เส้นทาง ORS สำหรับโหมดขับในแอป", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("สร้างคำสั่งภาษาไทยจากชนิดขั้นตอน", () => {
    expect(orsInstructionTh(0, "ถนนพระราม 4")).toBe("เลี้ยวซ้ายเข้า ถนนพระราม 4");
    expect(orsInstructionTh(1, "-")).toBe("เลี้ยวขวา");
    expect(orsInstructionTh(6, "Rama IV")).toBe("ตรงไปตาม Rama IV");
    expect(orsInstructionTh(7, "", 2)).toBe("เข้าวงเวียน ออกทางออกที่ 2");
    expect(orsInstructionTh(10, "x")).toBe("ถึงจุดส่ง");
    expect(orsInstructionTh(11, "-")).toBe("ออกเดินทาง");
    expect(orsInstructionTh(99, null)).toBe("ไปต่อ");
  });

  it("แปลงผลตอบกลับเป็นรูปแบบเดียวกับเส้นทาง Google (ปลายขั้นจาก way_points)", () => {
    const route = parseOrsRoute(orsBody)!;
    expect(route).toMatchObject({ distanceM: 1534.6, durationS: 312.4, polyline: geometry });
    expect(route.steps.map((s) => s.instruction)).toEqual(["ออกเดินทางไปตาม Sukhumvit Road", "เลี้ยวซ้าย", "ถึงจุดส่ง"]);
    expect(route.steps[0].end).toEqual({ lat: 40.7, lng: -120.95 });
    expect(route.steps[1]).toMatchObject({ maneuver: "turn-left", distanceM: 1100, end: { lat: 43.252, lng: -126.453 } });
    expect(parseOrsRoute({ routes: [] })).toBeNull();
    expect(parseOrsRoute(null)).toBeNull();
  });

  it("ไม่มี key = ไม่ยิง ORS", async () => {
    vi.stubEnv("ORS_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await computeOrsRoute({ lat: 1, lng: 2 }, { lat: 3, lng: 4 })).toEqual({ route: null, error: "ยังไม่ได้ตั้งค่า ORS key บนเซิร์ฟเวอร์" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ส่งพิกัดแบบ [lng, lat] และ key ใน header · โควตาหมดได้ข้อความไทย", async () => {
    vi.stubEnv("ORS_API_KEY", "test-ors-key");
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(orsBody), { status: 200 })).mockResolvedValueOnce(new Response("{}", { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const ok = await computeOrsRoute({ lat: 13.7, lng: 100.5 }, { lat: 13.8, lng: 100.6 });
    expect(ok.route?.steps).toHaveLength(3);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.heigit.org/openrouteservice/v2/directions/driving-car/json");
    expect(init.headers.Authorization).toBe("test-ors-key");
    expect(JSON.parse(init.body)).toMatchObject({ coordinates: [[100.5, 13.7], [100.6, 13.8]], language: "en" });
    expect(JSON.parse(init.body)).not.toHaveProperty("geometry_format");
    expect((await computeOrsRoute({ lat: 1, lng: 2 }, { lat: 3, lng: 4 })).error).toContain("โควตา");
  });
});
