/**
 * โหมดขับในแอป (HubOS v1.4 §6c / หน้า /rider บนเว็บ) — ฟังก์ชันล้วน ทดสอบได้
 * เรขาคณิตคัดลอกจาก src/modules/online-orders/geo.ts ของเว็บ (แอปไม่ import โค้ดรันไทม์นอกโปรเจค)
 */
export type LatLng = { lat: number; lng: number };
export type Fix = LatLng & { accuracy: number | null; speed: number | null; heading: number | null; at: number };
export type DriveStep = { instruction: string; maneuver: string | null; distanceM: number; end: LatLng };
export type DriveRoute = { distanceM: number; durationS: number; polyline: string; steps: DriveStep[] };

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** encoded polyline precision 5 (Google/ORS ใช้รูปแบบเดียวกัน) */
export function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0; let lat = 0; let lng = 0;
  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0; let shift = 0; let byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index < encoded.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta; else lng += delta;
    }
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

export function distanceToPolylineM(p: LatLng, line: LatLng[]): number {
  if (line.length === 0) return Infinity;
  if (line.length === 1) return haversineM(p, line[0]);
  const kx = Math.cos(rad(p.lat)) * (Math.PI / 180) * R;
  const ky = (Math.PI / 180) * R;
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const ax = (line[i].lng - p.lng) * kx; const ay = (line[i].lat - p.lat) * ky;
    const bx = (line[i + 1].lng - p.lng) * kx; const by = (line[i + 1].lat - p.lat) * ky;
    const dx = bx - ax; const dy = by - ay; const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

export function formatDistanceTh(meters: number): string {
  if (!Number.isFinite(meters)) return '-';
  if (meters < 1000) return `${Math.max(0, Math.round(meters / 10) * 10)} ม.`;
  return `${(meters / 1000).toFixed(1)} กม.`;
}

// ---------- กติกาโหมดขับ (ค่าเดียวกับเว็บ) ----------
export const arrivalRadiusM = (accuracyM: number | null) => (accuracyM !== null && accuracyM > 50 ? 50 : 30);
export const ARRIVAL_DWELL_MS = 5_000;
export const OFF_ROUTE_M = 50;
export const OFF_ROUTE_MS = 15_000;
export const HEADING_MIN_SPEED = 2;
export const STEP_ADVANCE_M = 25;
export const POOR_GPS_M = 50;

export type DriveTrack = { step: number; offSince: number | null; offRoute: boolean; nearSince: number | null; arrived: boolean; dismissed: boolean };
export const initialTrack = (): DriveTrack => ({ step: 0, offSince: null, offRoute: false, nearSince: null, arrived: false, dismissed: false });

/** ทุกตำแหน่งใหม่: เลื่อนขั้นเมื่อใกล้ปลายขั้น · หลุดเส้น >50 ม. นาน >15 วิ · ถึงแล้วในรัศมี 30 ม. ≥5 วิ (GPS แย่ไม่นับ) */
export function trackDrive(t: DriveTrack, fix: Fix, route: DriveRoute | null, line: LatLng[], dest: LatLng | null): DriveTrack {
  const me = { lat: fix.lat, lng: fix.lng };
  const poorGps = fix.accuracy !== null && fix.accuracy > POOR_GPS_M;
  let next = { ...t };
  if (route && next.step < route.steps.length - 1 && haversineM(me, route.steps[next.step].end) < STEP_ADVANCE_M) next.step += 1;
  if (line.length > 1 && !poorGps) {
    if (distanceToPolylineM(me, line) > OFF_ROUTE_M) {
      const since = next.offSince ?? fix.at;
      next = { ...next, offSince: since, offRoute: next.offRoute || fix.at - since > OFF_ROUTE_MS };
    } else next = { ...next, offSince: null, offRoute: false };
  }
  if (dest && !next.dismissed && !next.arrived && !poorGps) {
    if (haversineM(me, dest) <= arrivalRadiusM(fix.accuracy)) {
      const since = next.nearSince ?? fix.at;
      next = { ...next, nearSince: since, arrived: fix.at - since >= ARRIVAL_DWELL_MS };
    } else next = { ...next, nearSince: null };
  }
  return next;
}

/** ได้เส้นทางใหม่ (เริ่ม/คำนวณใหม่) — เริ่มขั้นแรก ล้างสถานะหลุดเส้น */
export const resetForRoute = (t: DriveTrack): DriveTrack => ({ ...t, step: 0, offSince: null, offRoute: false });

/** ทิศที่ใช้หมุนแผนที่: วิ่งเร็วพอใช้ทิศจาก GPS ไม่งั้นใช้เข็มทิศ */
export function driveHeading(fix: Fix | null, compass: number | null): number | null {
  if (fix && fix.speed !== null && fix.speed > HEADING_MIN_SPEED && fix.heading !== null && Number.isFinite(fix.heading) && fix.heading >= 0) return fix.heading;
  return compass;
}

/** ระยะที่เหลือ + นาทีโดยประมาณ (สัดส่วนเวลาต่อระยะของเส้นทาง) */
export function driveRemaining(route: DriveRoute | null, step: number, fix: Fix | null): { remainingM: number | null; toStepM: number | null; etaMin: number | null } {
  if (!route) return { remainingM: null, toStepM: null, etaMin: null };
  const current = route.steps[step];
  const toStepM = current && fix ? haversineM(fix, current.end) : null;
  const remainingM = fix && current ? (toStepM ?? 0) + route.steps.slice(step + 1).reduce((sum, s) => sum + s.distanceM, 0) : route.distanceM;
  const etaMin = route.distanceM > 0 ? Math.max(1, Math.round(((route.durationS / route.distanceM) * remainingM) / 60)) : null;
  return { remainingM, toStepM, etaMin };
}

/** ไอคอนป้ายเลี้ยวจาก maneuver */
export function maneuverIcon(maneuver: string | null): string {
  if (!maneuver) return '↑';
  if (maneuver.includes('uturn')) return '↶';
  if (maneuver.includes('roundabout')) return '⟳';
  if (maneuver === 'arrive') return '⚑';
  if (maneuver.includes('left')) return maneuver.includes('slight') || maneuver.includes('keep') ? '↖' : '←';
  if (maneuver.includes('right')) return maneuver.includes('slight') || maneuver.includes('keep') ? '↗' : '→';
  return '↑';
}
