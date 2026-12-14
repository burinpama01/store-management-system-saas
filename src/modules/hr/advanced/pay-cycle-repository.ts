/**
 * ที่เก็บรอบเงินเดือนรายคน (แผน Per-Employee Pay Cycle v1) — service client เฉพาะ server code ที่ตรวจสิทธิ์แล้ว
 * ตารางยังไม่มี (โค้ดขึ้นก่อน migration) = ไม่มีใครตั้งรอบรายคน → ทุกคนใช้รอบของร้านแบบเดิม
 */
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { logSystemEvent } from "@/modules/system/event-log";
import { isMissingTable } from "../working-days-repository";
import { clampPayDay, clampStartDay, sortCycleHistory, type CycleRule, type PayCycleEntry } from "./employee-pay-cycle";
import type { AdvancedPayrollSettings } from "./settings";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- ตารางใหม่ยังไม่อยู่ใน database.types
type Db = any;

interface CycleRow {
  user_id: string;
  start_day: number | null;
  pay_day: number | null;
  effective_from: string;
  created_by: string | null;
  created_at: string;
}

export interface StorePayCycles {
  store: CycleRule;
  /** ว่างเมื่อสวิตช์ "รอบเงินเดือน" ปิด (C6) — ทุกคนใช้รอบของร้าน */
  historyByUser: Map<string, PayCycleEntry[]>;
  /** ประวัติที่บันทึกไว้จริง (แสดงในหน้าตั้งค่าแม้สวิตช์ปิด) */
  storedByUser: Map<string, PayCycleEntry[]>;
  /** พนักงานในสาขา (สมาชิกที่ผูกสาขานี้หรือทั้งองค์กร ไม่รวม super_admin) — ชุดเดียวกับ computeStorePayroll */
  userIds: string[];
}

export function storeCycleRule(settings: Pick<AdvancedPayrollSettings, "payCycleStartDay" | "payDay">): CycleRule {
  return { startDay: clampStartDay(settings.payCycleStartDay), payDay: settings.payDay };
}

/** ประวัติรอบของทั้งสาขา (1 query) · strict = อ่านไม่ได้ให้ throw (ปิดงวด/คิดเงิน ห้ามใช้รอบผิดชุด) */
export async function listEmployeePayCycles(
  storeId: string,
  opts: { strict?: boolean; db?: Db } = {},
): Promise<Map<string, PayCycleEntry[]>> {
  const db: Db = opts.db ?? (await createSupabaseServiceClient());
  const { data, error } = await db
    .from("employee_pay_cycle_history")
    .select("user_id, start_day, pay_day, effective_from, created_by, created_at")
    .eq("store_id", storeId)
    .order("effective_from", { ascending: true });
  const out = new Map<string, PayCycleEntry[]>();
  if (error) {
    if (isMissingTable(error)) return out;
    const message = `อ่านรอบเงินเดือนรายคนไม่สำเร็จ: ${error.message}`;
    if (opts.strict) throw new Error(message);
    await logSystemEvent({
      level: "error",
      source: "hr.pay-cycle",
      action: "listEmployeePayCycles",
      message: `${message} (แสดงตามรอบของร้าน)`,
      storeId,
    }).catch(() => undefined);
    return out;
  }
  for (const r of (data ?? []) as CycleRow[]) {
    const list = out.get(r.user_id) ?? [];
    list.push({
      effectiveFrom: String(r.effective_from),
      startDay: r.start_day == null ? null : Number(r.start_day),
      payDay: r.pay_day == null ? null : Number(r.pay_day),
      createdBy: r.created_by,
      createdAt: r.created_at,
    });
    out.set(r.user_id, list);
  }
  return out;
}

export async function loadStorePayCycles(input: {
  organizationId: string;
  storeId: string;
  settings: AdvancedPayrollSettings;
  strict?: boolean;
}): Promise<StorePayCycles> {
  const db: Db = await createSupabaseServiceClient();
  const [stored, membersRes] = await Promise.all([
    listEmployeePayCycles(input.storeId, { strict: input.strict, db }),
    db
      .from("memberships")
      .select("user_id, role")
      .eq("organization_id", input.organizationId)
      .or(`store_id.eq.${input.storeId},store_id.is.null`)
      .not("joined_at", "is", null),
  ]);
  if (membersRes.error) throw new Error(membersRes.error.message);
  const userIds = [
    ...new Set(
      ((membersRes.data ?? []) as { user_id: string; role: string }[]).filter((m) => m.role !== "super_admin").map((m) => m.user_id),
    ),
  ];
  return {
    store: storeCycleRule(input.settings),
    historyByUser: input.settings.switches.payCycle ? stored : new Map(),
    storedByUser: stored,
    userIds,
  };
}

