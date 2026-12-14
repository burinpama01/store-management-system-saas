/**
 * ปิดงวด (R16, R22, R24): คำนวณทั้งสาขา → เก็บสลิปถาวร (snapshot) → แจ้งผู้จัดการ/เจ้าของ
 * ใช้ทั้งปิดอัตโนมัติ (cron, closedBy = null) และผู้จัดการกดปิดเอง/ปิดซ้ำหลังเปิดงวดแก้
 */
import { logSystemEvent } from "@/modules/system/event-log";
import { maskBankAccount } from "../employee-identity";
import type { EmployeeProfile } from "../types";
import type { AdvancedPayrollLine } from "./compute";
import { fullMonthsBetween, seniorityPayFor } from "./income";
import { addDays, type PayPeriod } from "./pay-cycle";
import { replaceSalaryAdvanceDeductions, savePeriodSnapshot } from "./repository";
import { computeStorePayroll, getAdvancedPayrollAccess } from "./store-payroll";
import { isInPeriod, periodDedupeKey, userPeriodContaining } from "./employee-pay-cycle";
import { loadStorePayCycles } from "./pay-cycle-repository";
import { formatBaht, listStoreManagerUserIds, pushPayrollNotification } from "./notify";

/** ข้อมูลในสลิปถาวร — พอสำหรับวาดสลิปใหม่โดยไม่ต้องคำนวณซ้ำ (เลขบัญชีเก็บแบบปิดหลักเท่านั้น) */
export interface PayslipSnapshotData {
  version: 1;
  period: PayPeriod;
  issuer: { name: string; address?: string; taxId?: string };
  storeName: string;
  currency: string;
  timezone: string;
  otMultiplier: number;
  line: AdvancedPayrollLine;
  employee: {
    fullName?: string;
    employeeCode?: string;
    position?: string;
    employmentType?: EmployeeProfile["employmentType"];
    bankName?: string;
    bankAccountMasked?: string;
    seniorityStartDate?: string;
  };
}

