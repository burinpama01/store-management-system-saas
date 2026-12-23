import "server-only";
import { unstable_cache } from "next/cache";
import { getStoreLocalDate } from "@/modules/attendance/date";
import { listBackdateRequests } from "@/modules/attendance/backdate-requests";
import { listLeaveRequests, type LeaveRequest } from "@/modules/attendance/leave-requests";
import { listSalaryAdvances } from "@/modules/hr/advanced/repository";
import { listStoreMemberships } from "@/modules/settings/repository";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { logSystemEvent } from "@/modules/system/event-log";
import { advanceToItem, backdateToItem, describeLeaveOverlap, describeLeaveWorked, leaveToItem, sortApprovalItems, type ApprovalItem } from "./items";

const DONE_LIMIT = 40;

export interface ApprovalScope {
  organizationId: string;
  storeId: string;
  timezone: string;
  viewerUserId: string;
  /** แพ็กเงินเดือนขั้นสูง + เปิดสวิตช์เบิกเงิน */
  advancesEnabled: boolean;
}

/** ชื่อพนักงาน: ชื่อในโปรไฟล์พนักงานก่อน ไม่มีค่อยใช้อีเมล */
async function loadNames(organizationId: string, storeId: string, userIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (userIds.length === 0) return names;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("employee_profiles").select("user_id, display_name").eq("store_id", storeId).in("user_id", userIds);
  if (error) {
    void logSystemEvent({
      level: "warn",
      source: "approvals",
      action: "loadApprovals.names",
      message: "โหลดชื่อพนักงานในหน้ารออนุมัติไม่สำเร็จ ใช้อีเมลแทน",
      organizationId,
      storeId,
      context: { error: error.message },
    });
  }
  for (const r of (data ?? []) as { user_id: string; display_name: string | null }[]) {
    if (r.display_name?.trim()) names.set(r.user_id, r.display_name.trim());
  }
  if (userIds.some((id) => !names.has(id))) {
    const members = await listStoreMemberships(organizationId, storeId);
    for (const m of members.data ?? []) if (!names.has(m.userId) && m.email) names.set(m.userId, m.email);
  }
  return names;
}

/** วันลาที่อนุมัติแล้วของทั้งสาขา ในช่วงที่ครอบคำขอลาที่ค้าง */
async function loadTeamLeaves(storeId: string, pending: LeaveRequest[]): Promise<{ userId: string; employeeName: string; date: string }[]> {
  if (pending.length === 0) return [];
  const from = pending.map((r) => r.dateFrom).sort()[0];
  const to = pending.map((r) => r.dateTo).sort().at(-1)!;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("payroll_adjustments")
    .select("user_id, employee_name, date")
    .eq("store_id", storeId)
    .eq("type", "leave")
    .gte("date", from)
    .lte("date", to);
  return (data ?? []).map((r) => ({ userId: r.user_id, employeeName: r.employee_name, date: r.date }));
}

/** เวลาเข้างานของคนที่ขอลา ในวันที่ขอลา (ถึงวันนี้) — ทุกสาขา เพราะพนักงานอาจลงเวลาที่สาขาอื่น */
async function loadWorkedOnLeaveDays(scope: ApprovalScope, pending: LeaveRequest[], today: string) {
  const started = pending.filter((r) => r.dateFrom <= today);
  if (started.length === 0) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("attendance_records")
    .select("user_id, date, clock_in_at, clock_out_at")
    .eq("organization_id", scope.organizationId)
    .in("user_id", [...new Set(started.map((r) => r.userId))])
    .gte("date", started.map((r) => r.dateFrom).sort()[0])
    .lte("date", today);
  if (error) {
    void logSystemEvent({
      level: "warn",
      source: "approvals",
      action: "loadApprovals.worked",
      message: "โหลดเวลาเข้างานของคนที่ขอลาไม่สำเร็จ",
      organizationId: scope.organizationId,
      storeId: scope.storeId,
      actorUserId: scope.viewerUserId,
      context: { error: error.message },
    });
  }
  return (data ?? []).map((r) => ({ userId: r.user_id, date: r.date, clockInAt: r.clock_in_at, clockOutAt: r.clock_out_at }));
}

/** คำขอทุกเรื่องของพนักงานคนเดียว (หน้า "ขอลา" ของพนักงาน) — ล่าสุดก่อน */
export async function loadMyRequests(scope: ApprovalScope): Promise<ApprovalItem[]> {
  const mine = { storeId: scope.storeId, userId: scope.viewerUserId, limit: 20 };
  const [leaves, backdates, advances] = await Promise.all([
    listLeaveRequests(mine),
    listBackdateRequests({ storeIds: [scope.storeId], userId: scope.viewerUserId, limit: 20 }),
    scope.advancesEnabled ? listSalaryAdvances(scope.storeId, { userId: scope.viewerUserId, limit: 20 }).catch(() => []) : Promise.resolve([]),
  ]);
  return [
    ...leaves.data.map((r) => leaveToItem(r, scope.viewerUserId, scope.timezone)),
    ...backdates.data.map((r) => backdateToItem(r, scope.viewerUserId, scope.timezone)),
    ...advances.map((a) => advanceToItem(a, "", scope.viewerUserId, scope.timezone)),
  ]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 20);
}

