/**
 * วันทำงานตามวันที่ — ตารางประจำแบบมีวันที่มีผล + สลับวันหยุดรายวัน
 * (แผน: Plan/Employee Working Days Effective Date Plan v2.html)
 *
 * ทุกจุดที่ถามว่า "วันนี้เป็นวันทำงานของคนนี้ไหม" ต้องผ่านไฟล์นี้ — ห้ามอ่าน profile.workingDays ตรง ๆ
 * ไม่อย่างนั้นการแก้ตารางจะย้อนไปเปลี่ยนวันที่ผ่านมาแล้ว และปฏิทินกับสลิปจะไม่ตรงกัน
 */

/** ตารางวันทำงานที่มีผลตั้งแต่ effectiveFrom (YYYY-MM-DD) · workingDays 0=อา..6=ส */
export interface WorkingDayEntry {
  effectiveFrom: string;
  workingDays: number[];
}

/** off = วันทำงานที่สลับไปหยุด · work = วันหยุดที่สลับมาทำงาน */
export type DayOverrideKind = "off" | "work";

export interface DayOverride {
  id: string;
  userId: string;
  date: string;
  kind: DayOverrideKind;
  swapGroup: string;
  note?: string;
  createdBy?: string | null;
  createdAt: string;
}

/** วันที่แตกต่างจากตารางประจำ ต่อพนักงาน: date → kind */
export type DayOverrideMap = Record<string, DayOverrideKind>;

/** ปีก่อนมีระบบ — แถวแรกของประวัติ ครอบทุกวันที่ผ่านมา */
export const HISTORY_ORIGIN = "2000-01-01";

