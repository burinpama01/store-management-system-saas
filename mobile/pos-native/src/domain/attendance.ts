import type { NativeAttendanceDayStatus, NativeAttendanceView } from '../../../../src/modules/native-pos/parity-contracts';
import { haversineM, type LatLng } from './drive';

/** หน้าลงเวลาโหลดใหม่ทุก 60 วิ ขณะเปิดอยู่ (เว็บรีเฟรชทุก 20 วิ แต่แอปไม่ต้องตามคนอื่นถี่ขนาดนั้น) */
export const ATTENDANCE_POLL_MS = 60000;
/** พิกัดที่เก่ากว่านี้ต้องจับใหม่ก่อนกดลงเวลา */
export const FIX_MAX_AGE_MS = 30000;
/** ค่าเผื่อความคลาดเคลื่อน GPS สูงสุด — เท่ากับ GPS_ACCURACY_TOLERANCE_M ของเซิร์ฟเวอร์ */
export const GPS_TOLERANCE_M = 200;

export const DAY_STATUS: Record<Exclude<NativeAttendanceDayStatus, 'off'>, { label: string; bg: string; fg: string }> = {
  completed: { label: 'ครบ', bg: '#dcfce7', fg: '#166534' },
  late: { label: 'สาย', bg: '#fef9c3', fg: '#854d0e' },
  half_day: { label: 'ครึ่งวัน', bg: '#ffedd5', fg: '#9a3412' },
  in_no_out: { label: 'ลืมออก', bg: '#fce7f3', fg: '#9d174d' },
  absent: { label: 'ขาด', bg: '#fee2e2', fg: '#991b1b' },
  leave: { label: 'ลา', bg: '#e0e7ff', fg: '#3730a3' },
  holiday: { label: 'วันหยุด', bg: '#e0f2fe', fg: '#075985' },
  holiday_open: { label: 'หยุด (ไม่ออก)', bg: '#f1f5f9', fg: '#475569' },
};

export const WEEKDAYS_TH = ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'];
const MONTHS_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/** สถานะวันนี้: ออกงานครบทุกกะแล้วต้องไม่บอกว่า "ยังไม่เข้างาน" (กติกาเดียวกับเว็บ) */
export function todayStatus(view: Pick<NativeAttendanceView, 'active' | 'todayShifts'>): { kind: 'working' | 'finished' | 'none'; label: string } {
  if (view.active) return { kind: 'working', label: 'กำลังทำงาน' };
  return view.todayShifts.some(shift => shift.out) ? { kind: 'finished', label: 'ออกงานแล้ว' } : { kind: 'none', label: 'ยังไม่เข้างาน' };
}

