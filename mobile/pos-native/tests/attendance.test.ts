import { describe, expect, it } from 'vitest';
import { backdateLeft, dateTh, geofenceCheck, monthGrid, outDateTime, parseClock, pickableBackdateDates, recentPastDates, statusCounts } from '../src/domain/attendance';

describe('attendance domain', () => {
  it('builds a Monday-first month grid', () => {
    const weeks = monthGrid('2026-12');
    // 1 ธ.ค. 2026 เป็นวันอังคาร → ช่องแรกว่าง 1 ช่อง
    expect(weeks[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(weeks.every(week => week.length === 7)).toBe(true);
    expect(monthGrid('2026-02').flat().filter(Boolean)).toHaveLength(28);
  });

  it('parses typed clock times', () => {
    expect(parseClock('9:05')).toBe('09:05');
    expect(parseClock('18.30')).toBe('18:30');
    expect(parseClock('0730')).toBe('07:30');
    expect(parseClock('24:00')).toBeNull();
    expect(parseClock('9:5')).toBeNull();
    expect(parseClock('')).toBeNull();
  });

  it('rolls an overnight clock-out to the next day', () => {
    expect(outDateTime('2026-12-15', '09:00', '18:00')).toBe('2026-12-15T18:00');
    expect(outDateTime('2026-12-31', '20:00', '02:00')).toBe('2027-01-01T02:00');
    expect(outDateTime('2026-12-15', '09:00', '09:00')).toBe('2026-12-16T09:00');
  });

  it('lists past dates newest first', () => {
    expect(recentPastDates('2026-12-02', 3)).toEqual(['2026-12-01', '2026-11-30', '2026-11-29']);
  });

  it('checks the geofence with the same tolerance as the server', () => {
    const gps = { required: true, center: { lat: 13.7563, lng: 100.5018 }, radiusM: 100 };
    const near = geofenceCheck({ lat: 13.7568, lng: 100.5018, accuracy: 10 }, gps)!;
    expect(near.inside).toBe(true);
    expect(Math.round(near.distanceM)).toBeGreaterThan(50);
    // ~550 ม. แต่ความคลาดเคลื่อนสูงถูกตัดที่ 200 ม. → ไม่ผ่าน
    expect(geofenceCheck({ lat: 13.7613, lng: 100.5018, accuracy: 5000 }, gps)!.inside).toBe(false);
    expect(geofenceCheck(null, gps)).toBeNull();
    expect(geofenceCheck({ lat: 1, lng: 1, accuracy: null }, { required: true, center: null, radiusM: null })).toBeNull();
  });

  it('formats and summarises', () => {
    expect(dateTh('2026-12-16')).toBe('16 ธ.ค.');
    expect(backdateLeft({ backdate: { rights: 3, used: 5 } })).toBe(0);
    expect(statusCounts({ '2026-12-01': 'completed', '2026-12-02': 'late', '2026-12-03': 'completed' })).toEqual([{ status: 'completed', count: 2 }, { status: 'late', count: 1 }]);
  });

  it('picks only absent/half days this month and allows last month early in the month', () => {
    const base = { today: '2026-12-03', month: '2026-12', openRecords: [], requests: [] };
    expect(pickableBackdateDates({ ...base, days: { '2026-12-01': 'absent', '2026-12-02': 'completed' } })).toEqual(['2026-12-01', '2026-11-30', '2026-11-29', '2026-11-28', '2026-11-27', '2026-11-26']);
    expect(pickableBackdateDates({ ...base, days: { '2026-12-01': 'holiday' }, requests: [{ id: 'r', date: '2026-11-30', inTime: '09:00', outTime: '18:00', status: 'pending', forgotOut: false }] })).toEqual(['2026-11-29', '2026-11-28', '2026-11-27', '2026-11-26']);
  });
});

describe('clockOutBlockDialog', () => {
  it('maps server block codes to dialogs and ignores other errors', async () => {
    const { clockOutBlockDialog } = await import('../src/domain/attendance');
    expect(clockOutBlockDialog('cash_session_open', 'x')).toMatchObject({ title: 'ยังไม่ได้ปิดกะเงินสด', openCash: true });
    expect(clockOutBlockDialog('checklist_pending', 'ทำเช็กลิสต์ A')).toEqual({ title: 'ยังทำเช็กลิสต์ไม่ครบ', body: 'ทำเช็กลิสต์ A', openCash: false, openOps: true });
    expect(clockOutBlockDialog(undefined, 'อื่น')).toBeNull();
  });
});

it('สถานะวันนี้: ออกงานแล้วไม่กลับไปบอกว่ายังไม่เข้างาน และกะที่สองกลับเป็นกำลังทำงาน', async () => {
  const { todayStatus } = await import('../src/domain/attendance');
  const active = { id: 'a', clockInAt: '', clockInTime: '18:00', otherBranch: false };
  expect(todayStatus({ active: null, todayShifts: [] }).kind).toBe('none');
  expect(todayStatus({ active: null, todayShifts: [{ in: '09:00', out: '17:00' }] })).toEqual({ kind: 'finished', label: 'ออกงานแล้ว' });
  expect(todayStatus({ active, todayShifts: [{ in: '09:00', out: '17:00' }, { in: '18:00', out: null }] }).kind).toBe('working');
});
