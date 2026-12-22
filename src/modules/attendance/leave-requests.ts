import "server-only";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import type { Database } from "@/server/integrations/supabase/database.types";

type Row = Database["public"]["Tables"]["leave_requests"]["Row"];

export const LEAVE_EVIDENCE_BUCKET = "leave-evidence";
const SIGNED_URL_SECONDS = 300;

export interface LeaveRequest {
  id: string;
  storeId: string;
  userId: string;
  employeeName: string;
  leaveType: Row["leave_type"];
  dateFrom: string;
  dateTo: string;
  reason: string | null;
  hasImage: boolean;
  status: Row["status"];
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
}

function mapRow(row: Row): LeaveRequest {
  return {
    id: row.id,
    storeId: row.store_id,
    userId: row.user_id,
    employeeName: row.employee_name,
    leaveType: row.leave_type,
    dateFrom: row.date_from,
    dateTo: row.date_to,
    reason: row.reason,
    hasImage: row.image_path !== null,
    status: row.status,
    decidedAt: row.decided_at,
    decisionNote: row.decision_note,
    createdAt: row.created_at,
  };
}

/** ข้อความจาก RPC เป็นภาษาไทยให้ผู้ใช้อ่านได้เลย · อย่างอื่น (ข้อความระบบ) ใช้ข้อความกลาง */
function rpcMessage(message: string | undefined, fallback: string): string {
  return message && /^[\u0E00-\u0E7F]/.test(message) ? message : fallback;
}

/** อ่านผ่าน RLS: เห็นของตัวเอง หรือทั้งสาขาถ้ามีสิทธิ์จัดการเวลาทำงาน */
export async function listLeaveRequests(opts: {
  storeId: string;
  status?: Row["status"];
  userId?: string;
  limit?: number;
}): Promise<{ data: LeaveRequest[]; error: string | null }> {
  const supabase = await createSupabaseServerClient();
  let q = supabase.from("leave_requests").select("*").eq("store_id", opts.storeId);
  if (opts.status) q = q.eq("status", opts.status);
  if (opts.userId) q = q.eq("user_id", opts.userId);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(opts.limit ?? 50);
  if (error) return { data: [], error: error.message };
  return { data: ((data ?? []) as Row[]).map(mapRow), error: null };
}

export async function submitLeaveRequest(input: {
  storeId: string;
  leaveType: string;
  dateFrom: string;
  dateTo: string;
  reason: string | null;
  imagePath: string | null;
}): Promise<{ id: string | null; error: string | null; rawError?: string }> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("request_leave", {
    p_store_id: input.storeId,
    p_type: input.leaveType,
    p_from: input.dateFrom,
    p_to: input.dateTo,
    p_reason: input.reason,
    p_image_path: input.imagePath,
  });
  if (error || typeof data !== "string") {
    return { id: null, error: rpcMessage(error?.message, "ส่งคำขอไม่สำเร็จ"), rawError: error?.message };
  }
  return { id: data, error: null };
}

export async function decideLeaveRequest(input: {
  requestId: string;
  action: "approve" | "reject" | "cancel";
  note: string | null;
}): Promise<{ data: LeaveRequest | null; error: string | null; rawError?: string }> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("decide_leave_request", {
    p_request_id: input.requestId,
    p_action: input.action,
    p_note: input.note,
  });
  if (error || !data) {
    return { data: null, error: rpcMessage(error?.message, "ดำเนินการไม่สำเร็จ"), rawError: error?.message };
  }
  return { data: mapRow(data as Row), error: null };
}

/**
 * ลิงก์ชั่วคราวของรูปแนบ (5 นาที) — อ่านแถวผ่าน RLS ก่อน
 * ผู้ที่ไม่ใช่เจ้าของคำขอ/ผู้อนุมัติของสาขานั้นจะไม่ได้ path จึงไม่ได้ลิงก์
 */
export async function getLeaveImageUrl(storeId: string, id: string): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("leave_requests").select("image_path").eq("store_id", storeId).eq("id", id).maybeSingle();
  const path = (data as { image_path: string | null } | null)?.image_path;
  if (!path) return null;
  const service = await createSupabaseServiceClient();
  const signed = await service.storage.from(LEAVE_EVIDENCE_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  return signed.data?.signedUrl ?? null;
}