export async function closePayrollPeriodForStore(input: {
  organizationId: string;
  storeId: string;
  period: PayPeriod;
  today: string;
  /** null = ระบบปิดอัตโนมัติ */
  closedBy: string | null;
}): Promise<{ ok: boolean; error: string | null; revision: number; total: number; count: number }> {
  // รอบเงินเดือนรายคน (C4): งวดนี้ออกสลิปเฉพาะคนที่งวดของตัวเองตรงกับงวดนี้พอดี — อ่านรอบไม่ได้ = ไม่ปิด
  const access = await getAdvancedPayrollAccess(input.organizationId, input.storeId);
  const cycles = await loadStorePayCycles({
    organizationId: input.organizationId,
    storeId: input.storeId,
    settings: access.settings,
    strict: true,
  });
  const member = (userId: string) => isInPeriod(cycles.historyByUser.get(userId), cycles.store, input.period);
  // งวดเชื่อม (เปลี่ยนรอบ) — ทุกคนในงวดเดียวกันได้งวดหน้าตาเดียวกัน ดูจากคนแรกพอ
  const firstMember = cycles.userIds.find(member);
  const bridge = firstMember
    ? userPeriodContaining(cycles.historyByUser.get(firstMember), cycles.store, input.period.start).bridge
    : false;
  // คิดทั้งสาขาตามช่วงงวดนี้ แล้วค่อยกรองเฉพาะกลุ่ม (ตั้งใจ): โบนัสรายวันโหมดหารต้องนับคนเข้างานทั้งร้านในแต่ละวัน
  // ค่ากลางของคนนอกกลุ่ม (เช่นยอดหักเบิกตาม cycle_start ของงวดนี้) ไม่ถูกใช้/บันทึก เพราะกรองออกด้านล่าง
  const result = await computeStorePayroll({
    organizationId: input.organizationId,
    storeId: input.storeId,
    periodStart: input.period.start,
    periodEnd: input.period.end,
    today: input.today,
    monthlyBonusMember: member,
  });
  const profileByUser = new Map(result.profiles.map((p) => [p.userId, p]));
  // จ่ายรายสัปดาห์แบบแยกรอบ = ไม่มีสลิปรายเดือน (W6)
  const lines = result.lines.filter((l) => member(l.userId) && !l.paidWeekly && (l.hasProfile || l.netPay !== 0));

  const slips = lines.map((line) => {
    const p = profileByUser.get(line.userId);
    const data: PayslipSnapshotData = {
      version: 1,
      period: input.period,
      issuer: result.issuer,
      storeName: result.storeName,
      currency: result.currency,
      timezone: result.timezone,
      otMultiplier: result.hrSettings.otMultiplier,
      line,
      employee: {
        fullName: p?.fullName,
        employeeCode: p?.employeeCode,
        position: p?.position,
        employmentType: p?.employmentType,
        bankName: p?.bankName,
        bankAccountMasked: maskBankAccount(p?.bankAccountNo) || undefined,
        seniorityStartDate: p?.seniorityStartDate,
      },
    };
    return { userId: line.userId, netPay: line.netPay, data };
  });

  const saved = await savePeriodSnapshot({
    storeId: input.storeId,
    organizationId: input.organizationId,
    periodStart: input.period.start,
    periodEnd: input.period.end,
    payDate: input.period.payDate,
    closedBy: input.closedBy,
    slips,
    bridge,
  });
  const total = Math.round(slips.reduce((s, x) => s + x.netPay, 0) * 100) / 100;

  await logSystemEvent({
    level: saved.error ? "error" : "info",
    source: "hr.payroll-period",
    action: input.closedBy ? "closePeriodManual" : "closePeriodAuto",
    message: saved.error
      ? `ปิดงวด ${input.period.start}–${input.period.end} ไม่สำเร็จ: ${saved.error}`
      : saved.alreadyClosed
        ? `งวด ${input.period.start}–${input.period.end} ถูกปิดไปแล้ว (ข้าม)`
        : `ปิดงวด ${input.period.start}–${input.period.end} (ฉบับที่ ${saved.revision}) ${slips.length} คน รวม ${formatBaht(total)}`,
    organizationId: input.organizationId,
    storeId: input.storeId,
    actorUserId: input.closedBy,
    context: { periodStart: input.period.start, periodEnd: input.period.end, revision: saved.revision, count: slips.length },
  });
  if (saved.error) return { ok: false, error: saved.error, revision: saved.revision, total, count: slips.length };

  // ยอดหักเบิกเงินของงวดนี้ (แทนที่ของเดิม — ปิดซ้ำหลังเปิดงวดแก้ได้) · ส่วนที่หักไม่หมดยกไปงวดถัดไปเอง
  if (!saved.alreadyClosed) {
    const write = () =>
      replaceSalaryAdvanceDeductions({
        storeId: input.storeId,
        organizationId: input.organizationId,
        kind: "monthly",
        cycleStart: input.period.start,
        userIds: lines.map((l) => l.userId),
        items: lines.flatMap((l) => l.salaryAdvanceItems.map((i) => ({ advanceId: i.id, userId: l.userId, amount: i.amount }))),
      });
    let ded = await write();
    if (ded.error) ded = await write(); // ลองซ้ำหนึ่งครั้ง (เครือข่ายสะดุด)
    if (ded.error) {
      const message = `ปิดงวดแล้ว แต่บันทึกยอดหักเบิกเงินไม่สำเร็จ — กด "เปิดงวดแก้ไข" แล้วปิดงวดใหม่ ไม่งั้นงวดหน้าจะหักเบิกซ้ำ (${ded.error})`;
      await logSystemEvent({
        level: "error",
        source: "hr.salary-advance",
        action: "recordDeductions",
        message,
        organizationId: input.organizationId,
        storeId: input.storeId,
        context: { periodStart: input.period.start },
      });
      await pushPayrollNotification({
        organizationId: input.organizationId,
        storeId: input.storeId,
        userIds: await listStoreManagerUserIds(input.organizationId, input.storeId),
        kind: "advance_deduction_failed",
        dedupeKey: `${periodDedupeKey(input.period, bridge)}:r${saved.revision}`,
        title: "บันทึกยอดหักเบิกเงินไม่สำเร็จ",
        message: `งวด ${input.period.start} ถึง ${input.period.end} — เปิดงวดแก้ไขแล้วปิดใหม่ที่หน้าพนักงาน`,
      }).catch(() => undefined);
      return { ok: false, error: message, revision: saved.revision, total, count: slips.length };
    }
  }
  // อีกงานปิดไปก่อนแล้ว (cron กับคนกดพร้อมกัน) — ไม่แจ้งเตือนซ้ำ
  if (saved.alreadyClosed) return { ok: true, error: null, revision: saved.revision, total, count: slips.length };

  // แจ้งผู้จัดการ/เจ้าของ (R31) — เฉพาะเมื่อเปิดสวิตช์แจ้งเตือน
  if (result.access.settings.switches.payrollNotifications) {
    const managers = await listStoreManagerUserIds(input.organizationId, input.storeId);
    // ค่าอายุงานที่จะเพิ่มงวดหน้า
    let seniorityUp = 0;
    let seniorityUpAmount = 0;
    if (result.access.settings.switches.seniorityPay) {
      const nextStart = addDays(input.period.end, 1);
      for (const p of result.profiles) {
        if (!member(p.userId) || p.employmentType !== "permanent" || !p.seniorityStartDate) continue;
        const now = seniorityPayFor(fullMonthsBetween(p.seniorityStartDate, input.period.start), result.access.settings.seniorityTiers);
        const next = seniorityPayFor(fullMonthsBetween(p.seniorityStartDate, nextStart), result.access.settings.seniorityTiers);
        if (next > now) {
          seniorityUp += 1;
          seniorityUpAmount += next - now;
        }
      }
    }
    await pushPayrollNotification({
      organizationId: input.organizationId,
      storeId: input.storeId,
      userIds: managers,
      kind: "period_closed",
      dedupeKey: `${periodDedupeKey(input.period, bridge)}:r${saved.revision}`,
      title: "ปิดงวดเงินเดือนแล้ว",
      message:
        `งวด ${input.period.start} ถึง ${input.period.end} · ${slips.length} คน · รวม ${formatBaht(total)} · จ่าย ${input.period.payDate}` +
        (input.closedBy ? "" : " — ตรวจได้ก่อนพนักงานเห็นในวันจ่าย") +
        (seniorityUp ? ` · งวดหน้าค่าอายุงานเพิ่ม ${seniorityUp} คน รวม +${formatBaht(seniorityUpAmount)}` : ""),
    });
  }
  return { ok: true, error: null, revision: saved.revision, total, count: slips.length };
}