/** เคยมีสลิปในสาขานี้หรือไม่ — ไม่เคย = เปลี่ยนรอบมีผลตั้งแต่งวดปัจจุบันได้ (ไม่มีงวดเชื่อม) */
export async function userHasPayslip(storeId: string, userId: string): Promise<boolean> {
  const db: Db = await createSupabaseServiceClient();
  const { count, error } = await db
    .from("payslips")
    .select("id", { count: "exact", head: true })
    .eq("store_id", storeId)
    .eq("user_id", userId);
  if (error) throw new Error(`ตรวจสลิปเดิมไม่สำเร็จ: ${error.message}`);
  return (count ?? 0) > 0;
}

/** userId ที่เคยมีสลิปในสาขานี้ (ใช้แสดงตัวอย่างวันมีผลในหน้าตั้งค่าให้ตรงกับ server) */
export async function listUsersWithPayslip(storeId: string): Promise<Set<string>> {
  const db: Db = await createSupabaseServiceClient();
  const { data, error } = await db.from("payslips").select("user_id").eq("store_id", storeId).limit(10000);
  if (error) {
    if (isMissingTable(error)) return new Set();
    throw new Error(`อ่านสลิปเดิมไม่สำเร็จ: ${error.message}`);
  }
  return new Set(((data ?? []) as { user_id: string }[]).map((r) => r.user_id));
}

/** งวดที่ "เปิดแก้ไข" ค้างอยู่ที่คนนี้มีสลิป — ห้ามย้ายรอบจนกว่าจะปิดงวดนั้นใหม่ */
export async function userReopenedPeriods(storeId: string, userId: string): Promise<{ start: string; end: string }[]> {
  const db: Db = await createSupabaseServiceClient();
  const { data: periods, error } = await db
    .from("payroll_periods")
    .select("id, period_start, period_end")
    .eq("store_id", storeId)
    .eq("status", "reopened");
  if (error) throw new Error(`ตรวจงวดที่เปิดแก้ไขไม่สำเร็จ: ${error.message}`);
  const rows = (periods ?? []) as { id: string; period_start: string; period_end: string }[];
  if (rows.length === 0) return [];
  const { data: slips, error: slipErr } = await db
    .from("payslips")
    .select("period_id")
    .eq("store_id", storeId)
    .eq("user_id", userId)
    .in("period_id", rows.map((r) => r.id));
  if (slipErr) throw new Error(`ตรวจงวดที่เปิดแก้ไขไม่สำเร็จ: ${slipErr.message}`);
  const mine = new Set(((slips ?? []) as { period_id: string }[]).map((s) => s.period_id));
  return rows.filter((r) => mine.has(r.id)).map((r) => ({ start: r.period_start, end: r.period_end }));
}

/**
 * บันทึกการเปลี่ยนรอบ: การเปลี่ยนที่ยังไม่ถึงวันมีผล (> today) ถูกแทนด้วยค่าใหม่
 * startDay = null → กลับไปใช้รอบของร้าน
 */
export async function recordPayCycleChange(input: {
  organizationId: string;
  storeId: string;
  userId: string;
  startDay: number | null;
  payDay: number | null;
  effectiveFrom: string;
  today: string;
  actorUserId: string;
}): Promise<{ error: string | null }> {
  const db: Db = await createSupabaseServiceClient();
  const del = await db
    .from("employee_pay_cycle_history")
    .delete()
    .eq("store_id", input.storeId)
    .eq("user_id", input.userId)
    .gt("effective_from", input.today);
  if (del.error) return { error: del.error.message };
  const { error } = await db.from("employee_pay_cycle_history").upsert(
    {
      organization_id: input.organizationId,
      store_id: input.storeId,
      user_id: input.userId,
      start_day: input.startDay == null ? null : clampStartDay(input.startDay),
      pay_day: input.startDay == null || input.payDay == null ? null : clampPayDay(input.payDay),
      effective_from: input.effectiveFrom,
      created_by: input.actorUserId,
    },
    { onConflict: "store_id,user_id,effective_from" },
  );
  return { error: error?.message ?? null };
}

/** รอบที่มีผลอยู่ (หรือกำลังจะมีผล) ตรงกับค่าที่ขอแล้วหรือไม่ — ไม่ต้องบันทึกซ้ำ */
export function cycleUnchanged(
  history: readonly PayCycleEntry[] | undefined,
  next: { startDay: number | null; payDay: number | null },
): boolean {
  const last = sortCycleHistory(history).at(-1);
  if (!last) return next.startDay == null;
  if (last.startDay == null || next.startDay == null) return last.startDay == null && next.startDay == null;
  return last.startDay === next.startDay && (last.payDay ?? null) === (next.payDay ?? null);
}
