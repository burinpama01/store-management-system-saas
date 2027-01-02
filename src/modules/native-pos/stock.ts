import { z } from 'zod';
import { logSystemEvent } from '@/modules/system/event-log';
import { createSupabaseServerClient, createSupabaseServiceClient } from '@/server/integrations/supabase/server';
import type { NativeCountEntry, NativeCountReason, NativePendingCount, NativeStock, NativeStockBadge, NativeStockItem } from './stock-contracts';

/**
 * สต็อกวัตถุดิบและการตรวจนับในแอป POS
 * - ทุกคำสั่งผ่าน RPC ingredient_count_* ด้วยเซสชันของผู้ใช้: ฐานข้อมูลตรวจบทบาท สาขา แพ็กเกจ และสวิตช์คลังเอง
 * - พนักงานที่ขายหรือลงเวลาได้นับได้ · จัดหมวด/อนุมัติ = ผู้จัดการขึ้นไป
 * - กรอกยอดไม่เปลี่ยนคลัง ยอดเปลี่ยนตอนอนุมัติเท่านั้น
 */
export interface NativeStockScope { storeId: string; organizationId: string; userId: string; can: (permission: string) => boolean }
type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (error: string, status = 400): Result => ({ status, body: { error } });

export const STOCK_ROUTES = {
  stock: 'GET',
  'stock-badge': 'GET',
  'stock-count': 'POST',
  'stock-decide': 'POST',
  'stock-configure': 'POST',
} as const;
export const canOpenStock = (scope: Pick<NativeStockScope, 'can'>) => scope.can('pos.use') || scope.can('attendance.clock');

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const qty = z.number().finite().min(0).max(9_999_999_999);
const note = z.string().trim().max(200);
/** เหตุที่ยอดขาด — ใช้แยกของเสียในรายงาน (แอปรุ่นเก่าไม่ส่ง) */
const reason = z.enum(['own_use', 'waste', 'bill', 'unknown']);
const countSchema = z.object({ requestId: z.string().uuid(), ingredientId: uuid, side: z.enum(['bar', 'kitchen', 'all']), qty, note, reason: reason.optional() }).strict();
const decideSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  counts: z.array(z.object({ countId: uuid, expectedQty: qty }).strict()).min(1).max(200),
  note,
}).strict();
const configureSchema = z.object({
  items: z.array(z.object({
    ingredientId: uuid,
    frequency: z.enum(['daily', 'weekly', 'monthly']).nullable().optional(),
    minQty: qty.nullable().optional(),
    autoDaily: z.boolean().optional(),
  }).strict().refine((item) => item.frequency !== undefined || item.minQty !== undefined || item.autoDaily !== undefined)).min(1).max(500),
}).strict();

const ERRORS: Array<[string, string, number]> = [
  ['count_inventory_disabled', 'สาขานี้ยังไม่ได้เปิดคลังวัตถุดิบ — เจ้าของหรือแอดมินเปิดได้ที่หน้าคลังวัตถุดิบบนเว็บ', 409],
  ['count_plan_locked', 'แพ็กเกจปัจจุบันยังไม่รวมระบบสต็อก', 403],
  ['count_forbidden', 'ไม่มีสิทธิ์ทำรายการนี้ในสาขานี้', 403],
  ['count_not_authenticated', 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 401],
  ['count_ingredient_not_found', 'ไม่พบวัตถุดิบนี้ในสาขา', 404],
  ['count_not_scheduled', 'วัตถุดิบนี้ยังไม่ได้จัดรอบนับ', 409],
  ['count_invalid_side', 'ฝั่งที่นับไม่ตรงกับวัตถุดิบนี้ กดรีเฟรชแล้วลองใหม่', 409],
  ['count_not_found', 'ไม่พบผลนับนี้ในสาขา', 404],
  ['count_not_pending', 'ผลนับนี้ถูกดำเนินการไปแล้ว กดรีเฟรชเพื่อดูล่าสุด', 409],
  ['count_changed', 'มีคนแก้ยอดนับหลังจากที่เปิดดู กดรีเฟรชแล้วตรวจใหม่', 409],
  ['count_self_approval', 'อนุมัติผลนับของตัวเองไม่ได้ ให้เจ้าของหรือผู้จัดการอีกคนตรวจ', 403],
  ['count_invalid', 'ข้อมูลที่ส่งไม่ถูกต้อง', 400],
  ['own_use_off', 'สาขานี้ยังไม่ได้เปิดบันทึกการใช้วัตถุดิบ — เจ้าของหรือแอดมินเปิดได้บนเว็บ', 409],
  ['own_use_no_person', 'เลือกชื่อคนกินหรือคนใช้ก่อน', 400],
  ['own_use_invalid_qty', 'จำนวนไม่ถูกต้อง', 400],
  ['own_use_item_not_found', 'ไม่พบรายการนี้ในสาขา กดรีเฟรชแล้วลองใหม่', 404],
  ['own_use_not_made', 'มีสินค้าที่ไม่ได้ทำเอง เช่น เครื่องดื่มขวดหรือของฝากขาย บันทึกใช้เองได้เฉพาะเมนูที่ร้านทำ', 409],
  ['own_use_not_found', 'ไม่พบรายการใช้เองนี้ หรือเป็นของคนอื่น', 404],
  ['own_use_too_old', 'ยกเลิกได้เฉพาะรายการของวันนี้ ให้ผู้จัดการยกเลิกแทน', 409],
  ['own_use_invalid', 'ข้อมูลที่ส่งไม่ถูกต้อง', 400],
];
/** ไม่ส่งข้อความ SQL ดิบขึ้นจอ */
export function stockError(raw: string | null | undefined): Result {
  const found = ERRORS.find(([code]) => (raw ?? '').includes(code));
  return found ? fail(found[1], found[2]) : fail('ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง', 502);
}

