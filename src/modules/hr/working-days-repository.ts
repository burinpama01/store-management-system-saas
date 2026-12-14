/**
 * ที่เก็บข้อมูลวันทำงานแบบมีวันที่มีผล + การสลับวันหยุด
 * อ่าน: ใช้ client ของผู้เรียก (server client = ผ่าน RLS · service = หลังตรวจสิทธิ์แล้ว)
 * เขียน: service client เท่านั้น — server action ต้องตรวจสิทธิ์ก่อนเรียก
 * (ตารางใหม่ยังไม่อยู่ใน database.types จึงพิมพ์ type ของแถวเองที่นี่)
 */
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { logSystemEvent } from "@/modules/system/event-log";
import type { EmployeeProfile, StoreHrSettings } from "./types";
import {
  addDays,
  HISTORY_ORIGIN,
  normalizeWeekdays,
  sortHistory,
  toOverrideMap,
  type DayOverride,
  type DayOverrideKind,
  type WorkingDayEntry,
} from "./working-days";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- ตารางใหม่ยังไม่อยู่ใน database.types
type Db = any;

interface HistoryRow {
  user_id?: string;
  working_days: number[] | null;
  effective_from: string;
}
interface OverrideRow {
  id: string;
  user_id: string;
  date: string;
  kind: string;
  swap_group: string;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

export interface WorkSchedulesData {
  historyByUser: Map<string, WorkingDayEntry[]>;
  overridesByUser: Map<string, DayOverride[]>;
  storeHistory: WorkingDayEntry[];
}

export const EMPTY_WORK_SCHEDULES: WorkSchedulesData = {
  historyByUser: new Map(),
  overridesByUser: new Map(),
  storeHistory: [],
};

/** ตารางยังไม่ถูกสร้าง (โค้ดขึ้นก่อน migration) — ทำงานแบบเดิมได้ ไม่ใช่ความผิดพลาดของข้อมูล */
export function isMissingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message ?? "");
}

function mapOverride(r: OverrideRow): DayOverride {
  return {
    id: r.id,
    userId: r.user_id,
    date: r.date,
    kind: r.kind === "work" ? "work" : "off",
    swapGroup: r.swap_group,
    note: r.note ?? undefined,
    createdBy: r.created_by,
    createdAt: r.created_at,
  };
}

/**
 * โหลดประวัติวันทำงาน + การสลับของทั้งสาขา (3 query ต่อหน้า ไม่ query ทีละคน)
 * strict = true (คิดเงินเดือน/ปิดงวด): อ่านไม่ได้ให้ throw ห้ามคิดเงินจากตารางผิดชุด
 * strict = false (หน้าแสดงผล): อ่านไม่ได้ = log แล้วใช้ตารางเดิม หน้าไม่ล่ม
 */
