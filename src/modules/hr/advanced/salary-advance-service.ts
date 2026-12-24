/**
 * ยอดเบิกได้ของพนักงานหนึ่งคน ณ ตอนนี้ (server) — ใช้ทั้งหน้าเบิกเงิน, ตอนส่งคำขอ และตอนอนุมัติ
 * รอบ = งวดเงินเดือนปัจจุบัน · พนักงานรายสัปดาห์แบบแยกรอบ = สัปดาห์ปัจจุบัน
 */
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { logSystemEvent } from "@/modules/system/event-log";
import { addDays, businessDate } from "./pay-cycle";
import { userPeriodContaining } from "./employee-pay-cycle";
import { listEmployeePayCycles, storeCycleRule } from "./pay-cycle-repository";
import { getCashOnHand, listSalaryAdvances, listWeeklyPayouts, type SalaryAdvanceRow } from "./repository";
import { cashAdvanceMax, computeAdvanceCap, type AdvanceCap } from "./salary-advance";
import type { AdvancedPayrollSettings } from "./settings";
import type { PayCycleEntry } from "./employee-pay-cycle";
import { computeStorePayroll, getAdvancedPayrollAccess, type StorePayrollResult } from "./store-payroll";
import { weekContaining, workedDayPay } from "./weekly";