// RPC ใหม่ยังไม่อยู่ใน database.types (แบบเดียวกับ inventory/repository.ts)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = any;
export async function rpc<T>(name: string, args: Record<string, unknown>): Promise<{ data: T; error: null } | { data: null; error: string }> {
  const db: LooseClient = await createSupabaseServerClient();
  const { data, error } = await db.rpc(name, args);
  return error ? { data: null, error: String(error.message ?? 'unknown') } : { data: data as T, error: null };
}

type RawEntry = { side: NativeCountEntry['side']; qty: number; note: string | null; reason?: NativeCountReason | null; countedBy: string; countedAt: string };
type RawSheet = Omit<NativeStock, 'items' | 'pending'> & {
  items: Array<Omit<NativeStockItem, 'entries'> & { entries: RawEntry[] }>;
  pending: Array<Omit<NativePendingCount, 'entries'> & { entries: RawEntry[] }>;
};

/** ชื่อพนักงานที่นับ — อ่านไม่ได้ก็ยังนับต่อได้ */
export async function counterNames(scope: Pick<NativeStockScope, 'storeId' | 'organizationId'>, userIds: string[]): Promise<Map<string, string>> {
  if (!userIds.length) return new Map();
  try {
    const db: LooseClient = await createSupabaseServiceClient();
    const { data } = await db.from('employee_profiles').select('user_id, display_name').eq('organization_id', scope.organizationId).eq('store_id', scope.storeId).in('user_id', userIds);
    return new Map((data ?? []).filter((row: { display_name: string | null }) => row.display_name?.trim()).map((row: { user_id: string; display_name: string }) => [row.user_id, row.display_name.trim()]));
  } catch { return new Map(); }
}

async function log(scope: NativeStockScope, action: string, message: string, context: Record<string, unknown>, level: 'info' | 'warn' = 'info') {
  await logSystemEvent({ level, source: 'native-pos.stock', action, message, organizationId: scope.organizationId, storeId: scope.storeId, actorUserId: scope.userId, context }).catch(() => undefined);
}