export async function loadApprovals(scope: ApprovalScope): Promise<{ pending: ApprovalItem[]; done: ApprovalItem[]; errors: string[] }> {
  const errors: string[] = [];
  const [backPending, backAll, leavePending, leaveAll, advances] = await Promise.all([
    listBackdateRequests({ storeIds: [scope.storeId], status: "pending", limit: 100 }),
    listBackdateRequests({ storeIds: [scope.storeId], limit: DONE_LIMIT + 100 }),
    listLeaveRequests({ storeId: scope.storeId, status: "pending", limit: 100 }),
    listLeaveRequests({ storeId: scope.storeId, limit: DONE_LIMIT + 100 }),
    scope.advancesEnabled
      ? listSalaryAdvances(scope.storeId, { limit: 150 }).catch((e: unknown) => {
          errors.push("โหลดคำขอเบิกเงินไม่สำเร็จ");
          void logSystemEvent({
            level: "error",
            source: "approvals",
            action: "loadApprovals.advances",
            message: "โหลดคำขอเบิกเงินในหน้ารออนุมัติไม่สำเร็จ",
            organizationId: scope.organizationId,
            storeId: scope.storeId,
            actorUserId: scope.viewerUserId,
            context: { error: e instanceof Error ? e.message : String(e) },
          });
          return [];
        })
      : Promise.resolve([]),
  ]);
  if (backPending.error || backAll.error) errors.push("โหลดคำขอลงเวลาย้อนหลังไม่สำเร็จ");
  if (leavePending.error || leaveAll.error) errors.push("โหลดคำขอลาไม่สำเร็จ");

  const today = getStoreLocalDate(scope.timezone);
  const [names, teamLeaves, worked] = await Promise.all([
    loadNames(scope.organizationId, scope.storeId, [...new Set(advances.map((a) => a.userId))]),
    loadTeamLeaves(scope.storeId, leavePending.data),
    loadWorkedOnLeaveDays(scope, leavePending.data, today),
  ]);
  const leaves = new Map([...leaveAll.data, ...leavePending.data].map((r) => [r.id, r]));
  const backdates = new Map([...backAll.data, ...backPending.data].map((r) => [r.id, r]));
  const items: ApprovalItem[] = [
    ...[...backdates.values()].map((r) => backdateToItem(r, scope.viewerUserId, scope.timezone)),
    ...[...leaves.values()].map((r) =>
      r.status === "pending"
        ? leaveToItem(
            r,
            scope.viewerUserId,
            scope.timezone,
            describeLeaveOverlap(r, teamLeaves, leavePending.data),
            describeLeaveWorked(r, worked, today, scope.timezone),
          )
        : leaveToItem(r, scope.viewerUserId, scope.timezone),
    ),
    ...advances.map((a) => advanceToItem(a, names.get(a.userId) ?? "พนักงาน", scope.viewerUserId, scope.timezone)),
  ];
  return {
    pending: sortApprovalItems(items.filter((i) => i.state === "pending"), "pending"),
    // ยกเลิกเอง = พนักงานถอนคำขอ ไม่ใช่สิ่งที่ผู้อนุมัติทำ — ไม่แสดง
    done: sortApprovalItems(items.filter((i) => i.state === "approved" || i.state === "rejected"), "done").slice(0, DONE_LIMIT),
    errors,
  };
}

/** คำขอลงเวลาย้อนหลังที่อยู่ในสาขานี้ (null = ไม่พบหรือเป็นของสาขาอื่น) */
export async function getBackdateRequestInStore(storeId: string, id: string): Promise<{ userId: string; status: string } | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("attendance_backdate_requests")
    .select("user_id, status")
    .eq("store_id", storeId)
    .eq("id", id)
    .maybeSingle();
  return data ? { userId: data.user_id, status: data.status } : null;
}

/** คำขอลาที่อยู่ในสาขานี้ (null = ไม่พบหรือเป็นของสาขาอื่น) */
export async function getLeaveRequestInStore(storeId: string, id: string): Promise<{ userId: string; status: string } | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("leave_requests").select("user_id, status").eq("store_id", storeId).eq("id", id).maybeSingle();
  return data ? { userId: data.user_id, status: data.status } : null;
}

export function pendingApprovalsTag(storeId: string): string {
  return `pending-approvals:${storeId}`;
}

/**
 * ตัวเลขค้างบนเมนู — นับอย่างเดียว ไม่ดึงแถว · แคช 60 วิ ต่อสาขา (layout render ทุกหน้า)
 * storeId มาจาก ctx ที่ตรวจสิทธิ์แล้ว จึงนับด้วย service client ได้ · ล้มเหลว = 0 (เมนูยังใช้ได้)
 */
export async function countPendingApprovals(storeId: string, advancesEnabled: boolean): Promise<number> {
  try {
    return await unstable_cache(
      async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ตารางเงินเดือนขั้นสูงยังไม่อยู่ใน database.types
        const db: any = await createSupabaseServiceClient();
        const count = (table: string) =>
          db.from(table).select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "pending");
        const [b, l, a] = await Promise.all([
          count("attendance_backdate_requests"),
          count("leave_requests"),
          advancesEnabled ? count("salary_advances") : Promise.resolve({ count: 0 }),
        ]);
        return (b.count ?? 0) + (l.count ?? 0) + (a.count ?? 0);
      },
      ["pending-approvals", storeId, advancesEnabled ? "adv" : "noadv"],
      { revalidate: 60, tags: [pendingApprovalsTag(storeId)] },
    )();
  } catch {
    return 0;
  }
}
