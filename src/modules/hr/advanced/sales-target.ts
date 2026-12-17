// แถบเป้ายอดขายวันนี้ (R7, R32, R33): ทุกตำแหน่งในสาขาเดียวกันเห็น · เฉพาะ "วันนี้" ดูย้อนหลังไม่ได้
// ใช้ร่วมกันระหว่างเว็บ (/api/hr/sales-target) และแอป POS (parity op sales-target)
// ไม่ได้ซื้อแพ็ก / ไม่ได้เปิดสวิตช์ = { enabled: false } โดยไม่ยิง query ยอดขายเลย
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { getAdvancedPayrollAccess } from "@/modules/hr/advanced/store-payroll";
import { loadDailySales, loadMaxDailySalesBefore } from "@/modules/hr/advanced/repository";
import { businessDate } from "@/modules/hr/advanced/pay-cycle";
import { tierAmountFor } from "@/modules/hr/advanced/income";

export interface SalesTargetPayload {
  enabled: boolean;
  date?: string;
  sales?: number;
  currentBonus?: number;
  nextTier?: { minSales: number; amount: number } | null;
  remaining?: number;
  topTier?: { minSales: number; amount: number } | null;
  isRecord?: boolean;
  recordBonus?: number;
  /** split = ตัวเลขโบนัสเป็นก้อนรวม หารตามคนที่ทำเต็มวัน */
  bonusMode?: "per_person" | "split";
}

// ยอดสถิติก่อนวันนี้เปลี่ยนวันละครั้ง — cache ในหน่วยความจำของ instance กันยิง aggregate ทั้งประวัติทุกครั้ง
const recordCache = new Map<string, { value: number; at: number }>();

export async function loadSalesTarget(
  organizationId: string,
  storeId: string,
  fallbackTimezone?: string | null,
): Promise<SalesTargetPayload> {
  const access = await getAdvancedPayrollAccess(organizationId, storeId);
  const sw = access.settings.switches;
  if (!sw.salesTargetBar || !sw.salesBonus) return { enabled: false };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- อ่านเวลาปิดร้าน
  const db: any = await createSupabaseServiceClient();
  const { data: store } = await db.from("stores").select("timezone, closing_time").eq("id", storeId).maybeSingle();
  const tz: string = store?.timezone ?? fallbackTimezone ?? "Asia/Bangkok";
  const today = businessDate(new Date(), tz, store?.closing_time ?? null);
  const channels = access.settings.salesBonusChannels;

  const sales = (await loadDailySales(storeId, today, today, channels)).get(today) ?? 0;
  const cacheKey = `${storeId}:${today}:${channels.join(",")}`;
  let recordBefore = recordCache.get(cacheKey);
  if (!recordBefore || Date.now() - recordBefore.at > 3_600_000) {
    recordBefore = { value: await loadMaxDailySalesBefore(storeId, today, channels), at: Date.now() };
    recordCache.set(cacheKey, recordBefore);
  }
  const record = Math.max(access.settings.salesRecordBaseline, recordBefore.value);
  const tiers = access.settings.salesBonusTiers;
  const next = tiers.find((t) => t.minSales > sales) ?? null;

  return {
    enabled: true,
    date: today,
    sales,
    currentBonus: tierAmountFor(sales, tiers),
    nextTier: next,
    remaining: next ? Math.max(0, Math.round((next.minSales - sales) * 100) / 100) : 0,
    topTier: tiers[tiers.length - 1] ?? null,
    isRecord: sales > 0 && sales > record && access.settings.salesRecordBonus > 0,
    recordBonus: access.settings.salesRecordBonus,
    bonusMode: access.settings.salesBonusMode,
  };
}
