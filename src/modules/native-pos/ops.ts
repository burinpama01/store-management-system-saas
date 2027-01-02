import { z } from 'zod';
import { answerChecklistItemAction, submitChecklistRunAction, uploadChecklistPhotoAction } from '@/app/(dashboard)/ops/actions';
import { submitBuyListAction, uploadPurchaseImageAction } from '@/app/(dashboard)/costing/purchase-actions';
import { getStoreLocalDate } from '@/modules/attendance/date';
import type { BuySheet } from '@/modules/inventory/buy-list';
import { NO_PHOTO_LIMIT } from '@/modules/purchasing/types';
import { formatShiftDate, formatStoreTime, getStoreLocalTime } from '@/modules/operations/format';
import { createEvidenceSignedUrls, getChecklistRun, isOperationsEnabled, listChecklistRuns, listChecklistTemplates, startChecklistRun } from '@/modules/operations/repository';
import { computeAreaReadiness, isChecklistOverdue, templateAppliesOn } from '@/modules/operations/rules';
import { CHECKLIST_PHASE_LABELS, READINESS_LABELS } from '@/modules/operations/types';
import { getStore } from '@/modules/stores/repository';
import { logSystemEvent } from '@/modules/system/event-log';
import type { NativeBuyList, NativeBuySaved, NativeOpsBadge, NativeOpsRun, NativeOpsToday } from './ops-contracts';
import { canOpenStock, counterNames, rpc } from './stock';

/**
 * งานหน้าร้าน (เช็กลิสต์) ในแอป POS — รอบ/คำตอบ/สิทธิ์ชุดเดียวกับหน้า /ops บนเว็บ
 * - หนึ่งเช็กลิสต์มีรอบเดียวต่อวัน: สองเครื่องกดเริ่มพร้อมกัน หรือกดซ้ำหลังเน็ตหลุด ได้รอบเดิม (unique ในฐานข้อมูล)
 * - ตอบ/แนบรูป/ส่ง ใช้ server action ของเว็บ: กติกา การแจ้งเจ้าของ และ log ชุดเดียวกัน
 */
export interface NativeOpsScope { storeId: string; organizationId: string; userId: string; can: (permission: string) => boolean }
type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (error: string, status = 400): Result => ({ status, body: { error } });

export const OPS_ROUTES = { ops: 'GET', 'ops-badge': 'GET', 'ops-start': 'POST', 'ops-run': 'POST', 'ops-answer': 'POST', 'ops-photo': 'POST', 'ops-submit': 'POST', 'ops-buy': 'GET', 'ops-buy-photo': 'POST', 'ops-buy-submit': 'POST' } as const;
export const OPS_IMAGE_OPERATIONS = new Set(['ops-photo', 'ops-buy-photo']);
/** รูปส่งเป็น base64 ใน JSON (ใต้เพดาน 4.5MB ของ Vercel) */
export const MAX_OPS_IMAGE_BASE64 = 4_000_000;

/** ใครลงเวลาหรือขายได้เห็นหน้านี้ เมื่อสาขาเปิดระบบงานหน้าร้านแล้ว */
export const opsAvailable = async (scope: Pick<NativeOpsScope, 'storeId' | 'can'>): Promise<boolean> => canOpenStock(scope) && (await isOperationsEnabled(scope.storeId));

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const runSchema = z.object({ runId: uuid }).strict();
const startSchema = z.object({ templateId: uuid }).strict();
const answerSchema = z.object({
  runId: uuid,
  itemId: uuid,
  answer: z.enum(['pass', 'fail', 'na']),
  value: z.number().finite().gt(-1e8).lt(1e8).nullable(),
  note: z.string().trim().max(1000),
}).strict();
const image = z.string().min(1).max(MAX_OPS_IMAGE_BASE64).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const photoSchema = z.object({ runId: uuid, itemId: uuid, imageBase64: image }).strict();
const buySchema = z.object({
  requestId: uuid,
  pay: z.enum(['cash', 'transfer', 'unpaid']),
  handwritten: z.boolean(),
  shop: z.string().trim().max(120),
  imageIds: z.array(uuid).max(10),
  lines: z.array(z.object({ itemId: uuid, qty: z.number().finite().positive().max(9_999_999), unit: z.enum(['purchase', 'usage']), amountSatang: z.number().int().positive().max(999_999_900) }).strict()).min(1).max(30),
  confirmedWarnings: z.array(z.string().max(500)).max(50),
}).strict();

const LOAD_FAILED = 'โหลดเช็กลิสต์ไม่สำเร็จ ลองใหม่อีกครั้ง';

