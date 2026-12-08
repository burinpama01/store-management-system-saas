"use server";

/**
 * สลับวันหยุดเฉพาะสัปดาห์ (แผน v2 ส่วน B · S1)
 * ผู้จัดการขึ้นไป (attendance.manage) บันทึกให้พนักงาน — ไม่แตะตารางประจำ
 * 1 การสลับ = 2 แถวใน employee_day_overrides (insert เดียว สำเร็จทั้งคู่หรือไม่สำเร็จทั้งคู่)
 */
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/modules/auth/guards";
import { getCurrentUser, getUserStores, resolveCurrentStore } from "@/modules/auth/session";
import { getStoreLocalDate } from "@/modules/attendance/date";
import { listStoreHolidays } from "@/modules/attendance/repository";
import { listEmployeeProfiles } from "@/modules/hr/repository";
import { getAdvancedPayrollSettings } from "@/modules/hr/advanced/repository";
import { weekContaining } from "@/modules/hr/advanced/weekly";
import { pushPayrollNotification } from "@/modules/hr/advanced/notify";
import { deleteDaySwap, getDaySwap, insertDaySwap, listClosedPayrollRanges } from "@/modules/hr/working-days-repository";
import { profileWorkingDaysOn, validateSwap } from "@/modules/hr/working-days";
import { logSystemEvent } from "@/modules/system/event-log";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function getStoreContext() {
  const user = await getCurrentUser();
  if (!user) throw new Error("ไม่มีสิทธิ์เข้าถึง");
  const { organizations, stores, memberships } = await getUserStores();
  const ctx = await resolveCurrentStore(stores, organizations, memberships);
  if (!ctx) throw new Error("ไม่พบข้อมูลร้านค้า");
  return { user, ctx };
}