export interface AdvanceAvailability {
  enabled: boolean;
  today: string;
  cycle: { kind: "monthly" | "weekly"; start: string; end: string };
  employeeName: string;
  hasProfile: boolean;
  workedDays: number;
  /** ค่าแรงจากวันที่มาแล้ว (ฐาน + OT) */
  earned: number;
  weeklyPaidInCycle: number;
  cap: AdvanceCap;
  /** เงินสดในลิ้นชักตอนนี้ (ใช้ตรวจเบิกเงินสด — ไม่แสดงให้พนักงานเห็นยอดเต็ม) */
  cashOnHand: number;
  /** เบิกเงินสดได้สูงสุด = min(เพดาน, เงินสดในลิ้นชักปัดลงหลักร้อย) */
  cashMax: number;
  /** มีรอบเงินสดเปิดอยู่ (ไม่มี = ยอดเงินสดมาจากตอนปิดรอบล่าสุด อาจไม่เป็นปัจจุบัน) */
  cashSessionOpen: boolean;
  advances: SalaryAdvanceRow[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** ยอดค้างของคำขอ: รออนุมัติ = ยอดขอ · จ่ายแล้ว = ยอดอนุมัติ − ที่หักไปแล้ว */
export function advanceOutstanding(a: Pick<SalaryAdvanceRow, "status" | "requestedAmount" | "approvedAmount" | "deducted">): number {
  if (a.status === "pending") return a.requestedAmount;
  if (a.status === "paid") return round2(Math.max(0, (a.approvedAmount ?? 0) - a.deducted));
  return 0;
}

type AdvanceCycle = AdvanceAvailability["cycle"];

/** รอบ: พนักงานรายสัปดาห์แบบแยกรอบ = สัปดาห์ปัจจุบัน · อื่น ๆ = งวดเงินเดือนปัจจุบันของคนนั้น */
function advanceCycleOf(settings: AdvancedPayrollSettings, history: PayCycleEntry[] | undefined, payFrequency: string | null | undefined, today: string): AdvanceCycle {
  if (settings.switches.weeklyPay && payFrequency === "weekly") {
    const week = weekContaining(today, settings.weeklyStartDay);
    return { kind: "weekly", start: week.start, end: week.end };
  }
  const period = userPeriodContaining(history, storeCycleRule(settings), today);
  return { kind: "monthly", start: period.start, end: period.end };
}

/** ค่าแรงจากวันที่มาแล้วในรอบ (ฐาน + OT) จากผลคำนวณเงินเดือนของรอบนั้น */
function earnedInCycle(
  result: Pick<StorePayrollResult, "lines" | "profiles" | "hrSettings">,
  userId: string,
  cycle: AdvanceCycle,
  today: string,
  settings: AdvancedPayrollSettings,
  payCycleHistory: PayCycleEntry[] | undefined,
): { earned: number; workedDays: number } {
  const profile = result.profiles.find((p) => p.userId === userId);
  const line = result.lines.find((l) => l.userId === userId);
  if (!line || !profile) return { earned: 0, workedDays: 0 };
  const worked = workedDayPay(line, profile, cycle.start, today, {
    rateBasis: settings.weeklyRateBasis,
    storeWorkingDays: result.hrSettings.workingDays,
    storeWorkingDayHistory: result.hrSettings.workingDayHistory,
    payCycleStartDay: settings.payCycleStartDay,
    payDay: settings.payDay,
    payCycleHistory,
  });
  return { earned: round2(worked.basePay + line.otPay), workedDays: worked.workedDays };
}

/** แบบจ่ายล่วงหน้ารายสัปดาห์: เงินที่จ่ายไปแล้วสำหรับวันที่มาในงวดนี้ */
function weeklyPaidOf(payouts: Awaited<ReturnType<typeof listWeeklyPayouts>>, userId: string, cycle: AdvanceCycle, today: string): number {
  return round2(
    payouts
      .filter((p) => p.userId === userId && p.weekEnd >= cycle.start && p.weekStart <= today)
      .reduce((s, p) => s + p.amount, 0),
  );
}

const usesWeeklyPaid = (cycle: AdvanceCycle, payFrequency: string | undefined) => cycle.kind === "monthly" && payFrequency === "weekly_advance";

/** เพดานเบิกจากค่าแรงและคำขอทั้งหมดของคนนั้น — ที่เดียวที่ใช้ทั้งตอนขอ อนุมัติ และตารางสรุป */
function capFromAdvances(
  settings: Pick<AdvancedPayrollSettings, "advanceMaxPercent" | "advanceMaxAmount" | "advanceMaxRequests">,
  cycle: AdvanceCycle,
  earned: number,
  weeklyPaidInCycle: number,
  advances: SalaryAdvanceRow[],
): { cap: AdvanceCap; paidInCycle: number; pending: number; carriedOver: number } {
  const sum = (rows: SalaryAdvanceRow[], of: (a: SalaryAdvanceRow) => number) => round2(rows.reduce((s, a) => s + of(a), 0));
  const inCycle = advances.filter((a) => a.cycleStart === cycle.start && (a.status === "pending" || a.status === "paid"));
  const cap = computeAdvanceCap({
    earned,
    maxPercent: settings.advanceMaxPercent,
    maxAmount: settings.advanceMaxAmount,
    maxRequests: settings.advanceMaxRequests,
    weeklyPaidInCycle,
    outstanding: sum(advances, advanceOutstanding),
    usedInCycle: sum(inCycle, (a) => (a.status === "paid" ? a.approvedAmount ?? 0 : a.requestedAmount)),
    countInCycle: inCycle.length,
  });
  return {
    cap,
    paidInCycle: sum(inCycle.filter((a) => a.status === "paid"), (a) => a.approvedAmount ?? 0),
    pending: sum(advances.filter((a) => a.status === "pending"), (a) => a.requestedAmount),
    carriedOver: sum(advances.filter((a) => a.status === "paid" && a.cycleStart !== cycle.start), advanceOutstanding),
  };
}

export interface EmployeeAdvanceSummary {
  userId: string;
  name: string;
  cycleStart: string;
  cycleEnd: string;
  earned: number;
  /** จ่ายแล้วจากคำขอในรอบนี้ */
  paidInCycle: number;
  pending: number;
  /** เบิกจากรอบก่อนที่ยังหักไม่หมด */
  carriedOver: number;
  weeklyPaidInCycle: number;
  available: number;
  blockedReason: string | null;
}

/** ยอดเบิกของพนักงานทุกคนที่ตั้งค่าจ้างแล้วและยังไม่ลาออก — คำนวณเงินเดือนครั้งเดียวต่อรอบ ไม่ใช่ต่อคน */
export async function listAdvanceSummaries(input: { organizationId: string; storeId: string; now?: Date }): Promise<{ maxPercent: number; rows: EmployeeAdvanceSummary[] }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- อ่านเวลาสาขาด้วย service client
  const db: any = await createSupabaseServiceClient();
  const [storeRes, access, profilesRes] = await Promise.all([
    db.from("stores").select("timezone, closing_time").eq("id", input.storeId).maybeSingle(),
    getAdvancedPayrollAccess(input.organizationId, input.storeId),
    db.from("employee_profiles").select("user_id, pay_frequency, employment_end_date").eq("store_id", input.storeId),
  ]);
  if (storeRes.error) throw new Error(storeRes.error.message);
  if (profilesRes.error) throw new Error(profilesRes.error.message);
  const settings = access.settings;
  const today = businessDate(input.now ?? new Date(), storeRes.data?.timezone ?? "Asia/Bangkok", storeRes.data?.closing_time ?? null);
  const histories = settings.switches.payCycle ? await listEmployeePayCycles(input.storeId, { strict: true, db }) : new Map<string, PayCycleEntry[]>();

  const groups = new Map<string, { cycle: AdvanceCycle; userIds: string[] }>();
  for (const p of (profilesRes.data ?? []) as { user_id: string; pay_frequency: string | null; employment_end_date: string | null }[]) {
    if (p.employment_end_date && p.employment_end_date < today) continue;
    const cycle = advanceCycleOf(settings, histories.get(p.user_id), p.pay_frequency, today);
    const key = `${cycle.kind}:${cycle.start}:${cycle.end}`;
    const group = groups.get(key) ?? { cycle, userIds: [] };
    group.userIds.push(p.user_id);
    groups.set(key, group);
  }

  const rows = await Promise.all(
    [...groups.values()].map(async ({ cycle, userIds }) => {
      const result = await computeStorePayroll({ organizationId: input.organizationId, storeId: input.storeId, periodStart: cycle.start, periodEnd: today, today });
      const inGroup = new Set(userIds);
      const payouts = result.profiles.some((p) => inGroup.has(p.userId) && usesWeeklyPaid(cycle, p.payFrequency))
        ? await listWeeklyPayouts(input.storeId, addDays(cycle.start, -6))
        : [];
      return Promise.all(
        userIds.map(async (userId): Promise<EmployeeAdvanceSummary | null> => {
          // ไม่อยู่ใน roster แล้ว (ถูกเอาออกจากสาขา) = ไม่แสดง
          const profile = result.profiles.find((p) => p.userId === userId);
          if (!profile) return null;
          const { earned } = earnedInCycle(result, userId, cycle, today, settings, histories.get(userId));
          const weeklyPaidInCycle = usesWeeklyPaid(cycle, profile.payFrequency) ? weeklyPaidOf(payouts, userId, cycle, today) : 0;
          const advances = await listSalaryAdvances(input.storeId, { userId, limit: 100 });
          const { cap, ...totals } = capFromAdvances(settings, cycle, earned, weeklyPaidInCycle, advances);
          return {
            userId,
            name: result.lines.find((l) => l.userId === userId)?.employeeName ?? profile.displayName ?? "พนักงาน",
            cycleStart: cycle.start,
            cycleEnd: cycle.end,
            earned,
            ...totals,
            weeklyPaidInCycle,
            available: cap.available,
            blockedReason: cap.blockedReason,
          };
        }),
      );
    }),
  );
  return {
    maxPercent: settings.advanceMaxPercent,
    rows: rows.flat().filter((r): r is EmployeeAdvanceSummary => r !== null).sort((a, b) => a.name.localeCompare(b.name, "th")),
  };
}

export async function getAdvanceAvailability(input: {
  organizationId: string;
  storeId: string;
  userId: string;
  /** ไม่นับคำขอนี้ (ตอนอนุมัติ — ยอดของคำขอเองถูกนับเป็น "รออนุมัติ" อยู่) */
  excludeAdvanceId?: string;
  now?: Date;
}): Promise<AdvanceAvailability> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- อ่านเวลาสาขาด้วย service client
  const db: any = await createSupabaseServiceClient();
  const [{ data: store }, access, { data: own }] = await Promise.all([
    db.from("stores").select("timezone, closing_time").eq("id", input.storeId).maybeSingle(),
    getAdvancedPayrollAccess(input.organizationId, input.storeId),
    db.from("employee_profiles").select("pay_frequency").eq("store_id", input.storeId).eq("user_id", input.userId).maybeSingle(),
  ]);
  const settings = access.settings;
  const today = businessDate(input.now ?? new Date(), store?.timezone ?? "Asia/Bangkok", store?.closing_time ?? null);