async function timezoneOf(storeId: string): Promise<string | null> {
  const store = await getStore(storeId);
  return store.error ? null : (store.data?.timezone ?? null);
}

async function today(scope: NativeOpsScope): Promise<Result> {
  if (!(await isOperationsEnabled(scope.storeId))) return ok({ enabled: false, dateLabel: '', areas: [], tasks: [] } satisfies NativeOpsToday);
  const timezone = await timezoneOf(scope.storeId);
  if (!timezone) return fail(LOAD_FAILED, 502);
  const now = new Date();
  const date = getStoreLocalDate(timezone, now);
  const nowLocal = { date, time: getStoreLocalTime(timezone, now) };
  const [templatesRes, runsRes] = await Promise.all([listChecklistTemplates(scope.storeId), listChecklistRuns(scope.storeId, { from: date, to: date })]);
  if (templatesRes.error !== null || runsRes.error !== null) return fail(LOAD_FAILED, 502);
  const runs = runsRes.data;
  const templates = templatesRes.data.filter((template) => templateAppliesOn(template, date));
  const names = await counterNames(scope, [...new Set([...templates.flatMap((template) => template.assigneeUserIds), ...runs.flatMap((run) => (run.submittedBy ? [run.submittedBy] : []))])]);
  const nameOf = (userId: string) => (userId === scope.userId ? 'คุณ' : (names.get(userId) ?? 'พนักงาน'));
  const mineFirst = (ids: string[]) => (ids.includes(scope.userId) ? 0 : 1);
  return ok({
    enabled: true,
    dateLabel: formatShiftDate(date),
    areas: computeAreaReadiness(templatesRes.data, runs, date).map((area) => ({ ...area, label: READINESS_LABELS[area.readiness] })),
    tasks: [...templates]
      .sort((a, b) => mineFirst(a.assigneeUserIds) - mineFirst(b.assigneeUserIds) || a.sortOrder - b.sortOrder)
      .map((template) => {
        const run = runs.find((entry) => entry.templateId === template.id);
        const mine = template.assigneeUserIds.includes(scope.userId);
        return {
          templateId: template.id,
          name: template.name,
          area: template.area.trim() || 'ทั่วไป',
          phaseLabel: CHECKLIST_PHASE_LABELS[template.phase],
          dueTime: template.dueTime,
          overdue: run?.status !== 'submitted' && isChecklistOverdue(template.dueTime, date, nowLocal),
          mine,
          beforeClockOut: mine && template.requireBeforeClockOut,
          assignees: template.assigneeUserIds.map(nameOf),
          run: run
            ? {
                id: run.id,
                submitted: run.status === 'submitted',
                answered: run.items.filter((item) => item.answer !== null).length,
                total: run.items.length,
                failed: run.items.filter((item) => item.answer === 'fail').length,
                submittedByName: run.submittedBy ? nameOf(run.submittedBy) : null,
                submittedTime: run.submittedAt ? formatStoreTime(run.submittedAt, timezone) : null,
              }
            : null,
        };
      }),
  } satisfies NativeOpsToday);
}

async function badge(scope: NativeOpsScope): Promise<Result> {
  const [result, buy] = await Promise.all([today(scope), buyList(scope)]);
  if (result.status !== 200) return result;
  const mine = (result.body as NativeOpsToday).tasks.filter((task) => task.mine);
  const toBuy = buy.status === 200 ? (buy.body as NativeBuyList).items : [];
  // ส่งเช็กลิสต์แล้วแต่ของยังไม่ได้ซื้อ จุดแดงยังอยู่ · ชุดที่ค้างทั้งสองอย่างนับครั้งเดียว
  return ok({ due: mine.filter((task) => !task.run?.submitted || toBuy.some((item) => item.templateId === task.templateId)).length } satisfies NativeOpsBadge);
}

const BUY_OFF: NativeBuyList = { enabled: false, photoOverSatang: NO_PHOTO_LIMIT * 100, items: [], bought: [] };
/** รายการออกไปซื้อ · แพ็กเกจไม่มีสต็อกหรือยังไม่เปิด = ไม่มีรายการ ไม่ใช่ข้อผิดพลาด */
async function buyList(scope: NativeOpsScope): Promise<Result> {
  const sheet = await rpc<BuySheet>('ingredient_buy_sheet', { p_store_id: scope.storeId });
  if (sheet.error !== null) return sheet.error.includes('count_plan_locked') ? ok(BUY_OFF) : fail('โหลดรายการออกไปซื้อไม่สำเร็จ ลองใหม่อีกครั้ง', 502);
  if (!sheet.data.enabled) return ok(BUY_OFF);
  const names = await counterNames(scope, [...new Set(sheet.data.bought.map((item) => item.boughtBy))]);
  return ok({
    ...BUY_OFF,
    enabled: true,
    items: sheet.data.items.map(({ itemId, name, side, kind, templateId, qty, note, waitingDays, returned, purchaseUnit, usageUnit, usagePerPurchase }) => ({ itemId, name, side, kind, templateId, qty, note, waitingDays, returned, purchaseUnit, usageUnit, usagePerPurchase })),
    bought: sheet.data.bought.map(({ itemId, name, side, templateId, qty, approved, boughtBy, purchaseUnit, usageUnit, usagePerPurchase }) => ({
      itemId, name, side, templateId, qty, approved, purchaseUnit, usageUnit, usagePerPurchase, boughtByName: boughtBy === scope.userId ? 'คุณ' : (names.get(boughtBy) ?? 'พนักงาน'),
    })),
  } satisfies NativeBuyList);
}

