// เส้นทางส่งของจาก OpenRouteService (โหมดขับในแอป iOS) — เรียกจาก server เท่านั้น (key ไม่ออกไปเครื่องลูกข่าย)
// ต่างจาก Google Routes: แสดงบนแผนที่ใดก็ได้ (แอปใช้ Apple Maps) แต่ต้องให้เครดิต openrouteservice / OpenStreetMap
// ปลายทางย้ายจาก api.openrouteservice.org (ปิด 2026-11-24, ตอบ 410) ไป api.heigit.org/openrouteservice · ORS 10.x ไม่รับ geometry_format (geometry เป็น encoded polyline อยู่แล้ว)
// ORS ไม่รองรับภาษาไทย (ทดสอบใน HubOS docs/ors-limits.md) → ขอภาษาอังกฤษแล้วสร้างคำสั่งไทยเองจาก steps[].type
// ไม่มีโปรไฟล์มอเตอร์ไซค์ → ใช้ driving-car · โควตาฟรี Directions 200 ครั้ง/วัน ต่อ key

import { decodePolyline, type LatLng } from "./geo";
import type { DeliveryRoute, RouteStep } from "./route-google";

export function orsKey(): string | null {
  return process.env.ORS_API_KEY?.trim() || null;
}

const MANEUVER: Record<number, string> = {
  0: "turn-left",
  1: "turn-right",
  2: "turn-sharp-left",
  3: "turn-sharp-right",
  4: "turn-slight-left",
  5: "turn-slight-right",
  6: "straight",
  7: "roundabout",
  8: "roundabout-exit",
  9: "uturn",
  10: "arrive",
  11: "depart",
  12: "keep-left",
  13: "keep-right",
};

const VERB: Record<number, string> = {
  0: "เลี้ยวซ้าย",
  1: "เลี้ยวขวา",
  2: "เลี้ยวซ้ายหักศอก",
  3: "เลี้ยวขวาหักศอก",
  4: "เบี่ยงซ้าย",
  5: "เบี่ยงขวา",
  6: "ตรงไป",
  9: "กลับรถ",
  12: "ชิดซ้าย",
  13: "ชิดขวา",
};

/** ชื่อถนนจาก ORS: "-" = ไม่มีชื่อ */
function roadName(name: unknown): string | null {
  const text = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  return text && text !== "-" ? text : null;
}

/** คำสั่งภาษาไทยจากชนิดขั้นตอนของ ORS */
export function orsInstructionTh(type: number, name: unknown, exitNumber?: unknown): string {
  const road = roadName(name);
  if (type === 11) return road ? `ออกเดินทางไปตาม ${road}` : "ออกเดินทาง";
  if (type === 10) return "ถึงจุดส่ง";
  if (type === 7 || type === 8) {
    const exit = Number(exitNumber);
    const base = Number.isInteger(exit) && exit > 0 ? `เข้าวงเวียน ออกทางออกที่ ${exit}` : type === 8 ? "ออกจากวงเวียน" : "เข้าวงเวียน";
    return road ? `${base} ไปทาง ${road}` : base;
  }
  const verb = VERB[type] ?? "ไปต่อ";
  if (!road) return verb;
  return type === 6 ? `ตรงไปตาม ${road}` : `${verb}เข้า ${road}`;
}

/** ระยะ/เวลาที่ ORS คืนเป็นทศนิยม — ปัดให้เข้ากับรูปแบบเดิมของ Google */
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/** แปลงผลตอบกลับ ORS (format json, geometry encodedpolyline) → รูปแบบเดียวกับ Google ที่หน้าโหมดขับใช้อยู่ */
export function parseOrsRoute(json: unknown): DeliveryRoute | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ตอบกลับจาก ORS
  const r: any = (json as any)?.routes?.[0];
  if (!r || typeof r.geometry !== "string" || !r.geometry) return null;
  const line = decodePolyline(r.geometry);
  if (line.length < 2) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ตอบกลับจาก ORS
  const rawSteps: any[] = Array.isArray(r.segments) ? r.segments.flatMap((segment: any) => (Array.isArray(segment?.steps) ? segment.steps : [])) : [];
  const steps: RouteStep[] = rawSteps.map((st) => {
    const type = Number(st?.type);
    const endIndex = Math.min(line.length - 1, Math.max(0, Number(st?.way_points?.[1] ?? line.length - 1)));
    return {
      instruction: orsInstructionTh(type, st?.name, st?.exit_number),
      maneuver: MANEUVER[type] ?? null,
      distanceM: num(st?.distance),
      end: line[endIndex],
    };
  });
  return {
    distanceM: num(r.summary?.distance),
    durationS: num(r.summary?.duration),
    polyline: r.geometry,
    steps,
  };
}

export async function computeOrsRoute(
  origin: LatLng,
  destination: LatLng,
): Promise<{ route: DeliveryRoute | null; error: string | null }> {
  const key = orsKey();
  if (!key) return { route: null, error: "ยังไม่ได้ตั้งค่า ORS key บนเซิร์ฟเวอร์" };
  try {
    const res = await fetch("https://api.heigit.org/openrouteservice/v2/directions/driving-car/json", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", Authorization: key },
      body: JSON.stringify({
        coordinates: [
          [origin.lng, origin.lat],
          [destination.lng, destination.lat],
        ],
        instructions: true,
        language: "en",
        units: "m",
        geometry: true,
      }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ตอบกลับจาก ORS
    const json: any = await res.json().catch(() => null);
    if (res.status === 429) return { route: null, error: "โควตาเส้นทางวันนี้หมดแล้ว — ใช้ปุ่มเปิด Google Maps" };
    if (!res.ok) return { route: null, error: `ORS ${res.status}: ${json?.error?.message ?? json?.error ?? "error"}` };
    const route = parseOrsRoute(json);
    return route ? { route, error: null } : { route: null, error: "ไม่พบเส้นทาง" };
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { route: null, error: timeout ? "ระบบเส้นทางตอบช้า/เน็ตไม่เสถียร — กดคำนวณใหม่ หรือใช้แอป Google Maps" : "ขอเส้นทางไม่สำเร็จ — ใช้แอป Google Maps" };
  }
}
