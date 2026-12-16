import { describe, expect, it } from 'vitest';
import { ARRIVAL_DWELL_MS, OFF_ROUTE_MS, decodePolyline, driveHeading, driveRemaining, formatDistanceTh, initialTrack, maneuverIcon, resetForRoute, trackDrive, type DriveRoute, type Fix } from '../src/domain/drive';

const fix = (lat: number, lng: number, at: number, extra: Partial<Fix> = {}): Fix => ({ lat, lng, accuracy: 5, speed: null, heading: null, at, ...extra });
// เส้นทางตรงไปทางเหนือ ~1.1 กม. (0.01 องศา)
const line = [{ lat: 13.7, lng: 100.5 }, { lat: 13.71, lng: 100.5 }];
const dest = { lat: 13.71, lng: 100.5 };
const route: DriveRoute = {
  distanceM: 1110, durationS: 222, polyline: '',
  steps: [
    { instruction: 'ออกเดินทาง', maneuver: 'depart', distanceM: 555, end: { lat: 13.705, lng: 100.5 } },
    { instruction: 'ถึงจุดส่ง', maneuver: 'arrive', distanceM: 555, end: dest },
  ],
};

describe('โหมดขับในแอป', () => {
  it('ถอด polyline ตัวอย่าง', () => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')[2]).toEqual({ lat: 43.252, lng: -126.453 });
  });

  it('เลื่อนขั้นเมื่อเข้าใกล้ปลายขั้น', () => {
    const t = trackDrive(initialTrack(), fix(13.705, 100.5, 0), route, line, dest);
    expect(t.step).toBe(1);
  });

  it('หลุดเส้นต้องนานเกิน 15 วิ และ GPS แย่ไม่นับ', () => {
    let t = trackDrive(initialTrack(), fix(13.7, 100.502, 0), route, line, dest);
    expect(t.offRoute).toBe(false);
    t = trackDrive(t, fix(13.7, 100.502, OFF_ROUTE_MS + 1), route, line, dest);
    expect(t.offRoute).toBe(true);
    expect(resetForRoute(t)).toMatchObject({ offRoute: false, offSince: null, step: 0 });
    const poor = trackDrive(initialTrack(), fix(13.7, 100.502, 0, { accuracy: 80 }), route, line, dest);
    expect(trackDrive(poor, fix(13.7, 100.502, OFF_ROUTE_MS + 1, { accuracy: 80 }), route, line, dest).offRoute).toBe(false);
    // กลับเข้าเส้น = หายหลุด
    expect(trackDrive(t, fix(13.701, 100.5, OFF_ROUTE_MS + 2), route, line, dest).offRoute).toBe(false);
  });

  it('ถึงแล้วเมื่ออยู่ในรัศมี 30 ม. ครบ 5 วิ · กด "ยังไม่ถึง" แล้วไม่เด้งอีก', () => {
    let t = trackDrive(initialTrack(), fix(13.71, 100.5, 0), route, line, dest);
    expect(t.arrived).toBe(false);
    t = trackDrive(t, fix(13.71, 100.5, ARRIVAL_DWELL_MS), route, line, dest);
    expect(t.arrived).toBe(true);
    const dismissed = { ...t, arrived: false, dismissed: true, nearSince: null };
    expect(trackDrive(dismissed, fix(13.71, 100.5, ARRIVAL_DWELL_MS * 3), route, line, dest).arrived).toBe(false);
  });

  it('ทิศ: วิ่งเร็วใช้ GPS ช้าใช้เข็มทิศ', () => {
    expect(driveHeading(fix(0, 0, 0, { speed: 5, heading: 90 }), 10)).toBe(90);
    expect(driveHeading(fix(0, 0, 0, { speed: 1, heading: 90 }), 10)).toBe(10);
    expect(driveHeading(fix(0, 0, 0, { speed: 5, heading: -1 }), null)).toBeNull();
  });

  it('ระยะที่เหลือและ ETA', () => {
    expect(driveRemaining(null, 0, null)).toEqual({ remainingM: null, toStepM: null, etaMin: null });
    const atStart = driveRemaining(route, 0, fix(13.7, 100.5, 0));
    expect(atStart.remainingM).toBeGreaterThan(1100);
    expect(atStart.etaMin).toBe(4);
    expect(driveRemaining(route, 0, null).remainingM).toBe(1110);
  });

  it('ข้อความระยะและไอคอนป้าย', () => {
    expect(formatDistanceTh(243)).toBe('240 ม.');
    expect(formatDistanceTh(1234)).toBe('1.2 กม.');
    expect(maneuverIcon('turn-left')).toBe('←');
    expect(maneuverIcon('turn-slight-right')).toBe('↗');
    expect(maneuverIcon('uturn')).toBe('↶');
    expect(maneuverIcon(null)).toBe('↑');
  });
});