export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** ทำให้ชุดวันเป็นรูปเดียวกัน (0–6 ไม่ซ้ำ เรียงน้อยไปมาก) */
export function normalizeWeekdays(days: Iterable<number>): number[] {
  return [...new Set([...days].filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b);
}

export function sameWeekdays(a: number[], b: number[]): boolean {
  const x = normalizeWeekdays(a);
  const y = normalizeWeekdays(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/**
 * ชุดวันทำงานที่มีผล ณ วันที่ date
 * ไม่มีประวัติครอบวันนั้น = ใช้ current (ค่าในโปรไฟล์/ตั้งค่าร้าน — พฤติกรรมเดิมก่อนมีประวัติ)
 */
export function workingDaysOn(history: WorkingDayEntry[] | undefined, date: string, current: number[]): number[] {
  let found: WorkingDayEntry | undefined;
  for (const h of history ?? []) {
    if (h.effectiveFrom <= date && (!found || h.effectiveFrom > found.effectiveFrom)) found = h;
  }
  return found ? found.workingDays : current;
}

/** ตารางประจำของพนักงาน ณ วันนั้น (ว่าง = ไม่ได้ตั้งเอง ใช้ของร้าน) */
export function profileWorkingDaysOn(
  profile: { workingDays: number[]; workingDayHistory?: WorkingDayEntry[] },
  date: string,
): number[] {
  return workingDaysOn(profile.workingDayHistory, date, profile.workingDays);
}

/** วันเปิดทำการของร้าน ณ วันนั้น */
export function storeWorkingDaysOn(
  settings: { workingDays: number[]; workingDayHistory?: WorkingDayEntry[] },
  date: string,
): number[] {
  const days = workingDaysOn(settings.workingDayHistory, date, settings.workingDays);
  return days.length > 0 ? days : ALL_WEEKDAYS;
}

/** ตารางประจำ ณ วันนั้น โดยพนักงานที่ไม่ได้ตั้งเองใช้วันเปิดทำการของร้าน */
export function baseWorkingDaysOn(
  profile: { workingDays: number[]; workingDayHistory?: WorkingDayEntry[] } | null | undefined,
  settings: { workingDays: number[]; workingDayHistory?: WorkingDayEntry[] },
  date: string,
): number[] {
  const own = profile ? profileWorkingDaysOn(profile, date) : [];
  return own.length > 0 ? own : storeWorkingDaysOn(settings, date);
}

/** วันทำงานหลังรวมการสลับ: สลับมาทำงาน = ทำงาน · สลับไปหยุด = หยุด · อื่น ๆ ตามตารางประจำ */
export function isWorkDate(baseDays: number[], override: DayOverrideKind | undefined, date: string): boolean {
  if (override === "work") return true;
  if (override === "off") return false;
  return baseDays.includes(weekdayOf(date));
}

/**
 * ตัวตัดสินวันทำงานสำหรับปฏิทิน: ตารางประจำที่มีผลวันนั้น (ไม่ได้ตั้งเอง = วันเปิดทำการร้าน) + การสลับ
 */
export function makeIsWorkDate(
  profile: { workingDays: number[]; workingDayHistory?: WorkingDayEntry[]; dayOverrides?: DayOverrideMap } | null | undefined,
  settings: { workingDays: number[]; workingDayHistory?: WorkingDayEntry[] },
): (date: string) => boolean {
  return (date) => isWorkDate(baseWorkingDaysOn(profile, settings, date), profile?.dayOverrides?.[date], date);
}

/** จำนวนวันทำงานตามตารางประจำในช่วง (ไม่รวมการสลับ — ใช้เป็นตัวหารค่าแรงต่อวัน) */
export function countScheduledDays(from: string, to: string, daysOn: (date: string) => number[]): number {
  let n = 0;
  for (const date of eachDate(from, to)) if (daysOn(date).includes(weekdayOf(date))) n += 1;
  return n;
}

export function toOverrideMap(rows: Pick<DayOverride, "date" | "kind">[]): DayOverrideMap {
  const map: DayOverrideMap = {};
  for (const r of rows) map[r.date] = r.kind;
  return map;
}

export function sortHistory(rows: WorkingDayEntry[]): WorkingDayEntry[] {
  return [...rows].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
}

// ---------------------------------------------------------------------------
// ตรวจการสลับวันหยุด (pure — server action เรียกก่อนเขียน)
// ---------------------------------------------------------------------------

export interface SwapValidationInput {
  /** วันหยุดเดิมที่จะมาทำงาน */
  workDate: string;
  /** วันทำงานเดิมที่จะไปหยุดแทน */
  offDate: string;
  /** ตารางประจำของพนักงานเอง ณ วันนั้น (ว่าง = ไม่ได้ตั้งเอง) */
  ownDaysOn: (date: string) => number[];
  /** สัปดาห์ที่ workDate อยู่ (เริ่มตามวันเริ่มสัปดาห์ของร้าน) */
  week: { start: string; end: string };
  holidays: Set<string>;
  /** การสลับที่มีอยู่แล้วของคนนี้ */
  existing: DayOverrideMap;
  /** true = วันนั้นอยู่ในงวดเงินเดือนที่ปิดแล้ว */
  isClosedDate: (date: string) => boolean;
  employedFrom?: string | null;
  employedTo?: string | null;
}

/** คืนข้อความภาษาไทยเมื่อสลับไม่ได้ · null = สลับได้ */
export function validateSwap(input: SwapValidationInput): string | null {
  const { workDate, offDate, week } = input;
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  if (!DATE.test(workDate) || !DATE.test(offDate)) return "วันที่ไม่ถูกต้อง";
  if (workDate === offDate) return "ต้องเลือกคนละวัน";
  if (offDate < week.start || offDate > week.end || workDate < week.start || workDate > week.end) {
    return "สลับได้เฉพาะวันในสัปดาห์เดียวกัน";
  }
  for (const d of [workDate, offDate]) {
    if (input.ownDaysOn(d).length === 0) return "ตั้งวันทำงานประจำของพนักงานคนนี้ก่อน จึงจะสลับวันหยุดได้";
    if (input.holidays.has(d)) return "เลือกวันหยุดร้านไม่ได้";
    if (input.existing[d]) return "วันนี้ถูกสลับไว้แล้ว ยกเลิกการสลับเดิมก่อน";
    if (input.isClosedDate(d)) return "วันนี้อยู่ในงวดเงินเดือนที่ปิดแล้ว";
    if (input.employedFrom && d < input.employedFrom) return "วันนี้ยังไม่ได้เริ่มงาน";
    if (input.employedTo && d > input.employedTo) return "วันนี้ออกงานไปแล้ว";
  }
  if (input.ownDaysOn(workDate).includes(weekdayOf(workDate))) return "วันที่จะมาทำงานต้องเป็นวันหยุดประจำ";
  if (!input.ownDaysOn(offDate).includes(weekdayOf(offDate))) return "วันที่จะไปหยุดต้องเป็นวันทำงานประจำ";
  return null;
}
