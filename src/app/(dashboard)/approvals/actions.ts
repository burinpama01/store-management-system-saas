"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { requirePermission } from "@/modules/auth/guards";
import { getCurrentUser, getUserStores, resolveCurrentStore } from "@/modules/auth/session";
import { getAdvancedPayrollAccess } from "@/modules/hr/advanced/store-payroll";
import { getSalaryAdvance } from "@/modules/hr/advanced/repository";
import { getAdvanceAvailability } from "@/modules/hr/advanced/salary-advance-service";
import { decideLeaveRequest, getLeaveImageUrl } from "@/modules/attendance/leave-requests";
import { pushPayrollNotification } from "@/modules/hr/advanced/notify";
import { logSystemEvent } from "@/modules/system/event-log";
import { LEAVE_TYPE_LABEL } from "@/modules/approvals/items";
import { getBackdateRequestInStore, getLeaveRequestInStore, pendingApprovalsTag } from "@/modules/approvals/load";
import { decideBackdateRequestAction } from "../attendance/actions";
import { approveSalaryAdvanceAction, rejectSalaryAdvanceAction } from "../staff/advance-actions";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function managerContext() {
  await requirePermission("attendance.manage");
  const user = await getCurrentUser();
  if (!user) throw new Error("ไม่มีสิทธิ์เข้าถึง");
  const { organizations, stores, memberships } = await getUserStores();
  const ctx = await resolveCurrentStore(stores, organizations, memberships, user.id);
  if (!ctx) throw new Error("ไม่พบข้อมูลร้านค้า");
  return { user, ctx };
}

/** ลา: RPC เพิ่มวันลาให้ครบทุกวันในคราวเดียว → log + แจ้งพนักงาน (ไม่ใส่เหตุผลการลาในแจ้งเตือน) */
async function decideLeave(
  user: { id: string },
  ctx: { organizationId: string; storeId: string },
  id: string,
  decision: "approve" | "reject",
  note: string,
): Promise<{ error: string | null }> {
  const r = await decideLeaveRequest({ requestId: id, action: decision, note: note || null });
  await logSystemEvent({
    level: r.error ? "warn" : "info",
    source: "attendance.leave",
    action: `decideLeave.${decision}`,
    message: r.error ? "ดำเนินการคำขอลาไม่สำเร็จ" : decision === "approve" ? "อนุมัติคำขอลา" : "ปฏิเสธคำขอลา",
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorUserId: user.id,
    context: { requestId: id, employeeUserId: r.data?.userId ?? null, dateFrom: r.data?.dateFrom ?? null, dateTo: r.data?.dateTo ?? null, error: r.rawError ?? r.error },
  });
  if (r.error || !r.data) return { error: r.error ?? "ดำเนินการไม่สำเร็จ" };
  const label = LEAVE_TYPE_LABEL[r.data.leaveType];
  const range = r.data.dateFrom === r.data.dateTo ? r.data.dateFrom : `${r.data.dateFrom} ถึง ${r.data.dateTo}`;
  await pushPayrollNotification({
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    userIds: [r.data.userId],
    kind: decision === "approve" ? "leave_approved" : "leave_rejected",
    dedupeKey: id,
    title: decision === "approve" ? `อนุมัติ${label}แล้ว` : `คำขอ${label}ไม่ได้รับอนุมัติ`,
    message: `${range}${decision === "reject" && note ? ` · ${note}` : ""}`,
  }).catch(() => undefined);
  for (const path of ["/attendance", "/staff", "/payslip", "/my-leave"]) revalidatePath(path, "page");
  return { error: null };
}

/**
 * ปุ่มปฏิเสธ/ยืนยันของหน้ารออนุมัติ — ส่งต่อให้ตัวอนุมัติเดิมของแต่ละเรื่อง
 * (สิทธิ์ เพดานเงิน เงินในลิ้นชัก กันกดซ้ำ log และแจ้งเตือนพนักงาน อยู่ในตัวเดิมครบแล้ว)
 */