export async function loadWorkSchedules(
  db: Db,
  storeId: string,
  opts: { strict?: boolean; organizationId?: string; scope?: "all" | "employees" | "store" } = {},
): Promise<WorkSchedulesData> {
  const scope = opts.scope ?? "all";
  const none = Promise.resolve({ data: [], error: null });
  const [histRes, ovRes, storeRes] = await Promise.all([
    scope === "store"
      ? none
      : db.from("employee_working_day_history").select("user_id, working_days, effective_from").eq("store_id", storeId),
    scope === "store"
      ? none
      : db
          .from("employee_day_overrides")
          .select("id, user_id, date, kind, swap_group, note, created_by, created_at")
          .eq("store_id", storeId),
    scope === "employees"
      ? none
      : db.from("store_working_day_history").select("working_days, effective_from").eq("store_id", storeId),
  ]);
  const failed = [histRes, ovRes, storeRes].find((r) => r.error && !isMissingTable(r.error));
  if (failed) {
    const message = `อ่านตารางวันทำงานไม่สำเร็จ: ${failed.error.message}`;
    if (opts.strict) throw new Error(message);
    await logSystemEvent({
      level: "warn",
      source: "hr.working-days",
      action: "loadWorkSchedules",
      message: `${message} (หน้าแสดงผลใช้ตารางในโปรไฟล์แทน)`,
      organizationId: opts.organizationId,
      storeId,
      context: { code: failed.error.code },
    }).catch(() => undefined);
    return EMPTY_WORK_SCHEDULES;
  }
  const historyByUser = new Map<string, WorkingDayEntry[]>();
  for (const r of (histRes.error ? [] : histRes.data ?? []) as HistoryRow[]) {
    const list = historyByUser.get(r.user_id!) ?? [];
    list.push({ effectiveFrom: r.effective_from, workingDays: normalizeWeekdays(r.working_days ?? []) });
    historyByUser.set(r.user_id!, list);
  }
  for (const [k, v] of historyByUser) historyByUser.set(k, sortHistory(v));
  const overridesByUser = new Map<string, DayOverride[]>();
  for (const r of (ovRes.error ? [] : ovRes.data ?? []) as OverrideRow[]) {
    const list = overridesByUser.get(r.user_id) ?? [];
    list.push(mapOverride(r));
    overridesByUser.set(r.user_id, list);
  }
  const storeHistory = sortHistory(
    ((storeRes.error ? [] : storeRes.data ?? []) as HistoryRow[]).map((r) => ({
      effectiveFrom: r.effective_from,
      workingDays: normalizeWeekdays(r.working_days ?? []),
    })),
  );
  return { historyByUser, overridesByUser, storeHistory };
}

export function attachWorkSchedules<P extends EmployeeProfile>(profiles: P[], data: WorkSchedulesData): P[] {
  return profiles.map((p) => ({
    ...p,
    workingDayHistory: data.historyByUser.get(p.userId) ?? [],
    dayOverrides: toOverrideMap(data.overridesByUser.get(p.userId) ?? []),
    dayOverrideRows: data.overridesByUser.get(p.userId) ?? [],
  }));
}

export function attachStoreHistory<S extends StoreHrSettings>(settings: S, data: WorkSchedulesData): S {
  return { ...settings, workingDayHistory: data.storeHistory };
}

// ---------------------------------------------------------------------------
// เขียน
// ---------------------------------------------------------------------------

/**
 * บันทึกตารางใหม่ที่มีผลตั้งแต่ effectiveFrom
 * ยังไม่มีประวัติ = เก็บตารางเดิมเป็นแถวแรก (มีผลตั้งแต่ 2000-01-01) ก่อน ไม่อย่างนั้นวันก่อนหน้าจะหลุดไปใช้ชุดใหม่
 * โปรไฟล์ใหม่ (ไม่มีตารางเดิม) = ชุดใหม่มีผลตั้งแต่ 2000-01-01 เลย
 */
export async function recordWorkingDaysChange(input: {
  storeId: string;
  organizationId: string;
  userId: string;
  previous: number[] | null;
  next: number[];
  effectiveFrom: string;
  actorUserId: string;
}): Promise<{ ok: boolean; error: string | null }> {
  const db: Db = await createSupabaseServiceClient();
  const { count, error: countError } = await db
    .from("employee_working_day_history")
    .select("id", { count: "exact", head: true })
    .eq("store_id", input.storeId)
    .eq("user_id", input.userId);
  if (countError) return { ok: false, error: countError.message };
  const row = (days: number[], effectiveFrom: string) => ({
    organization_id: input.organizationId,
    store_id: input.storeId,
    user_id: input.userId,
    working_days: normalizeWeekdays(days),
    effective_from: effectiveFrom,
    created_by: input.actorUserId,
  });
  const rows: Record<string, unknown>[] = [];
  if (!count) {
    if (input.previous === null) {
      rows.push(row(input.next, HISTORY_ORIGIN));
    } else {
      rows.push(row(input.previous, HISTORY_ORIGIN));
      if (input.effectiveFrom > HISTORY_ORIGIN) rows.push(row(input.next, input.effectiveFrom));
    }
  } else {
    rows.push(row(input.next, input.effectiveFrom));
  }
  const { error } = await db
    .from("employee_working_day_history")
    .upsert(rows, { onConflict: "store_id,user_id,effective_from" });
  if (error) return { ok: false, error: error.message };
  return { ok: true, error: null };
}

