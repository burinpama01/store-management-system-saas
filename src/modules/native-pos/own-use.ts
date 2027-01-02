import { z } from 'zod';
import { logSystemEvent } from '@/modules/system/event-log';
import { createSupabaseServiceClient } from '@/server/integrations/supabase/server';
import type { NativeOwnUse, NativeOwnUseSaved } from './stock-contracts';
import { canOpenStock, rpc, stockError, type NativeStockScope } from './stock';

/**
 * ของใช้เอง (พนักงานหรือเจ้าของกินเองใช้เอง) ในแอป POS
 * - ไม่ใช่การขาย: ไม่สร้างออเดอร์ ไม่เข้ายอดขาย ไม่แตะเงินสด
 * - ต้องเลือกชื่อคนกินทุกครั้ง · ฐานข้อมูลตรวจสิทธิ์ สาขา และคิดวัตถุดิบตามสูตรเอง
 */
type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (error: string, status = 400): Result => ({ status, body: { error } });

export const OWN_USE_ROUTES = { 'own-use': 'GET', 'own-use-save': 'POST', 'own-use-cancel': 'POST' } as const;

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const menu = z.object({ productId: uuid, variantId: uuid.nullable(), optionIds: z.array(uuid).max(100), quantity: z.number().int().min(1).max(100) }).strict();
const ingredient = z.object({ ingredientId: uuid, quantity: z.number().positive().max(999_999) }).strict();
const saveSchema = z.object({
  requestId: z.string().uuid(),
  consumerId: uuid,
  ownCup: z.boolean(),
  note: z.string().trim().max(200),
  items: z.array(z.union([menu, ingredient])).min(1).max(30),
}).strict();

/** ปุ่มใช้เองขึ้นเมื่อสาขาเปิดคลังและเปิดบันทึกการใช้วัตถุดิบแล้ว */
export async function ownUseAvailable(scope: Pick<NativeStockScope, 'storeId' | 'can'>, hasFeature: boolean): Promise<boolean> {
  if (!hasFeature || !canOpenStock(scope)) return false;
  // recipe_stock_mode ยังไม่อยู่ใน database.types
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: any = await createSupabaseServiceClient();
  const { data } = await db.from('stores').select('inventory_enabled, recipe_stock_mode').eq('id', scope.storeId).maybeSingle();
  return !!data?.inventory_enabled && ['record', 'deduct'].includes(data.recipe_stock_mode);
}

async function log(scope: NativeStockScope, action: string, message: string, context: Record<string, unknown>, level: 'info' | 'warn' = 'info') {
  await logSystemEvent({ level, source: 'native-pos.own-use', action, message, organizationId: scope.organizationId, storeId: scope.storeId, actorUserId: scope.userId, context }).catch(() => undefined);
}

export async function nativeOwnUse(operation: string, body: unknown, scope: NativeStockScope): Promise<Result> {
  if (!canOpenStock(scope)) return fail('ไม่มีสิทธิ์บันทึกของใช้เอง', 403);
  switch (operation) {
    case 'own-use': {
      const sheet = await rpc<NativeOwnUse>('ingredient_own_use_sheet', { p_store_id: scope.storeId });
      return sheet.error !== null ? stockError(sheet.error) : ok(sheet.data);
    }
    case 'own-use-save': {
      const parsed = saveSchema.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลของใช้เองไม่ถูกต้อง');
      const input = parsed.data;
      const saved = await rpc<NativeOwnUseSaved>('ingredient_own_use_create', {
        p_store_id: scope.storeId, p_consumer_id: input.consumerId, p_items: input.items, p_own_cup: input.ownCup, p_note: input.note || null, p_request_id: input.requestId,
      });
      if (saved.error !== null) {
        await log(scope, 'ownUseSave', 'บันทึกของใช้เองไม่สำเร็จ', { requestId: input.requestId, error: saved.error }, 'warn');
        return stockError(saved.error);
      }
      if (!saved.data.repeated) await log(scope, 'ownUseSave', 'บันทึกของใช้เองจากแอป', { requestId: input.requestId, consumerId: input.consumerId, items: input.items.length, ownCup: input.ownCup });
      return ok(saved.data);
    }
    case 'own-use-cancel': {
      const parsed = z.object({ id: uuid }).strict().safeParse(body);
      if (!parsed.success) return fail('ข้อมูลที่ส่งไม่ถูกต้อง');
      const done = await rpc<{ repeated: boolean }>('ingredient_own_use_cancel', { p_store_id: scope.storeId, p_id: parsed.data.id });
      if (done.error !== null) return stockError(done.error);
      if (!done.data.repeated) await log(scope, 'ownUseCancel', 'ยกเลิกของใช้เองจากแอป', { ownUseId: parsed.data.id });
      return ok({ done: true });
    }
  }
  return fail('ไม่พบรายการที่เรียก', 404);
}