/** "2026-12-16" → "16 ธ.ค." */
export function dateTh(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS_TH[m - 1] ?? ''}`;
}

/** สัปดาห์ของเดือน (เริ่มวันจันทร์) — ช่องว่างหน้า/ท้ายเป็น null */
export function monthGrid(month: string): Array<Array<string | null>> {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: Array<string | null> = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  const weeks: Array<Array<string | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** "9:5" / "09.05" / "0905" → "09:05" (ไม่ถูกต้อง = null) */
export function parseClock(raw: string): string | null {
  const text = raw.trim().replace('.', ':');
  const match = /^(\d{1,2}):?(\d{2})$/.exec(text);
  if (!match) return null;
  const h = Number(match[1]); const min = Number(match[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function addDay(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** เวลาออกที่ไม่เกินเวลาเข้า = ข้ามเที่ยงคืน (กะดึก) → เป็นของวันถัดไป */
export function outDateTime(date: string, inTime: string, outTime: string): string {
  return `${outTime <= inTime ? addDay(date, 1) : date}T${outTime}`;
}

/** วันที่ผ่านมาที่ขอลงย้อนหลังได้ (ล่าสุดก่อน) — เซิร์ฟเวอร์ตรวจสิทธิ์/ช่วงวันซ้ำอีกชั้น */
export function recentPastDates(today: string, count = 7): string[] {
  return Array.from({ length: count }, (_, i) => addDay(today, -(i + 1)));
}

export type GeofenceCheck = { distanceM: number; inside: boolean } | null;

/** ระยะจากร้านและผ่าน geofence ไหม (สูตรเดียวกับเซิร์ฟเวอร์: รัศมี + ความคลาดเคลื่อนไม่เกิน 200 ม.) */
export function geofenceCheck(fix: (LatLng & { accuracy: number | null }) | null, gps: NativeAttendanceView['gps']): GeofenceCheck {
  if (!fix || !gps.center || gps.radiusM === null) return null;
  const distanceM = haversineM(fix, gps.center);
  return { distanceM, inside: distanceM <= gps.radiusM + Math.min(fix.accuracy ?? 0, GPS_TOLERANCE_M) };
}

export function backdateLeft(view: Pick<NativeAttendanceView, 'backdate'>): number {
  return Math.max(0, view.backdate.rights - view.backdate.used);
}

export function requestStatusTh(status: string): string {
  return ({ pending: 'รออนุมัติ', approved: 'อนุมัติแล้ว', rejected: 'ไม่อนุมัติ', cancelled: 'ยกเลิกแล้ว' } as Record<string, string>)[status] ?? status;
}

/** นับวันของเดือนตามสถานะ (สรุปใต้ปฏิทิน) */
export function statusCounts(days: NativeAttendanceView['days']): Array<{ status: Exclude<NativeAttendanceDayStatus, 'off'>; count: number }> {
  const counts = new Map<Exclude<NativeAttendanceDayStatus, 'off'>, number>();
  for (const status of Object.values(days)) counts.set(status, (counts.get(status) ?? 0) + 1);
  return (Object.keys(DAY_STATUS) as Array<Exclude<NativeAttendanceDayStatus, 'off'>>)
    .filter(status => counts.has(status))
    .map(status => ({ status, count: counts.get(status)! }));
}

/**
 * วันที่เลือกขอลงเวลาทั้งวันได้: ย้อนหลัง 7 วัน ไม่ซ้ำวันที่ลืมออก/คำขอค้าง
 * เดือนนี้รู้สถานะ → เฉพาะวันที่ขาด/ครึ่งวัน (ลงครบ/สาย/ลา/วันหยุด/วันหยุดประจำ ไม่ต้องขอ)
 * เดือนก่อน (ต้นเดือน) แอปไม่มีสถานะ → ให้เลือกได้ เซิร์ฟเวอร์ตรวจซ้ำ
 */
export function pickableBackdateDates(view: Pick<NativeAttendanceView, 'today' | 'month' | 'days' | 'openRecords' | 'requests'>): string[] {
  const taken = new Set([...view.openRecords.map(r => r.date), ...view.requests.filter(r => r.status === 'pending').map(r => r.date)]);
  return recentPastDates(view.today).filter(date => {
    if (taken.has(date)) return false;
    if (!date.startsWith(view.month)) return true;
    const status = view.days[date];
    return status === 'absent' || status === 'half_day';
  });
}

/** Dialog the app shows when the server refuses a clock-out (codes from clock-out-block.ts). */
export interface ClockOutBlockDialog { title: string; body: string; openCash: boolean; openOps: boolean }
export function clockOutBlockDialog(code: unknown, message: string): ClockOutBlockDialog | null {
  if (code === 'cash_session_open') return { title: 'ยังไม่ได้ปิดกะเงินสด', body: 'คุณเป็นคนสุดท้ายที่ลงเวลาอยู่ในร้าน ต้องนับเงินและปิดกะเงินสดก่อนจึงลงชื่อออกงานได้', openCash: true, openOps: false };
  if (code === 'checklist_pending') return { title: 'ยังทำเช็กลิสต์ไม่ครบ', body: message, openCash: false, openOps: true };
  return null;
}