/** วันเปิดทำการของร้าน — กติกาเดียวกับของพนักงาน */
export async function recordStoreWorkingDaysChange(input: {
  storeId: string;
  organizationId: string;
  previous: number[] | null;
  next: number[];
  effectiveFrom: string;
  actorUserId: string;
}): Promise<{ ok: boolean; error: string | null }> {
  const db: Db = await createSupabaseServiceClient();
  const { count, error: countError } = await db
    .from("store_working_day_history")
    .select("id", { count: "exact", head: true })
    .eq("store_id", input.storeId);
  if (countError) return { ok: false, error: countError.message };
  const row = (days: number[], effectiveFrom: string) => ({
    organization_id: input.organizationId,
    store_id: input.storeId,
    working_days: normalizeWeekdays(days),
    effective_from: effectiveFrom,
    created_by: input.actorUserId,
  });
  const rows: Record<string, unknown>[] = [];
  if (!count) {
    if (input.previous === null) {
      rows.push(row(input.next, HISTORY_ORIGIN));
    } else {
      rows.push(row(input.previous, HISTORY_ORIGIN));
      if (input.effectiveFrom > HISTORY_ORIGIN) rows.push(row(input.next, input.effectiveFrom));
    }
  } else {
    rows.push(row(input.next, input.effectiveFrom));
  }
  const { error } = await db.from("store_working_day_history").upsert(rows, { onConflict: "store_id,effective_from" });
  if (error) return { ok: false, error: error.message };
  return { ok: true, error: null };
}

/** สร้างการสลับ 2 แถวใน insert เดียว (สำเร็จทั้งคู่หรือไม่สำเร็จทั้งคู่) */
export async function insertDaySwap(input: {
  storeId: string;
  organizationId: string;
  userId: string;
  workDate: string;
  offDate: string;
  note?: string;
  actorUserId: string;
}): Promise<{ swapGroup: string | null; error: string | null; conflict?: boolean }> {
  const db: Db = await createSupabaseServiceClient();
  const swapGroup = crypto.randomUUID();
  const base = {
    organization_id: input.organizationId,
    store_id: input.storeId,
    user_id: input.userId,
    swap_group: swapGroup,
    note: input.note?.trim() ? input.note.trim().slice(0, 200) : null,
    created_by: input.actorUserId,
  };
  const rows: { date: string; kind: DayOverrideKind }[] = [
    { date: input.workDate, kind: "work" },
    { date: input.offDate, kind: "off" },
  ];
  const { error } = await db.from("employee_day_overrides").insert(rows.map((r) => ({ ...base, ...r })));
  if (error) return { swapGroup: null, error: error.message, conflict: error.code === "23505" };
  return { swapGroup, error: null };
}

export async function getDaySwap(storeId: string, swapGroup: string): Promise<{ data: DayOverride[]; error: string | null }> {
  const db: Db = await createSupabaseServiceClient();
  const { data, error } = await db
    .from("employee_day_overrides")
    .select("id, user_id, date, kind, swap_group, note, created_by, created_at")
    .eq("store_id", storeId)
    .eq("swap_group", swapGroup);
  if (error) return { data: [], error: error.message };
  return { data: ((data ?? []) as OverrideRow[]).map(mapOverride), error: null };
}

export async function deleteDaySwap(storeId: string, swapGroup: string): Promise<{ ok: boolean; error: string | null }> {
  const db: Db = await createSupabaseServiceClient();
  const { error } = await db.from("employee_day_overrides").delete().eq("store_id", storeId).eq("swap_group", swapGroup);
  if (error) return { ok: false, error: error.message };
  return { ok: true, error: null };
}

/**
 * ช่วงงวดเงินเดือนที่ปิดแล้ว (status = closed) ที่ทับช่วง from–to — ใช้กันแก้วันในงวดที่ปิด
 * userId = เฉพาะงวดที่คนนี้มีสลิป (รอบรายคน: งวดของอีกกลุ่มรอบไม่เกี่ยวกับเขา) · ไม่ส่ง = ทุกงวดในสาขา
 */
