import type { NativeSalesTarget } from '../../../../src/modules/native-pos/parity-contracts';

/** Same refresh as the web bar: every 5 minutes, only while the app is in front (quota). */
export const SALES_TARGET_REFRESH_MS = 5 * 60_000;

const baht = (n: number) => n.toLocaleString('th-TH', { maximumFractionDigits: 0 });

export interface SalesTargetView { sales: string; message: string; percent: number }

/** What the bar shows, worded exactly like the web SalesTargetBar; null = show nothing. */
export function salesTargetView(data: NativeSalesTarget | null): SalesTargetView | null {
  if (!data?.enabled || typeof data.sales !== 'number') return null;
  const unit = data.bonusMode === 'split' ? ' (รวม หารตามคนเข้างาน)' : '/คน';
  const next = data.nextTier ?? null; const top = data.topTier ?? null;
  const goal = next?.minSales ?? top?.minSales ?? data.sales;
  const percent = goal > 0 ? Math.min(100, Math.max(0, Math.round((data.sales / goal) * 100))) : data.sales > 0 ? 100 : 0;
  const message = data.isRecord ? `👑 ทำสถิติสูงสุดของร้าน! โบนัสสถิติ +${data.recordBonus ?? 0}${unit}`
    : next ? `อีก ฿${baht(data.remaining ?? 0)} ถึงโบนัส +${next.amount}${unit}${data.currentBonus ? ` · ตอนนี้ได้ +${data.currentBonus}${unit}` : ''}`
    : `ถึงขั้นสูงสุดแล้ว 🎉 โบนัส +${data.currentBonus ?? 0}${unit}`;
  return { sales: `ยอดขายวันนี้ ฿${baht(data.sales)}`, message, percent };
}
