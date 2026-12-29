/** Calendar dates in the store timezone; no rolling-hour or UTC-day surprises. */
export const FINANCE_DIRECT_BACK_DAYS = 0;
export function financeDateDisposition(date: string, today: string): 'direct' | 'approval' | 'invalid' {
  const parse = (s: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return NaN;
    const t = Date.parse(s + 'T00:00:00Z');
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s ? t : NaN;
  };
  const diff = (parse(today) - parse(date)) / 86_400_000;
  if (!Number.isFinite(diff) || diff < 0) return 'invalid';
  return diff > FINANCE_DIRECT_BACK_DAYS ? 'approval' : 'direct';
}
export const canApproveFinanceBackdate = (role: string, canManage: boolean) => canManage && (role === 'owner' || role === 'admin');
