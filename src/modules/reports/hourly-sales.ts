import { formatStoreTime } from "@/shared/utils/datetime";

export interface HourlySales {
  /** ต้นชั่วโมงตามเวลาร้าน เช่น "09:00" */
  label: string;
  total: number;
}

const HOUR_MS = 3_600_000;

/**
 * ยอดขายจริงรายชั่วโมงจากบิลที่จ่ายแล้ว — ตั้งแต่ชั่วโมงแรกถึงชั่วโมงสุดท้ายที่มีบิล
 * ชั่วโมงที่ไม่มีบิลเป็น 0 (ไม่ข้าม) คืน [] เมื่อยังไม่มียอด จะได้ไม่วาดกราฟหลอก
 */
export function hourlySales(orders: { paid_at?: string | null; total: number | string | null }[], timeZone: string): HourlySales[] {
  const totals = new Map<number, number>();
  for (const order of orders) {
    const paidAt = Date.parse(order.paid_at ?? "");
    if (Number.isNaN(paidAt)) continue;
    const hour = Math.floor(paidAt / HOUR_MS);
    totals.set(hour, (totals.get(hour) ?? 0) + (Number(order.total) || 0));
  }
  if (![...totals.values()].some((total) => total > 0)) return [];

  const first = Math.min(...totals.keys());
  const last = Math.max(...totals.keys());
  return Array.from({ length: last - first + 1 }, (_, i) => ({
    label: formatStoreTime(new Date((first + i) * HOUR_MS).toISOString(), timeZone),
    total: totals.get(first + i) ?? 0,
  }));
}
