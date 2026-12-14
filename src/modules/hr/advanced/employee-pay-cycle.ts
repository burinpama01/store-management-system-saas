/**
 * รอบเงินเดือนรายคน (แผน Per-Employee Pay Cycle v1 · C1–C5)
 *
 * - ประวัติรอบของพนักงานมีวันที่มีผล (effectiveFrom) · startDay = null แปลว่ากลับไปใช้รอบของร้าน
 * - ไม่มีประวัติ = ใช้รอบของร้าน (เหมือนเดิมทุกอย่าง)
 * - เปลี่ยนรอบแล้วไม่ย้อนหลัง: วันมีผล = วันถัดจากงวดปัจจุบันจบ → งวดแรกหลังเปลี่ยนอาจเป็น "งวดเชื่อม"
 *   (เริ่มที่วันมีผล จบที่วันจบงวดของรอบใหม่ที่ครอบวันนั้น) แล้วจึงเข้ารอบใหม่เต็ม ๆ
 * - ฟังก์ชันในไฟล์นี้ pure — ผู้เรียกต้องส่งประวัติว่างเมื่อสวิตช์ "รอบเงินเดือน" ปิด (C6)
 */
import { addDays, payDateFor, periodContaining, type PayPeriod } from "./pay-cycle";

export interface PayCycleEntry {
  effectiveFrom: string;
  /** null = ใช้รอบของร้าน */
  startDay: number | null;
  /** 0 = วันสุดท้ายของเดือน · null = ใช้วันจ่ายของร้าน */
  payDay: number | null;
  createdBy?: string | null;
  createdAt?: string;
}

export interface CycleRule {
  startDay: number;
  payDay: number;
}

export interface UserPeriod extends PayPeriod {
  /** วันเริ่มรอบที่งวดนี้ใช้ */
  startDay: number;
  /** งวดเชื่อม (สั้นกว่า/ไม่ตรงรอบปกติ เพราะเปลี่ยนรอบ) */
  bridge: boolean;
  /** ใช้รอบที่ตั้งรายคน (ไม่ใช่รอบของร้าน) */
  custom: boolean;
}

export function clampStartDay(n: number): number {
  return Math.min(28, Math.max(1, Math.round(n)));
}

export function clampPayDay(n: number): number {
  return Math.min(31, Math.max(0, Math.round(n)));
}

/** วันจ่ายค่าเริ่มต้นของรอบรายคน = วันจบรอบ (เริ่ม 1 → วันสุดท้ายของเดือน) */
export function defaultPayDayFor(startDay: number): number {
  const sd = clampStartDay(startDay);
  return sd === 1 ? 0 : sd - 1;
}

/** "6–5", "1–สิ้นเดือน" */
export function cycleLabel(startDay: number): string {
  const sd = clampStartDay(startDay);
  return sd === 1 ? "1–สิ้นเดือน" : `${sd}–${sd - 1}`;
}

export function payDayLabel(payDay: number): string {
  return payDay <= 0 ? "วันสุดท้ายของเดือน" : `วันที่ ${payDay}`;
}

export function sortCycleHistory(history: readonly PayCycleEntry[] | undefined): PayCycleEntry[] {
  return [...(history ?? [])].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
}

/** รายการที่มีผล ณ วันที่ date (ล่าสุดที่ effectiveFrom ≤ date) */
export function payCycleOn(history: readonly PayCycleEntry[] | undefined, date: string): PayCycleEntry | null {
  let hit: PayCycleEntry | null = null;
  for (const e of sortCycleHistory(history)) {
    if (e.effectiveFrom <= date) hit = e;
    else break;
  }
  return hit;
}

export function resolveCycle(entry: PayCycleEntry | null, store: CycleRule): CycleRule & { custom: boolean } {
  if (!entry || entry.startDay == null) return { startDay: clampStartDay(store.startDay), payDay: store.payDay, custom: false };
  return {
    startDay: clampStartDay(entry.startDay),
    payDay: entry.payDay == null ? defaultPayDayFor(entry.startDay) : clampPayDay(entry.payDay),
    custom: true,
  };
}

/** งวดของพนักงานที่มีวันที่ date อยู่ — ไม่มีประวัติ = งวดของร้าน (เท่ากับ periodContaining เดิมทุกประการ) */
export function userPeriodContaining(
  history: readonly PayCycleEntry[] | undefined,
  store: CycleRule,
  date: string,
): UserPeriod {
  const sorted = sortCycleHistory(history);
  const entry = payCycleOn(sorted, date);
  const rule = resolveCycle(entry, store);
  const base = periodContaining(date, rule.startDay, rule.payDay);
  let start = base.start;
  let end = base.end;
  let bridge = false;
  // เริ่มรอบใหม่กลางงวด → งวดเชื่อมเริ่มที่วันมีผล
  if (entry && base.start < entry.effectiveFrom) {
    start = entry.effectiveFrom;
    bridge = true;
  }
  // มีการเปลี่ยนรอบถัดไปก่อนงวดนี้จบ → ตัดจบก่อนวันมีผลของรายการถัดไป
  const next = sorted.find((e) => e.effectiveFrom > date);
  if (next && next.effectiveFrom <= end) {
    end = addDays(next.effectiveFrom, -1);
    bridge = true;
  }
  return {
    start,
    end,
    payDate: end === base.end ? base.payDate : payDateFor(end, rule.payDay),
    startDay: rule.startDay,
    bridge,
    custom: rule.custom,
  };
}

export function previousUserPeriod(
  history: readonly PayCycleEntry[] | undefined,
  store: CycleRule,
  period: Pick<PayPeriod, "start">,
): UserPeriod {
  return userPeriodContaining(history, store, addDays(period.start, -1));
}