function thaiDate(d: string): string {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("th-TH", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

const inRanges = (date: string, ranges: { start: string; end: string }[]) =>
  ranges.some((r) => date >= r.start && date <= r.end);

export async function swapDayOffAction(formData: FormData): Promise<{ error: string | null }> {
  let logCtx: { organizationId?: string; storeId?: string; actorUserId?: string } = {};
  try {
    await requirePermission("attendance.manage");
    const { user, ctx } = await getStoreContext();
    logCtx = { organizationId: ctx.organizationId, storeId: ctx.storeId, actorUserId: user.id };

    const userId = String(formData.get("userId") ?? "");
    const workDate = String(formData.get("workDate") ?? "");
    const offDate = String(formData.get("offDate") ?? "");
    const note = String(formData.get("note") ?? "").slice(0, 200);
    if (!UUID_RE.test(userId)) return { error: "พนักงานไม่ถูกต้อง" };
    if (!DATE_RE.test(workDate) || !DATE_RE.test(offDate)) return { error: "เลือกวันให้ครบทั้งสองวัน" };

    const profiles = (await listEmployeeProfiles(ctx.storeId)).data ?? [];
    const profile = profiles.find((p) => p.userId === userId);
    if (!profile) return { error: "ยังไม่ได้ตั้งข้อมูลเงินเดือน/วันทำงานของพนักงานคนนี้" };

    const settings = await getAdvancedPayrollSettings(ctx.storeId);
    const week = weekContaining(workDate, settings.weeklyStartDay);
    const [holidaysRes, closed] = await Promise.all([
      listStoreHolidays(ctx.storeId, week.start, week.end),
      listClosedPayrollRanges(ctx.storeId, week.start, week.end, userId),
    ]);
    if (holidaysRes.error) return { error: "อ่านวันหยุดร้านไม่สำเร็จ ลองใหม่อีกครั้ง" };
    if (closed.error) return { error: "ตรวจงวดเงินเดือนไม่สำเร็จ ลองใหม่อีกครั้ง" };

    const invalid = validateSwap({
      workDate,
      offDate,
      ownDaysOn: (d) => profileWorkingDaysOn(profile, d),
      week,
      holidays: new Set((holidaysRes.data ?? []).map((h) => h.date)),
      existing: profile.dayOverrides ?? {},
      isClosedDate: (d) => inRanges(d, closed.data),
      employedFrom: profile.seniorityStartDate ?? null,
      employedTo: profile.employmentEndDate ?? null,
    });
    if (invalid) return { error: invalid };

    const saved = await insertDaySwap({
      storeId: ctx.storeId,
      organizationId: ctx.organizationId,
      userId,
      workDate,
      offDate,
      note,
      actorUserId: user.id,
    });
    if (saved.error) {
      if (saved.conflict) return { error: "วันนี้ถูกสลับไว้แล้ว รีเฟรชหน้าแล้วลองใหม่" };
      await logSystemEvent({
        level: "error",
        source: "hr.day-swap",
        action: "swapDayOff",
        message: `บันทึกการสลับวันหยุดไม่สำเร็จ: ${saved.error}`,
        ...logCtx,
        context: { userId, workDate, offDate },
      });
      return { error: "บันทึกการสลับไม่สำเร็จ ลองใหม่อีกครั้ง" };
    }

    await logSystemEvent({
      level: "info",
      source: "hr.day-swap",
      action: "swapDayOff",
      message: `สลับวันหยุด: ทำงาน ${workDate} · หยุด ${offDate}`,
      ...logCtx,
      context: { userId, workDate, offDate, swapGroup: saved.swapGroup, note: note || null },
    });
    // แจ้งพนักงาน (คนลาออกถูกตัดใน pushPayrollNotification) — ส่งไม่ได้ไม่ทำให้การสลับล้ม
    await pushPayrollNotification({
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      userIds: [userId],
      kind: "day_swap_created",
      dedupeKey: null,
      title: "วันหยุดของคุณสัปดาห์นี้เปลี่ยน",
      message: `มาทำงาน ${thaiDate(workDate)} และหยุด ${thaiDate(offDate)} แทน`,
    }).catch(async (e) => {
      await logSystemEvent({
        level: "warn",
        source: "hr.day-swap",
        action: "swapDayOff.notify",
        message: `แจ้งเตือนการสลับวันหยุดไม่สำเร็จ: ${e instanceof Error ? e.message : String(e)}`,
        ...logCtx,
      }).catch(() => undefined);
    });

    revalidatePath("/attendance", "page");
    revalidatePath("/staff", "page");
    return { error: null };
  } catch (e) {
    await logSystemEvent({
      level: "error",
      source: "hr.day-swap",
      action: "swapDayOff",
      message: e instanceof Error ? e.message : String(e),
      ...logCtx,
    }).catch(() => undefined);
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

export async function cancelDaySwapAction(formData: FormData): Promise<{ error: string | null }> {
  let logCtx: { organizationId?: string; storeId?: string; actorUserId?: string } = {};
  try {
    await requirePermission("attendance.manage");
    const { user, ctx } = await getStoreContext();
    logCtx = { organizationId: ctx.organizationId, storeId: ctx.storeId, actorUserId: user.id };

    const swapGroup = String(formData.get("swapGroup") ?? "");
    if (!UUID_RE.test(swapGroup)) return { error: "รายการไม่ถูกต้อง" };
    const existing = await getDaySwap(ctx.storeId, swapGroup);
    if (existing.error) return { error: "อ่านการสลับไม่สำเร็จ ลองใหม่อีกครั้ง" };
    if (existing.data.length === 0) return { error: "ไม่พบการสลับนี้ (อาจถูกยกเลิกไปแล้ว)" };

    const dates = existing.data.map((r) => r.date).sort();
    const closed = await listClosedPayrollRanges(ctx.storeId, dates[0], dates[dates.length - 1], existing.data[0].userId);
    if (closed.error) return { error: "ตรวจงวดเงินเดือนไม่สำเร็จ ลองใหม่อีกครั้ง" };
    if (dates.some((d) => inRanges(d, closed.data))) return { error: "การสลับนี้อยู่ในงวดเงินเดือนที่ปิดแล้ว ยกเลิกไม่ได้" };

    const removed = await deleteDaySwap(ctx.storeId, swapGroup);
    if (removed.error) {
      await logSystemEvent({
        level: "error",
        source: "hr.day-swap",
        action: "cancelDaySwap",
        message: `ยกเลิกการสลับวันหยุดไม่สำเร็จ: ${removed.error}`,
        ...logCtx,
        context: { swapGroup },
      });
      return { error: "ยกเลิกไม่สำเร็จ ลองใหม่อีกครั้ง" };
    }
    const userId = existing.data[0].userId;
    const work = existing.data.find((r) => r.kind === "work")?.date;
    const off = existing.data.find((r) => r.kind === "off")?.date;
    await logSystemEvent({
      level: "info",
      source: "hr.day-swap",
      action: "cancelDaySwap",
      message: `ยกเลิกการสลับวันหยุด (ทำงาน ${work ?? "-"} · หยุด ${off ?? "-"})`,
      ...logCtx,
      context: { userId, swapGroup, workDate: work ?? null, offDate: off ?? null },
    });
    const today = getStoreLocalDate(ctx.storeTimezone);
    if (dates[dates.length - 1] >= today) {
      await pushPayrollNotification({
        organizationId: ctx.organizationId,
        storeId: ctx.storeId,
        userIds: [userId],
        kind: "day_swap_cancelled",
        dedupeKey: null,
        title: "ยกเลิกการสลับวันหยุด",
        message: `กลับไปใช้วันหยุดประจำ${work && off ? ` (${thaiDate(work)} หยุด · ${thaiDate(off)} ทำงาน)` : ""}`,
      }).catch(() => undefined);
    }

    revalidatePath("/attendance", "page");
    revalidatePath("/staff", "page");
    return { error: null };
  } catch (e) {
    await logSystemEvent({
      level: "error",
      source: "hr.day-swap",
      action: "cancelDaySwap",
      message: e instanceof Error ? e.message : String(e),
      ...logCtx,
    }).catch(() => undefined);
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}
