// ข้อมูลเสริมบนใบเสร็จของแอป POS (เลขคิวของวัน, แคชเชียร์, โต๊ะ, VAT, แต้ม/ภารกิจของลูกค้า) — ทุกฟิลด์ optional:
// ดึงไม่ได้ก็พิมพ์ใบเสร็จได้ตามปกติ ไม่ทำให้ order-detail ล้ม
import { getReceiptSettings } from '@/modules/stores/repository';
import { createSupabaseServerClient, createSupabaseServiceClient } from '@/server/integrations/supabase/server';
import { storeDateTimeToUtc, toStoreDateTimeLocal } from '@/shared/utils/datetime';
import type { Order } from '@/modules/pos/types';
import type { NativeReceiptExtras } from './workflow-contracts';
import { satang } from './catalog';
import { missionReceiptRows } from '@/modules/printing/mission-lines';

/** VAT ที่รวมอยู่ในราคา (สูตรเดียวกับใบเสร็จเว็บ) เป็นสตางค์ */
export function vatBreakdown(totalSatang: number, ratePercent: number): NativeReceiptExtras['vat'] {
  if (!Number.isFinite(ratePercent) || ratePercent <= 0 || ratePercent > 100 || !Number.isSafeInteger(totalSatang)) return undefined;
  const vatSatang = Math.round((totalSatang * ratePercent) / (100 + ratePercent));
  return { ratePercent, vatSatang, beforeVatSatang: totalSatang - vatSatang };
}

/** เวลาเริ่มวัน (เที่ยงคืนตามเวลาร้าน) ของวันที่ออร์เดอร์นี้ถูกสร้าง เป็น UTC ISO */
export function storeDayStart(createdAt: string, timeZone: string): string | null {
  const local = toStoreDateTimeLocal(createdAt, timeZone);
  return /^\d{4}-\d{2}-\d{2}/.test(local) ? storeDateTimeToUtc(`${local.slice(0, 10)}T00:00`, timeZone) : null;
}

/**
 * ออร์เดอร์ที่เท่าไหร่ของวัน (ตามเวลาร้าน) นับทุกบิลยกเว้นร่าง รวมบิลนี้ — บิลที่ created_at ตรงกัน
 * (สองหน้าต่างขายพร้อมกัน) เรียงต่อด้วย id เพื่อไม่ให้ได้เลขคิวซ้ำกัน
 */
async function queueNumber(order: Order, timeZone: string): Promise<number | undefined> {
  const start = storeDayStart(order.createdAt, timeZone);
  if (!start) return undefined;
  const client = await createSupabaseServerClient();
  const today = () => client.from('orders').select('id', { count: 'exact', head: true }).eq('store_id', order.storeId).neq('status', 'draft');
  const [before, same] = await Promise.all([
    today().gte('created_at', start).lt('created_at', order.createdAt),
    today().eq('created_at', order.createdAt).lte('id', order.id),
  ]);
  if (before.error || same.error) return undefined;
  const queue = (before.count ?? 0) + (same.count ?? 0);
  return queue > 0 ? queue : undefined;
}

/**
 * ชื่อพนักงานจากโปรไฟล์ของร้านเท่านั้น — ไม่เรียก Auth Admin API ทุกครั้งที่เปิดใบเสร็จ (ช้า/rate limit)
 * และไม่ใช้อีเมล (ใบเสร็จอยู่กับลูกค้า); ไม่มีชื่อในโปรไฟล์ = ไม่พิมพ์บรรทัดแคชเชียร์
 */
async function cashierName(order: Order): Promise<string | undefined> {
  if (!order.cashierId) return undefined;
  const db = await createSupabaseServiceClient();
  const profile = await db.from('employee_profiles').select('display_name').eq('store_id', order.storeId).eq('user_id', order.cashierId).maybeSingle();
  const display = (profile.data as { display_name?: string | null } | null)?.display_name?.trim();
  return display ? display.slice(0, 40) : undefined;
}

const finitePoints = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * แต้มบนใบเสร็จ — กติกาเดียวกับใบเสร็จเว็บ (printing/receipt-lines.ts): พิมพ์เมื่อบิลได้แต้ม > 0
 * และพิมพ์แต้มคงเหลือเฉพาะเมื่อได้แต้ม (บิลไม่ได้แต้มไม่โชว์ยอดคงเหลือของลูกค้า)
 */
export function receiptLoyalty(order: Pick<Order, 'loyaltyPointsEarned' | 'loyaltyPointsBalance'>): NativeReceiptExtras['loyalty'] {
  const earned = order.loyaltyPointsEarned;
  if (!finitePoints(earned) || earned <= 0) return undefined;
  const balance = order.loyaltyPointsBalance;
  return { pointsEarned: earned, ...(finitePoints(balance) ? { pointsBalance: balance } : {}) };
}

export async function receiptExtras(order: Order, timeZone = 'Asia/Bangkok'): Promise<NativeReceiptExtras> {
  const [queue, cashier, settings] = await Promise.all([
    queueNumber(order, timeZone).catch(() => undefined),
    cashierName(order).catch(() => undefined),
    getReceiptSettings(order.storeId).catch(() => null),
  ]);
  const vat = settings?.data?.showVatBreakdown ? vatBreakdown(satang(order.total), settings.data.vatRate) : undefined;
  const loyalty = receiptLoyalty(order);
  const missions = missionReceiptRows(order.missionProgress);
  return {
    ...(queue ? { queueNumber: queue } : {}),
    ...(cashier ? { cashierName: cashier } : {}),
    ...(order.tableNumber ? { tableNumber: order.tableNumber } : {}),
    ...(vat ? { vat } : {}),
    ...(loyalty ? { loyalty } : {}),
    ...(missions.length ? { missions } : {}),
  };
}