export async function nativeStock(operation: string, body: unknown, scope: NativeStockScope): Promise<Result> {
  if (!canOpenStock(scope)) return fail('ไม่มีสิทธิ์ดูสต็อก', 403);
  switch (operation) {
    case 'stock': {
      const sheet = await rpc<RawSheet>('ingredient_count_sheet', { p_store_id: scope.storeId });
      if (sheet.error !== null) return stockError(sheet.error);
      const rows = [...sheet.data.items, ...sheet.data.pending];
      const names = await counterNames(scope, [...new Set(rows.flatMap((row) => row.entries.map((entry) => entry.countedBy)))]);
      const entries = (list: RawEntry[]): NativeCountEntry[] =>
        list.map(({ countedBy, ...entry }) => ({ ...entry, countedByName: names.get(countedBy) ?? 'พนักงาน', mine: countedBy === scope.userId }));
      return ok({
        enabled: sheet.data.enabled,
        canManage: sheet.data.canManage,
        items: sheet.data.items.map((item) => ({ ...item, entries: entries(item.entries) })),
        pending: sheet.data.pending.map((count) => ({ ...count, entries: entries(count.entries) })),
      } satisfies NativeStock);
    }
    case 'stock-badge': {
      const badge = await rpc<NativeStockBadge>('ingredient_count_badge', { p_store_id: scope.storeId });
      return badge.error !== null ? stockError(badge.error) : ok(badge.data);
    }
    case 'stock-count': {
      const parsed = countSchema.safeParse(body);
      if (!parsed.success) return fail('ยอดนับไม่ถูกต้อง');
      const input = parsed.data;
      const saved = await rpc<{ status: string; repeated: boolean }>('ingredient_count_save', {
        p_store_id: scope.storeId, p_ingredient_id: input.ingredientId, p_side: input.side, p_qty: input.qty, p_note: input.note || null, p_request_id: input.requestId,
      });
      if (saved.error !== null) {
        await log(scope, 'stockCount', 'บันทึกยอดนับไม่สำเร็จ', { ingredientId: input.ingredientId, side: input.side, error: saved.error }, 'warn');
        return stockError(saved.error);
      }
      // เหตุผลเป็นข้อมูลเสริมของรายงาน: บันทึกไม่ได้ก็ยังถือว่านับแล้ว
      if (input.reason) {
        const marked = await rpc<boolean>('ingredient_count_set_reason', { p_store_id: scope.storeId, p_ingredient_id: input.ingredientId, p_request_id: input.requestId, p_reason: input.reason });
        if (marked.error !== null) await log(scope, 'stockCountReason', 'บันทึกเหตุที่ของขาดไม่สำเร็จ', { ingredientId: input.ingredientId, error: marked.error }, 'warn');
      }
      if (!saved.data.repeated) await log(scope, 'stockCount', 'บันทึกยอดนับวัตถุดิบจากแอป', { ingredientId: input.ingredientId, side: input.side, qty: input.qty, status: saved.data.status, ...(input.reason ? { reason: input.reason } : {}) });
      return ok({ status: saved.data.status });
    }
    case 'stock-decide': {
      const parsed = decideSchema.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลอนุมัติไม่ถูกต้อง');
      const { decision, counts, note: text } = parsed.data;
      // ทีละรายการ: รายการหนึ่งไม่ผ่านไม่ล้มทั้งชุด และแอปบอกได้ว่าเหลืออะไร
      const failed: Array<{ countId: string; error: string }> = [];
      let done = 0;
      for (const { countId, expectedQty } of counts) {
        const result = await rpc<{ status: string }>('ingredient_count_decide', { p_store_id: scope.storeId, p_count_id: countId, p_decision: decision, p_expected_qty: expectedQty, p_note: text || null });
        if (result.error !== null) failed.push({ countId, error: (stockError(result.error).body as { error: string }).error });
        else if (result.data.status === 'superseded') failed.push({ countId, error: 'มีการปรับยอดหลังจากนับแล้ว ต้องนับใหม่' });
        else done += 1;
      }
      await log(scope, 'stockDecide', decision === 'approve' ? 'อนุมัติผลนับวัตถุดิบจากแอป' : 'ตีกลับผลนับวัตถุดิบจากแอป', { decision, countIds: counts.map((count) => count.countId), done, failed: failed.length }, failed.length ? 'warn' : 'info');
      if (!done) return fail(failed[0].error, 409);
      return ok({ done, failed });
    }
    case 'stock-configure': {
      const parsed = configureSchema.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลรอบนับหรือขั้นต่ำไม่ถูกต้อง');
      const saved = await rpc<number>('ingredient_count_configure', { p_store_id: scope.storeId, p_items: parsed.data.items });
      if (saved.error !== null) {
        await log(scope, 'stockConfigure', 'ตั้งรอบนับไม่สำเร็จ', { count: parsed.data.items.length, error: saved.error }, 'warn');
        return stockError(saved.error);
      }
      await log(scope, 'stockConfigure', 'ตั้งรอบนับ/ขั้นต่ำจากแอป', { items: parsed.data.items });
      return ok({ saved: saved.data });
    }
  }
  return fail('ไม่พบรายการที่เรียก', 404);
}
