"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import sharp from "sharp";
import { requirePermission, getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { decideLeaveRequest, LEAVE_EVIDENCE_BUCKET, submitLeaveRequest } from "@/modules/attendance/leave-requests";
import { LEAVE_TYPE_LABEL, type LeaveType } from "@/modules/approvals/items";
import { pendingApprovalsTag } from "@/modules/approvals/load";
import { notifyOwnerSafely } from "@/modules/notifications/dispatcher";
import { logSystemEvent } from "@/modules/system/event-log";
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

const validDate = (s: string) => DATE_RE.test(s) && !Number.isNaN(Date.parse(s));

function refresh(storeId: string) {
  revalidatePath("/my-leave", "page");
  revalidatePath("/approvals", "page");
  revalidateTag(pendingApprovalsTag(storeId), { expire: 0 });
}

/** พนักงานส่งคำขอลา — กติกาวันที่/วันทับ/งวดปิด ตรวจใน RPC request_leave */
export async function requestLeaveAction(formData: FormData): Promise<{ error: string | null }> {
  try {
    await requirePermission("attendance.clock");
    const { user, ctx } = await getResolvedCurrentPermissions();
    const leaveType = String(formData.get("leaveType") ?? "");
    const dateFrom = String(formData.get("dateFrom") ?? "");
    const dateTo = String(formData.get("dateTo") ?? "");
    const reason = String(formData.get("reason") ?? "").trim().slice(0, 200);
    if (!Object.hasOwn(LEAVE_TYPE_LABEL, leaveType)) return { error: "เลือกประเภทการลา" };
    if (!validDate(dateFrom) || !validDate(dateTo)) return { error: "เลือกวันที่ลาให้ครบ" };
    if (dateTo < dateFrom) return { error: "วันสุดท้ายต้องไม่ก่อนวันแรก" };

    const service = await createSupabaseServiceClient();
    let imagePath: string | null = null;
    const file = formData.get("image");
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_UPLOAD_BYTES) return { error: "ไฟล์รูปใหญ่เกินไป" };
      let jpeg: Buffer;
      try {
        // เข้ารหัสใหม่เสมอ: รับเฉพาะรูปจริง และตัดพิกัด/ข้อมูลกล้องที่ติดมากับรูปออก
        jpeg = await sharp(Buffer.from(await file.arrayBuffer()))
          .rotate()
          .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 82 })
          .toBuffer();
      } catch {
        return { error: "อ่านไฟล์รูปไม่ได้" };
      }
      imagePath = `${ctx.organizationId}/${ctx.storeId}/${user.id}/${randomUUID()}.jpg`;
      const upload = await service.storage.from(LEAVE_EVIDENCE_BUCKET).upload(imagePath, jpeg, { contentType: "image/jpeg", upsert: false });
      if (upload.error) {
        await logSystemEvent({
          level: "error",
          source: "attendance.leave",
          action: "requestLeave.upload",
          message: `อัปโหลดรูปแนบคำขอลาไม่สำเร็จ: ${upload.error.message}`,
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorUserId: user.id,
        });
        return { error: "อัปโหลดรูปไม่สำเร็จ ลองใหม่อีกครั้ง" };
      }
    }

    const result = await submitLeaveRequest({ storeId: ctx.storeId, leaveType, dateFrom, dateTo, reason: reason || null, imagePath });
    // ไม่มีคำขออ้างถึงรูปที่เพิ่งอัปโหลด = เอาออก ไม่ทิ้งเอกสารสุขภาพค้างไว้
    if (result.error && imagePath) await service.storage.from(LEAVE_EVIDENCE_BUCKET).remove([imagePath]).catch(() => undefined);
    await logSystemEvent({
      level: result.error ? "warn" : "info",
      source: "attendance.leave",
      action: "requestLeave",
      message: result.error ? "ส่งคำขอลาไม่สำเร็จ" : "ส่งคำขอลา",
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      actorUserId: user.id,
      context: { requestId: result.id, leaveType, dateFrom, dateTo, hasImage: imagePath !== null, error: result.rawError ?? result.error },
    });
    if (result.error) return { error: result.error };

    const requester = (user.email ?? user.id).slice(0, 100);
    notifyOwnerSafely({
      type: "approval",
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      title: "คำขออนุมัติใหม่",
      message: `${requester} ขอ${LEAVE_TYPE_LABEL[leaveType as LeaveType]} ${dateFrom === dateTo ? dateFrom : `${dateFrom} ถึง ${dateTo}`} — รออนุมัติที่เมนูรออนุมัติ`,
      metadata: { employeeName: requester, date: dateFrom, kind: "leave", requestId: result.id },
    });
    refresh(ctx.storeId);
    return { error: null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

/** ยกเลิกคำขอลาของตัวเองที่ยังรออนุมัติ */
export async function cancelLeaveAction(id: string): Promise<{ error: string | null }> {
  try {
    await requirePermission("attendance.clock");
    const { user, ctx } = await getResolvedCurrentPermissions();
    if (!UUID_RE.test(id)) return { error: "คำขอไม่ถูกต้อง" };
    const r = await decideLeaveRequest({ requestId: id, action: "cancel", note: null });
    await logSystemEvent({
      level: r.error ? "warn" : "info",
      source: "attendance.leave",
      action: "cancelLeave",
      message: r.error ? "ยกเลิกคำขอลาไม่สำเร็จ" : "ยกเลิกคำขอลา",
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      actorUserId: user.id,
      context: { requestId: id, error: r.rawError ?? r.error },
    });
    if (r.error) return { error: r.error };
    refresh(ctx.storeId);
    return { error: null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}