/** อ่านภายใต้ RLS ของผู้ใช้ + กรองสาขาที่เลือก: รอบของร้าน/สาขาอื่นเปิดไม่ได้ */
async function runDetail(scope: NativeOpsScope, runId: string): Promise<Result> {
  const [runRes, timezone] = await Promise.all([getChecklistRun(scope.storeId, runId), timezoneOf(scope.storeId)]);
  if (runRes.error !== null || !timezone) return fail(LOAD_FAILED, 502);
  const run = runRes.data;
  if (!run) return fail('ไม่พบรอบเช็กลิสต์นี้ในสาขา', 404);
  const [photos, names] = await Promise.all([
    createEvidenceSignedUrls(run.items.flatMap((item) => (item.photoPath ? [item.photoPath] : []))).catch(() => new Map<string, string>()),
    counterNames(scope, [...new Set([...run.items.map((item) => item.answeredBy), run.submittedBy].filter((value): value is string => !!value))]),
  ]);
  const nameOf = (userId: string | null) => (!userId ? null : userId === scope.userId ? 'คุณ' : (names.get(userId) ?? 'พนักงาน'));
  return ok({
    id: run.id,
    templateId: run.templateId,
    name: run.templateName,
    area: run.area.trim() || 'ทั่วไป',
    phaseLabel: CHECKLIST_PHASE_LABELS[run.phase],
    dateLabel: formatShiftDate(run.shiftDate),
    submitted: run.status === 'submitted',
    submittedByName: nameOf(run.submittedBy),
    submittedTime: run.submittedAt ? formatStoreTime(run.submittedAt, timezone) : null,
    items: run.items.map((item) => ({
      id: item.id,
      label: item.label,
      description: item.description,
      critical: item.critical,
      valueType: item.valueType,
      unit: item.unit,
      minValue: item.minValue,
      maxValue: item.maxValue,
      photoRule: item.photoRule,
      answer: item.answer,
      value: item.value,
      note: item.note,
      hasPhoto: item.photoPath !== null,
      photoUrl: item.photoPath ? (photos.get(item.photoPath) ?? null) : null,
      answeredByName: nameOf(item.answeredBy),
      answeredTime: item.answeredAt ? formatStoreTime(item.answeredAt, timezone) : null,
    })),
  } satisfies NativeOpsRun);
}

