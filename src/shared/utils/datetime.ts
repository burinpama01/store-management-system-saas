// Store-timezone helpers. Timestamps are persisted as UTC; anything shown to or typed by staff must
// be rendered/parsed in the store's IANA timezone, otherwise a 09:00 Bangkok time shows as 02:00.

export const DEFAULT_TIME_ZONE = "Asia/Bangkok";

function safeZone(timeZone: string | undefined): string {
  return timeZone || DEFAULT_TIME_ZONE;
}

/** "HH:MM" wall-clock time of a UTC instant rendered in the store's timezone. */
export function formatStoreTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: safeZone(timeZone),
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}

/** Components of a UTC instant in the store timezone, for `<input type="datetime-local">`. */
export function toStoreDateTimeLocal(iso: string, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: safeZone(timeZone),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(iso));
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
  } catch {
    return iso.slice(0, 16);
  }
}

/** ชั่วโมงเริ่มวันใหม่ของรายงานที่ร้านเลือกได้ (0 = เที่ยงคืน) — ไม่เกิน 9 เพราะอีเมลสรุปยอดเมื่อวานส่ง 09:00 น. */
export const MAX_REPORT_DAY_START_HOUR = 9;

export function normalizeDayStartHour(value: unknown): number {
  const hour = typeof value === "number" ? value : Number.NaN;
  return Number.isInteger(hour) && hour >= 0 && hour <= MAX_REPORT_DAY_START_HOUR ? hour : 0;
}

export function formatDayStartHour(hour: number): string {
  return `${String(normalizeDayStartHour(hour)).padStart(2, "0")}:00`;
}

/** บวก/ลบวันในปฏิทิน ("YYYY-MM-DD") — ไม่เกี่ยวกับเขตเวลา */
export function addCalendarDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function usableZone(timeZone: string | undefined): string {
  const zone = safeZone(timeZone);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** เวลา UTC ที่ "วันของร้าน" เริ่ม เช่น วันที่ 23 เริ่ม 05:00 น. */
export function storeDayStartUtc(date: string, timeZone: string, dayStartHour = 0): string {
  const utc = storeDateTimeToUtc(`${date}T${formatDayStartHour(dayStartHour)}`, usableZone(timeZone));
  if (!utc) throw new RangeError(`Invalid store date: ${date}`);
  return utc;
}

/** วันที่ของร้าน ณ เวลานั้น — ก่อนถึงเวลาเริ่มวันใหม่ยังนับเป็นเมื่อวาน (บิล 02:00 ของร้านที่เริ่มวัน 05:00) */
export function storeBusinessDate(timeZone: string, now: Date, dayStartHour = 0): string {
  const wall = toStoreDateTimeLocal(now.toISOString(), usableZone(timeZone));
  const date = wall.slice(0, 10);
  return Number(wall.slice(11, 13)) < normalizeDayStartHour(dayStartHour) ? addCalendarDays(date, -1) : date;
}

/**
 * วันที่ของสรุปยอดตอนพนักงานออกงาน: ปกติคือวันของกะ
 * แต่กะที่เริ่มหลังเที่ยงคืนและจบก่อนเริ่มวันใหม่ ขายอยู่ในยอดของเมื่อวาน
 */
export function clockOutSummaryDate(
  shiftDate: string,
  clockOutAt: string,
  timeZone: string,
  dayStartHour: number,
): string {
  const businessDate = storeBusinessDate(timeZone, new Date(clockOutAt), dayStartHour);
  return businessDate < shiftDate ? businessDate : shiftDate;
}

/** ช่วงเวลา UTC ของ "วันนี้" ของร้าน: เริ่มวัน (รวม) ถึงเริ่มวันถัดไป (ไม่รวม) */
export function storeDayRange(
  timeZone: string,
  now: Date,
  dayStartHour = 0,
): { date: string; from: string; toExclusive: string } {
  const date = storeBusinessDate(timeZone, now, dayStartHour);
  return {
    date,
    from: storeDayStartUtc(date, timeZone, dayStartHour),
    toExclusive: storeDayStartUtc(addCalendarDays(date, 1), timeZone, dayStartHour),
  };
}

/** Milliseconds the timezone is ahead of UTC at the given instant. */
function tzOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(map.year, map.month - 1, map.day, map.hour, map.minute, map.second);
  return asUtc - instant.getTime();
}

/**
 * Interpret a "YYYY-MM-DDTHH:MM" wall-clock value (from a datetime-local input) as a time in the
 * store's timezone and return the matching UTC ISO instant. Returns null if the value is malformed.
 * Without this, a value typed as 09:00 (meaning Bangkok) on a UTC server would be stored as 09:00Z
 * (= 16:00 Bangkok).
 */
export function storeDateTimeToUtc(wall: string, timeZone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(wall.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const utcGuess = Date.UTC(y, mo - 1, d, h, mi);
  if (Number.isNaN(utcGuess)) return null;
  const offset = tzOffsetMs(new Date(utcGuess), safeZone(timeZone));
  return new Date(utcGuess - offset).toISOString();
}
