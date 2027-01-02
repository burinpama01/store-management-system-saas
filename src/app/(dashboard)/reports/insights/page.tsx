import Link from "next/link";
import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { canUseFeature, DEFAULT_BILLING_STATE, explainFeatureLock } from "@/modules/billing/types";
import { storeBusinessDate } from "@/shared/utils/datetime";
import { resolveInsightsRange } from "@/modules/reports/insights";
import { getSalesInsights } from "@/modules/reports/insights-repository";
import { getSideSales } from "@/modules/reports/side-sales-repository";
import { canViewExpenseReport } from "@/modules/reports/expense-report";
import { getExpenseReport } from "@/modules/reports/expense-report-repository";
import { canViewRent } from "@/modules/costing/access-policy";
import { loadBreakEvenBasis } from "@/modules/costing/break-even-repository";
import { InsightsView } from "./InsightsView";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/reports/insights");

export const dynamic = "force-dynamic";

export default async function SalesInsightsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("reports.view")) redirect("/dashboard");

  const billingState = (await getOrganizationBillingState(ctx.organizationId)) ?? DEFAULT_BILLING_STATE;
  if (!canUseFeature(billingState, "advancedReports")) {
    return (
      <div className="page-shell">
        <div className="page-header">
          <div>
            <h1 className="page-title">รายงานเชิงลึก</h1>
            <p className="page-kicker">กราฟยอดขายตามหมวด เมนูขายดี ยอดรายเมนู และคำแนะนำจากระบบ</p>
          </div>
        </div>
        <div className="panel p-5">
          <p className="text-sm font-bold text-[var(--color-text-primary)]">ต้องใช้แพ็กเกจที่มีรายงานขั้นสูง</p>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {explainFeatureLock(billingState, "advancedReports") ?? "แพ็กเกจนี้ยังไม่รองรับรายงานขั้นสูง"}
          </p>
          <Link href="/reports" className="mt-3 inline-block text-sm font-bold text-[var(--color-brand)]">
            ← กลับหน้ารายงาน
          </Link>
        </div>
      </div>
    );
  }

  const params = await searchParams;
  const today = storeBusinessDate(ctx.storeTimezone, new Date(), ctx.reportDayStartHour);
  const range = resolveInsightsRange({ range: params.range, from: params.from, to: params.to }, today);
  const scope = { organizationId: ctx.organizationId, storeId: ctx.storeId, userId: user.id };
  const sideSalesAllowed = canUseFeature(billingState, "sideSalesReport");
  const [result, sides, breakEven, expenses] = await Promise.all([
    getSalesInsights(scope, range.from, range.to),
    // แพ็กเกจต่ำกว่า Premium: ไม่อ่านเลย (ฐานข้อมูลตรวจแพ็กเกจซ้ำอีกชั้น)
    sideSalesAllowed ? getSideSales(scope, range.from, range.to) : { data: null, error: null, locked: true },
    loadBreakEvenBasis(ctx.storeId, canViewRent(ctx.role)),
    // คนที่ไม่ใช่เจ้าของ/แอดมิน: ไม่อ่านและไม่ส่งข้อมูลไปเบราว์เซอร์เลย
    canViewExpenseReport(ctx.role, resolved.can) ? getExpenseReport(scope, range.from, range.to) : null,
  ]);

  // key ผูกกับช่วงวันที่: เปลี่ยนช่วงแล้วช่องวันที่กำหนดเองต้องรีเซ็ตตามค่าใหม่ (App Router เก็บ state ของ client component ไว้)
  return (
    <InsightsView
      key={`${range.from}_${range.to}`}
      preset={range.preset}
      from={range.from}
      to={range.to}
      today={today}
      dayStartHour={ctx.reportDayStartHour}
      data={result.data}
      error={result.error}
      sides={sides}
      breakEven={breakEven}
      expenses={expenses}
    />
  );
}
