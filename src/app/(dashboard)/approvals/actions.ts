"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { requirePermission } from "@/modules/auth/guards";
import { getCurrentUser, getUserStores, resolveCurrentStore } from "@/modules/auth/session";
import { getAdvancedPayrollAccess } from "@/modules/hr/advanced/store-payroll";
import { getSalaryAdvance } from "@/modules/hr/advanced/repository";
import { getAdvanceAvailability } from "@/modules/hr/advanced/salary-advance-service";
import { getBackdateRequestInStore, pendingApprovalsTag } from "@/modules/approvals/load";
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

/**
 * ปุ่มปฏิเสธ/ยืนยันของหน้ารออนุมัติ — ส่งต่อให้ตัวอนุมัติเดิมของแต่ละเรื่อง
 * (สิทธิ์ เพดานเงิน เงินในลิ้นชัก กันกดซ้ำ log และแจ้งเตือนพนักงาน อยู่ในตัวเดิมครบแล้ว)
 */
export async function decideApprovalAction(
  kind: "backdate" | "advance",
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
