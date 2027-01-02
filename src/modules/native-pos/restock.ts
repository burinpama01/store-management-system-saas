import { z } from 'zod';
import { changeRestockOrderAction, createRestockOrderAction, receiveRestockOrderAction } from '@/app/(dashboard)/costing/restock-actions';
import { getStoreLocalDate } from '@/modules/attendance/date';
import { getInventoryAccess } from '@/modules/inventory/access';
import { BUY_SOURCE_LABELS, type RestockSheet } from '@/modules/inventory/restock-types';
import { getStore } from '@/modules/stores/repository';
import type { NativeRestock } from './stock-contracts';
import { canOpenStock, rpc, stockError, type NativeStockScope } from './stock';

/**
 * ต้องสั่ง / ของที่สั่งแล้วรอ ในแอป POS — ผู้จัดการขึ้นไป (ด่านและ log ชุดเดียวกับหน้าต้องสั่งบนเว็บ)
 * กดสั่งแล้ว/รับแล้วไม่เปลี่ยนยอดสต็อกและไม่ลงเงิน ยอดเพิ่มตอนอนุมัติบิลซื้อ
 */
type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (error: string, status = 400): Result => ({ status, body: { error } });

export const RESTOCK_ROUTES = { restock: 'GET', 'restock-order': 'POST', 'restock-receive': 'POST', 'restock-change': 'POST' } as const;

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const qty = z.number().finite().positive().max(9_999_999_999);
const orderSchema = z.object({ requestId: uuid, ingredientId: uuid, qty, expectedOn: ymd, source: z.enum(['supplier', 'nearby']), note: z.string().trim().max(200) }).strict();
const receiveSchema = z.object({ requestId: uuid, orderId: uuid, qty }).strict();
const changeSchema = z.object({ orderId: uuid, action: z.enum(['reschedule', 'stop']), expectedOn: ymd.nullable() }).strict();
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

async function sheet(scope: NativeStockScope): Promise<Result> {
  const { ctx, decision } = await getInventoryAccess();
  if (!decision.allowed) return fail(decision.message, 403);
  if (ctx.storeId !== scope.storeId) return fail('ไม่มีสิทธิ์ดูรายการที่ต้องสั่งของสาขานี้', 403);
  const [loaded, store] = await Promise.all([rpc<RestockSheet>('ingredient_restock_sheet', { p_store_id: scope.storeId }), getStore(scope.storeId)]);
  if (loaded.error !== null) return stockError(loaded.error);
  if (store.error || !store.data?.timezone) return fail('โหลดข้อมูลร้านไม่สำเร็จ', 502);
  const today = getStoreLocalDate(store.data.timezone);
  const { items, orders, inventoryEnabled } = loaded.data;
  return ok({
    canEdit: decision.canManageSuppliers && inventoryEnabled,
    today,
    buy: items.filter((item) => item.action === 'buy').map(({ ingredientId, name, source, supplierName, leadDays, level, low, minQty, incomingQty, buyQty, lotQty, purchaseUnit, usageUnit, usagePerPurchase }) => ({
      ingredientId, name, source, supplierName, leadDays, level: Math.max(level ?? 0, 0), out: low === 'out', minQty, incomingQty, buyQty: buyQty ?? lotQty, purchaseUnit, usageUnit, usagePerPurchase, expectedOn: addDays(today, source === 'nearby' ? 0 : leadDays),
    })),
    short: items.flatMap(({ ingredientId, name, short, backupNearby, backupNote, purchaseUnit, usageUnit, usagePerPurchase }) =>
      short ? [{ ingredientId, name, expectedOn: short.expectedOn, days: short.days, qty: short.qty, backup: backupNearby, note: backupNote, purchaseUnit, usageUnit, usagePerPurchase }] : []),
    count: items.filter((item) => item.action === 'count').map((item) => item.name),
    orders: orders.map(({ orderId, name, source, supplierName, qty: ordered, receivedQty, expectedOn, overdueDays, note, purchaseUnit, usageUnit, usagePerPurchase }) => ({
      orderId, name, from: supplierName ?? BUY_SOURCE_LABELS[source], qty: ordered, receivedQty, expectedOn, overdueDays, note, purchaseUnit, usageUnit, usagePerPurchase,
    })),
  } satisfies NativeRestock);
}

export async function nativeRestock(operation: string, body: unknown, scope: NativeStockScope): Promise<Result> {
  if (!canOpenStock(scope)) return fail('ไม่มีสิทธิ์ดูสต็อก', 403);
  const done = (result: { error: string | null }) => (result.error ? fail(result.error, 409) : ok({ done: true }));
  switch (operation) {
    case 'restock':
      return sheet(scope);
    case 'restock-order': {
      const parsed = orderSchema.safeParse(body);
      return parsed.success ? done(await createRestockOrderAction({ ...parsed.data, note: parsed.data.note || null })) : fail('จำนวนหรือวันที่ของจะถึงไม่ถูกต้อง');
    }
    case 'restock-receive': {
      const parsed = receiveSchema.safeParse(body);
      return parsed.success ? done(await receiveRestockOrderAction(parsed.data)) : fail('จำนวนที่รับไม่ถูกต้อง');
    }
    case 'restock-change': {
      const parsed = changeSchema.safeParse(body);
      return parsed.success ? done(await changeRestockOrderAction(parsed.data)) : fail('วันที่ของจะถึงไม่ถูกต้อง');
    }
  }
  return fail('ไม่พบรายการที่เรียก', 404);
}