export async function nativeOps(operation: string, body: unknown, scope: NativeOpsScope): Promise<Result> {
  if (!canOpenStock(scope)) return fail('ไม่มีสิทธิ์ดูงานหน้าร้าน', 403);
  switch (operation) {
    case 'ops':
      return today(scope);
    case 'ops-badge':
      return badge(scope);
    case 'ops-buy':
      return buyList(scope);
    case 'ops-buy-photo': {
      const parsed = z.object({ imageBase64: image }).strict().safeParse(body);
      if (!parsed.success) return fail('รูปไม่ถูกต้องหรือใหญ่เกินไป');
      const form = new FormData();
      form.set('file', new File([Buffer.from(parsed.data.imageBase64, 'base64')], 'bill.jpg', { type: 'image/jpeg' }));
      const saved = await uploadPurchaseImageAction(form);
      return saved.error || !saved.imageId ? fail(saved.error ?? 'อัปโหลดรูปไม่สำเร็จ', 409) : ok({ imageId: saved.imageId });
    }
    case 'ops-buy-submit': {
      const parsed = buySchema.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลของที่ซื้อไม่ถูกต้อง');
      // ตรวจรายการ บิล เงินสดในลิ้นชัก และ log อยู่ใน action เดียวกับเว็บ
      const saved = await submitBuyListAction({ ...parsed.data, lines: parsed.data.lines.map(({ amountSatang, ...line }) => ({ ...line, baht: amountSatang / 100 })) });
      if (saved.error) return fail(saved.error, 409);
      return ok({ status: saved.warnings ? null : (saved.status ?? 'pending'), warnings: saved.warnings ?? [] } satisfies NativeBuySaved);
    }
    case 'ops-run': {
      const parsed = runSchema.safeParse(body);
      return parsed.success ? runDetail(scope, parsed.data.runId) : fail('รอบเช็กลิสต์ไม่ถูกต้อง');
    }
    case 'ops-start': {
      const parsed = startSchema.safeParse(body);
      if (!parsed.success) return fail('เช็กลิสต์ไม่ถูกต้อง');
      const { templateId } = parsed.data;
      // เช็กลิสต์ของสาขาที่เลือกเท่านั้น — คนที่อยู่หลายสาขาต้องไม่เปิดรอบข้ามสาขาโดยไม่ตั้งใจ
      const [templates, timezone] = await Promise.all([listChecklistTemplates(scope.storeId), timezoneOf(scope.storeId)]);
      if (templates.error !== null || !timezone) return fail(LOAD_FAILED, 502);
      if (!templates.data.some((template) => template.id === templateId)) return fail('ไม่พบเช็กลิสต์นี้ในสาขา', 404);
      const shiftDate = getStoreLocalDate(timezone, new Date());
      const started = await startChecklistRun(templateId, shiftDate);
      await logSystemEvent({
        level: started.error ? 'warn' : 'info',
        source: 'operations.checklist',
        action: 'startRun',
        message: started.error ? `เริ่มเช็กลิสต์จากแอปไม่สำเร็จ: ${started.error}` : 'เริ่ม/เปิดเช็กลิสต์จากแอป',
        organizationId: scope.organizationId,
        storeId: scope.storeId,
        actorUserId: scope.userId,
        context: { templateId, shiftDate, runId: started.data },
      }).catch(() => undefined);
      return started.error !== null ? fail(started.error, 409) : runDetail(scope, started.data);
    }
    case 'ops-answer': {
      const parsed = answerSchema.safeParse(body);
      if (!parsed.success) return fail('คำตอบไม่ถูกต้อง');
      const { runId, itemId, answer, value, note } = parsed.data;
      const denied = await ownItem(scope, runId, itemId);
      if (denied) return denied;
      const saved = await answerChecklistItemAction({ runId, runItemId: itemId, answer, value, note: note || null });
      return saved.ok ? ok({ answer: saved.answer, outOfRange: saved.outOfRange === true }) : fail(saved.error ?? 'บันทึกไม่สำเร็จ', 409);
    }
    case 'ops-photo': {
      const parsed = photoSchema.safeParse(body);
      if (!parsed.success) return fail('รูปไม่ถูกต้องหรือใหญ่เกินไป');
      const { runId, itemId, imageBase64 } = parsed.data;
      const form = new FormData();
      form.set('runId', runId);
      form.set('runItemId', itemId);
      // action ตรวจรอบ/สาขา แปลงเป็น JPEG ใหม่ (ตัดพิกัดในรูป) และเก็บใน bucket ส่วนตัว
      form.set('file', new File([Buffer.from(imageBase64, 'base64')], 'photo.jpg', { type: 'image/jpeg' }));
      const saved = await uploadChecklistPhotoAction(form);
      return saved.ok ? ok({ ok: true }) : fail(saved.error ?? 'แนบรูปไม่สำเร็จ', 409);
    }
    case 'ops-submit': {
      const parsed = runSchema.safeParse(body);
      if (!parsed.success) return fail('รอบเช็กลิสต์ไม่ถูกต้อง');
      const denied = await ownItem(scope, parsed.data.runId);
      if (denied) return denied;
      const sent = await submitChecklistRunAction(parsed.data.runId);
      return sent.ok ? ok({ ok: true }) : fail(sent.error ?? 'ส่งเช็กลิสต์ไม่สำเร็จ', 409);
    }
  }
  return fail('ไม่พบรายการที่เรียก', 404);
}

/** RPC ตรวจบทบาทตามร้านของรอบอยู่แล้ว ที่นี่กันคำขอที่เลือกสาขาหนึ่งแต่ส่งรอบของอีกสาขา (log/แจ้งเตือนจะผิดสาขา) */
async function ownItem(scope: NativeOpsScope, runId: string, itemId?: string): Promise<Result | null> {
  const run = await getChecklistRun(scope.storeId, runId);
  if (run.error !== null) return fail(LOAD_FAILED, 502);
  if (!run.data || (itemId !== undefined && !run.data.items.some((item) => item.id === itemId))) return fail('ไม่พบข้อนี้ในเช็กลิสต์ของสาขา', 404);
  return null;
}