export async function decideApprovalAction(
  kind: "backdate" | "advance" | "leave",
  id: string,
  decision: "approve" | "reject",
  note?: string,
): Promise<{ error: string | null }> {
  try {
    if (!UUID_RE.test(id)) return { error: "คำขอไม่ถูกต้อง" };
    if (decision !== "approve" && decision !== "reject") return { error: "คำสั่งไม่ถูกต้อง" };
    const cleanNote = (note ?? "").trim().slice(0, 200);
    const { user, ctx } = await managerContext();
    let result: { error: string | null };
    if (kind === "backdate") {
      // ตรวจซ้ำก่อนถึง RPC: ต้องเป็นคำขอของสาขาที่เลือกอยู่ และไม่ใช่ของตัวเอง
      const req = await getBackdateRequestInStore(ctx.storeId, id);
      if (!req) return { error: "ไม่พบคำขอในสาขานี้" };
      if (decision === "approve" && req.userId === user.id) return { error: "อนุมัติคำขอลงเวลาของตัวเองไม่ได้ ให้ผู้อนุมัติคนอื่นกด" };
      result = await decideBackdateRequestAction(id, decision, cleanNote || undefined);
    } else if (kind === "advance") {
      const adv = await getSalaryAdvance(ctx.storeId, id);
      if (!adv) return { error: "ไม่พบคำขอ" };
      if (decision === "approve" && adv.userId === user.id) return { error: "อนุมัติคำขอเบิกเงินของตัวเองไม่ได้ ให้ผู้อนุมัติคนอื่นกด" };
      const fd = new FormData();
      fd.set("id", id);
      if (cleanNote) fd.set("note", cleanNote);
      result = decision === "approve" ? await approveSalaryAdvanceAction(fd) : await rejectSalaryAdvanceAction(fd);
    } else if (kind === "leave") {
      const req = await getLeaveRequestInStore(ctx.storeId, id);
      if (!req) return { error: "ไม่พบคำขอในสาขานี้" };
      if (req.userId === user.id) return { error: "อนุมัติหรือปฏิเสธคำขอลาของตัวเองไม่ได้ ให้ผู้อนุมัติคนอื่นกด" };
      result = await decideLeave(user, ctx, id, decision, cleanNote);
    } else {
      return { error: "ประเภทคำขอไม่ถูกต้อง" };
    }
    revalidatePath("/approvals", "page");
    revalidateTag(pendingApprovalsTag(ctx.storeId), { expire: 0 });
    return result;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

/** เบิกได้สูงสุดตอนนี้ของพนักงานคนนั้น (ไม่นับคำขอนี้) — แสดงในหน้ารายละเอียดก่อนกดยืนยัน */
export async function getAdvanceCapAction(id: string): Promise<{ available: number | null; cashShort: boolean; error: string | null }> {
  try {
    if (!UUID_RE.test(id)) return { available: null, cashShort: false, error: "คำขอไม่ถูกต้อง" };
    const { ctx } = await managerContext();
    const access = await getAdvancedPayrollAccess(ctx.organizationId, ctx.storeId);
    if (!access.entitled || !access.settings.switches.salaryAdvance) return { available: null, cashShort: false, error: null };
    const adv = await getSalaryAdvance(ctx.storeId, id);
    if (!adv || adv.status !== "pending") return { available: null, cashShort: false, error: null };
    const av = await getAdvanceAvailability({ organizationId: ctx.organizationId, storeId: ctx.storeId, userId: adv.userId, excludeAdvanceId: id });
    const cashShort = (adv.payMethod ?? "cash") === "cash" && adv.requestedAmount > av.cashOnHand;
    return { available: av.cap.available, cashShort, error: null };
  } catch (e) {
    return { available: null, cashShort: false, error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

/** ลิงก์ชั่วคราวของรูปที่แนบคำขอลา (5 นาที) */
export async function getLeaveImageAction(id: string): Promise<{ url: string | null; error: string | null }> {
  try {
    if (!UUID_RE.test(id)) return { url: null, error: "คำขอไม่ถูกต้อง" };
    const { ctx } = await managerContext();
    const url = await getLeaveImageUrl(ctx.storeId, id);
    return url ? { url, error: null } : { url: null, error: "เปิดรูปไม่ได้" };
  } catch (e) {
    return { url: null, error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}