export async function listClosedPayrollRanges(
  storeId: string,
  from: string,
  to: string,
  userId?: string,
): Promise<{ data: { start: string; end: string }[]; error: string | null }> {
  const db: Db = await createSupabaseServiceClient();
  const { data, error } = await db
    .from("payroll_periods")
    .select("id, period_start, period_end, status")
    .eq("store_id", storeId)
    .eq("status", "closed")
    .lte("period_start", to)
    .gte("period_end", from);
  if (error && !isMissingTable(error)) return { data: [], error: error.message };
  let rows = (error ? [] : data ?? []) as { id: string; period_start: string; period_end: string }[];
  if (userId && rows.length > 0) {
    const slips = await db
      .from("payslips")
      .select("period_id")
      .eq("store_id", storeId)
      .eq("user_id", userId)
      .is("superseded_at", null)
      .in("period_id", rows.map((r) => r.id));
    if (slips.error) return { data: [], error: slips.error.message };
    const mine = new Set(((slips.data ?? []) as { period_id: string }[]).map((r) => r.period_id));
    rows = rows.filter((r) => mine.has(r.id));
  }
  return { data: rows.map((r) => ({ start: r.period_start, end: r.period_end })), error: null };
}

/** ย้อนวันที่มีผลได้ไม่เกินกี่วัน (และต้องไม่แตะงวดเงินเดือนที่ปิดแล้ว) */
export const MAX_BACKDATE_DAYS = 62;
/** ตั้งวันที่มีผลล่วงหน้าได้ไม่เกินกี่วัน */
export const MAX_FUTURE_DAYS = 366;

/**
 * ตรวจ "มีผลตั้งแต่" ของตารางวันทำงาน
 * ว่าง = วันนี้ · ย้อนหลังได้เฉพาะเจ้าของ/ผู้จัดการ ไม่เกิน 62 วัน และห้ามทับงวดที่ปิดแล้ว
 */
export async function resolveEffectiveFrom(input: {
  raw: string;
  today: string;
  storeId: string;
  canBackdate: boolean;
  /** วันทำงานของพนักงานคนนี้ = เช็กเฉพาะงวดที่เขามีสลิป · ไม่ส่ง (วันเปิดทำการร้าน) = ทุกงวด */
  userId?: string;
}): Promise<{ date: string | null; error: string | null }> {
  const raw = input.raw.trim();
  if (!raw) return { date: input.today, error: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(Date.parse(`${raw}T12:00:00Z`))) {
    return { date: null, error: "วันที่มีผลไม่ถูกต้อง" };
  }
  if (raw > addDays(input.today, MAX_FUTURE_DAYS)) return { date: null, error: "ตั้งวันที่มีผลล่วงหน้าได้ไม่เกิน 1 ปี" };
  if (raw < input.today) {
    if (!input.canBackdate) return { date: null, error: "ย้อนวันที่มีผลได้เฉพาะเจ้าของหรือผู้จัดการ" };
    if (raw < addDays(input.today, -MAX_BACKDATE_DAYS)) {
      return { date: null, error: `ย้อนวันที่มีผลได้ไม่เกิน ${MAX_BACKDATE_DAYS} วัน` };
    }
  }
  // ตั้งแต่วันที่มีผลจนถึงวันนี้ (หรือวันนั้นเองถ้าเป็นอนาคต) ต้องไม่อยู่ในงวดที่ปิดแล้ว — รวมกรณีปิดงวดล่วงหน้า
  const closed = await listClosedPayrollRanges(input.storeId, raw, raw < input.today ? input.today : raw, input.userId);
  if (closed.error) return { date: null, error: `ตรวจงวดเงินเดือนไม่สำเร็จ: ${closed.error}` };
  if (closed.data.length > 0) return { date: null, error: "วันที่มีผลอยู่ในงวดเงินเดือนที่ปิดแล้ว เลือกวันหลังจากงวดนั้น" };
  return { date: raw, error: null };
}

export const BACKDATE_ROLES = new Set(["owner", "admin", "manager"]);