  // รอบเงินเดือนรายคน — ไม่มี/ปิดสวิตช์ = งวดของร้านแบบเดิม
  const payCycleHistory = settings.switches.payCycle
    ? (await listEmployeePayCycles(input.storeId, { strict: true, db })).get(input.userId)
    : undefined;
  const cycle = advanceCycleOf(settings, payCycleHistory, own?.pay_frequency, today);
  const result = await computeStorePayroll({ ...input, periodStart: cycle.start, periodEnd: today, today });
  const profile = result.profiles.find((p) => p.userId === input.userId);
  const line = result.lines.find((l) => l.userId === input.userId);

  const { earned, workedDays } = earnedInCycle(result, input.userId, cycle, today, settings, payCycleHistory);
  const weeklyPaidInCycle = usesWeeklyPaid(cycle, profile?.payFrequency)
    ? weeklyPaidOf(await listWeeklyPayouts(input.storeId, addDays(cycle.start, -6)), input.userId, cycle, today)
    : 0;

  const [advances, cash] = await Promise.all([
    listSalaryAdvances(input.storeId, { userId: input.userId, limit: 100 }),
    // อ่านยอดเงินสดไม่ได้ = ถือว่า 0 (เบิกเงินสดไม่ได้ แต่ยังเลือกโอนได้ — หน้าไม่ล่ม) + log
    getCashOnHand(input.storeId).catch(async (e) => {
      await logSystemEvent({
        level: "warn",
        source: "hr.salary-advance",
        action: "getCashOnHand",
        message: `อ่านยอดเงินสดในลิ้นชักไม่สำเร็จ — ปิดการเบิกเงินสดชั่วคราว: ${e instanceof Error ? e.message : String(e)}`,
        organizationId: input.organizationId,
        storeId: input.storeId,
      }).catch(() => undefined);
      return { amount: 0, sessionOpen: false };
    }),
  ]);
  const counted = advances.filter((a) => a.id !== input.excludeAdvanceId);
  const { cap } = capFromAdvances(settings, cycle, earned, weeklyPaidInCycle, counted);

  return {
    enabled: settings.switches.salaryAdvance,
    today,
    cycle,
    employeeName: line?.employeeName ?? "พนักงาน",
    hasProfile: !!profile,
    workedDays,
    earned,
    weeklyPaidInCycle,
    cap,
    cashOnHand: cash.amount,
    cashMax: cashAdvanceMax(cap.available, cash.amount),
    cashSessionOpen: cash.sessionOpen,
    advances,
  };
}
