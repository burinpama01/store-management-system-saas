import { getUserStores } from "@/modules/auth/session";
import { countBackdateRequestsInMonth, listBackdateRequests } from "./backdate-requests";
import { computeDayStatuses, employmentWindow } from "./calendar";
import { getStoreLocalDate } from "./date";
import { loadAttendanceGpsPolicy } from "./gps-policy-loader";
import {
  getActiveRecordToday,
  listAttendanceRecords,
  listStoreHolidays,
  nextMonthStart,
} from "./repository";
import { getStoreHrSettings, listEmployeeProfiles, listLeaveDatesForUser } from "@/modules/hr/repository";
import { makeIsWorkDate } from "@/modules/hr/working-days";
import type { NativeAttendanceView } from "@/modules/native-pos/parity-contracts";

/** หน้าลงเวลาส่วนตัว (ของฉัน) สำหรับแอปมือถือ — คัดจากส่วน "ของฉัน" ของหน้า /attendance ให้ตรงกติกาเดียวกัน */
export type MyAttendanceView = NativeAttendanceView;

export function storeClock(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}

export async function loadMyAttendanceView(input: {
  userId: string;
  organizationId: string;
  storeId: string;
  timezone: string;
}): Promise<MyAttendanceView> {
  const { userId, organizationId, storeId, timezone } = input;
  const today = getStoreLocalDate(timezone);
  const month = today.slice(0, 7);
  const monthStart = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const monthEnd = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  // ย้อนหลัง 35 วันเท่าหน้าเว็บ — ครอบเดือนก่อนช่วงต้นเดือน
  const lookbackFrom = new Date(Date.parse(today) - 35 * 86_400_000).toISOString().slice(0, 10);

  const [active, policy, hrSettings, used, monthRes, recentRes, requestsRes, holidaysRes, profilesRes, leaveDates, userStores] =
    await Promise.all([
      getActiveRecordToday(userId, organizationId, today),
      loadAttendanceGpsPolicy(storeId, organizationId),
      getStoreHrSettings(storeId, organizationId),
      countBackdateRequestsInMonth(userId, storeId, monthStart, nextMonthStart(today)),
      listAttendanceRecords(organizationId, storeId, monthStart, today, userId),
      listAttendanceRecords(organizationId, storeId, lookbackFrom, today, userId),
      listBackdateRequests({ storeIds: [storeId], userId, sinceDate: lookbackFrom, limit: 10 }),
      listStoreHolidays(storeId, monthStart, monthEnd),
      listEmployeeProfiles(storeId),
      listLeaveDatesForUser(storeId, userId, monthStart, monthEnd),
      getUserStores(),
    ]);

  const requests = requestsRes.data;
  const pendingRecordIds = new Set(
    requests.filter((r) => r.status === "pending" && r.attendanceRecordId).map((r) => r.attendanceRecordId as string),
  );
  const openRecords = (recentRes.data ?? [])
    .filter((r) => !r.clockOutAt && r.date < today && !pendingRecordIds.has(r.id))
    .map((r) => ({ id: r.id, date: r.date, clockInAt: r.clockInAt, clockInTime: storeClock(r.clockInAt, timezone) }));

  const monthRecords = monthRes.data ?? [];
  const ownProfile = (profilesRes.data ?? []).find((p) => p.userId === userId) ?? null;
  const storeWorkingDays = hrSettings.workingDays?.length ? hrSettings.workingDays : [0, 1, 2, 3, 4, 5, 6];
  const memberships = userStores.memberships.filter((ms) => ms.organization_id === organizationId);
  const membership = memberships.find((ms) => ms.store_id === storeId) ?? memberships.find((ms) => ms.store_id === null) ?? null;
  const window = employmentWindow(ownProfile, membership?.joined_at ?? null, timezone);
  const statuses = computeDayStatuses({
    month,
    today,
    timezone,
    records: monthRecords,
    profile: {
      expectedStartTime: ownProfile?.expectedStartTime,
      lateGraceMinutes: ownProfile?.lateGraceMinutes ?? 0,
      workingDays: ownProfile?.workingDays?.length ? ownProfile.workingDays : storeWorkingDays,
      isWorkDate: makeIsWorkDate(ownProfile, hrSettings),
    },
    holidays: new Set((holidaysRes.data ?? []).map((h) => h.date)),
    leaveDates: new Set(leaveDates),
    halfDayMaxHours: hrSettings.halfDayMaxHours,
    employedFrom: window.from,
    employedTo: window.to,
  });
  const days: NativeAttendanceView["days"] = {};
  // working/not_yet เป็นสถานะของวันนี้ที่แอปรุ่นที่แจกไปแล้วไม่รู้จัก — ไม่ส่ง (การ์ดด้านบนของแอปบอกสถานะวันนี้อยู่แล้ว)
  for (const [date, status] of statuses) {
    if (status === "off" || status === "working" || status === "not_yet") continue;
    days[date] = status;
  }

  return {
    today,
    month,
    timezone,
    active: active
      ? { id: active.id, clockInAt: active.clockInAt, clockInTime: storeClock(active.clockInAt, timezone), otherBranch: active.storeId !== storeId }
      : null,
    todayShifts: monthRecords
      .filter((r) => r.date === today)
      .sort((a, b) => a.clockInAt.localeCompare(b.clockInAt))
      .map((r) => ({ in: storeClock(r.clockInAt, timezone), out: r.clockOutAt ? storeClock(r.clockOutAt, timezone) : null })),
    gps: {
      required: policy.gpsEnabled,
      center: policy.center ?? null,
      radiusM: policy.radiusMeters ?? null,
    },
    days,
    backdate: { rights: hrSettings.backdatedRightsPerMonth, used },
    openRecords,
    requests: requests.slice(0, 5).map((r) => ({
      id: r.id,
      date: r.date,
      inTime: storeClock(r.clockInAt, timezone),
      outTime: storeClock(r.clockOutAt, timezone),
      status: r.status,
      forgotOut: !!r.attendanceRecordId,
    })),
  };
}