/** งวดล่าสุด n งวด (ใหม่ → เก่า) รวมงวดปัจจุบัน */
export function recentUserPeriods(
  history: readonly PayCycleEntry[] | undefined,
  store: CycleRule,
  today: string,
  count: number,
): UserPeriod[] {
  const out: UserPeriod[] = [];
  let p = userPeriodContaining(history, store, today);
  for (let i = 0; i < count; i += 1) {
    out.push(p);
    p = previousUserPeriod(history, store, p);
  }
  return out;
}

export function periodKey(p: Pick<PayPeriod, "start" | "end">): string {
  return `${p.start}|${p.end}`;
}

/**
 * key กันแจ้งเตือนซ้ำของงวด — งวดปกติใช้วันเริ่มเหมือนเดิม (ไม่แจ้งซ้ำหลังอัปเดต)
 * งวดเชื่อมอาจเริ่มวันเดียวกับงวดปกติของอีกรอบ จึงต่อวันจบด้วย
 */
export function periodDedupeKey(p: Pick<PayPeriod, "start" | "end">, bridge: boolean): string {
  return bridge ? `${p.start}~${p.end}` : p.start;
}

export function samePeriod(a: Pick<PayPeriod, "start" | "end">, b: Pick<PayPeriod, "start" | "end">): boolean {
  return a.start === b.start && a.end === b.end;
}

/** พนักงานคนนี้อยู่ในงวด period หรือไม่ (งวดของเขาที่ครอบวันเริ่มงวด = งวดนี้พอดี) */
export function isInPeriod(
  history: readonly PayCycleEntry[] | undefined,
  store: CycleRule,
  period: Pick<PayPeriod, "start" | "end">,
): boolean {
  return samePeriod(userPeriodContaining(history, store, period.start), period);
}

/**
 * งวดทั้งหมดที่พนักงานในร้านใช้ (ใหม่ → เก่า) — รวมงวดล่าสุด count งวดของทุกแบบประวัติ ตัดซ้ำด้วย start|end
 * ไม่มีใครตั้งรอบรายคน = เท่ากับ recentPeriods ของร้านเดิม
 */
export function periodsInUse(
  historyByUser: ReadonlyMap<string, readonly PayCycleEntry[]>,
  store: CycleRule,
  today: string,
  count: number,
): UserPeriod[] {
  const signatures = new Map<string, readonly PayCycleEntry[]>([[historySignature([]), []]]);
  for (const h of historyByUser.values()) signatures.set(historySignature(h), h);
  const byKey = new Map<string, UserPeriod>();
  for (const h of signatures.values()) {
    for (const p of recentUserPeriods(h, store, today, count)) {
      const k = periodKey(p);
      const cur = byKey.get(k);
      // งวดเดียวกันของรอบร้านกับของคนที่ตั้งรอบเดียวกับร้าน — ถือว่าเป็นงวดปกติถ้ามีฝั่งใดไม่ใช่งวดเชื่อม
      if (!cur || (cur.bridge && !p.bridge)) byKey.set(k, p);
    }
  }
  return [...byKey.values()].sort((a, b) => b.start.localeCompare(a.start) || b.end.localeCompare(a.end));
}

function historySignature(h: readonly PayCycleEntry[] | undefined): string {
  return JSON.stringify(sortCycleHistory(h).map((e) => [e.effectiveFrom, e.startDay, e.payDay]));
}

/** ประวัติรอบแต่ละแบบที่มีคนใช้จริง (คนที่ไม่มีประวัติ = [] คือรอบของร้าน) — ใช้วนปิดงวดทีละกลุ่ม */
export function cycleGroups(
  userIds: Iterable<string>,
  historyByUser: ReadonlyMap<string, readonly PayCycleEntry[]>,
): (readonly PayCycleEntry[])[] {
  const out = new Map<string, readonly PayCycleEntry[]>();
  for (const id of userIds) {
    const h = historyByUser.get(id) ?? [];
    out.set(historySignature(h), h);
  }
  if (out.size === 0) out.set(historySignature([]), []);
  return [...out.values()];
}

/** สมาชิกของงวด — userIds ที่ไม่มีประวัติใช้รอบของร้าน */
export function membersOfPeriod(
  userIds: Iterable<string>,
  historyByUser: ReadonlyMap<string, readonly PayCycleEntry[]>,
  store: CycleRule,
  period: Pick<PayPeriod, "start" | "end">,
): string[] {
  return [...userIds].filter((id) => isInPeriod(historyByUser.get(id), store, period));
}

/**
 * วันมีผลของรอบใหม่ (C2) = วันถัดจากงวดปัจจุบันจบ — ใช้เฉพาะประวัติที่มีผลแล้ว (การเปลี่ยนที่ยังไม่ถึงวันถูกแทน)
 * applyNow = ยังไม่เคยมีสลิป → ใช้รอบใหม่ตั้งแต่งวดปัจจุบันของรอบใหม่ได้เลย (ไม่มีงวดเชื่อม)
 */
export function nextCycleEffectiveFrom(input: {
  history: readonly PayCycleEntry[] | undefined;
  store: CycleRule;
  today: string;
  next: { startDay: number | null; payDay: number | null };
  applyNow: boolean;
}): string {
  const settled = sortCycleHistory(input.history).filter((e) => e.effectiveFrom <= input.today);
  if (input.applyNow) {
    const rule = resolveCycle({ effectiveFrom: input.today, ...input.next }, input.store);
    const start = periodContaining(input.today, rule.startDay, rule.payDay).start;
    const last = settled.at(-1)?.effectiveFrom;
    // ห้ามย้อนไปก่อนรายการที่มีผลอยู่แล้ว
    return last && last > start ? last : start;
  }
  return addDays(userPeriodContaining(settled, input.store, input.today).end, 1);
}
