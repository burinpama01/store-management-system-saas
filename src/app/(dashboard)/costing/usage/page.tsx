import { listProducts } from "@/modules/catalog/repository";
import { loadCostingWorkspace } from "@/modules/costing/repository";
import { loadUsageReport, loadUsageSetup } from "@/modules/costing/usage-repository";
import { parseUsageRange, usageDaysDone, usageReadiness, usageReportWindow, type UsageProduct } from "@/modules/costing/usage";
import { getInventoryAccess } from "@/modules/inventory/access";
import { storeDayRange } from "@/shared/utils/datetime";
import { pageMetadata } from "@/shared/navigation/page-titles";
import { CostingHeader, CostingLocked } from "../CostingChrome";
import { UsageManager } from "./UsageManager";

export const metadata = pageMetadata("/costing/usage");

export const dynamic = "force-dynamic";

export default async function CostingUsagePage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const [{ ctx, decision }, params] = await Promise.all([getInventoryAccess(), searchParams]);
  if (!decision.allowed) return <CostingLocked message={decision.message} />;

  const [setup, workspace, productsRes] = await Promise.all([
    loadUsageSetup(ctx.storeId),
    loadCostingWorkspace(ctx.storeId),
    listProducts(ctx.storeId, { includeInactive: false }),
  ]);
  if (!setup.data) return <CostingLocked message={setup.error} />;
  if (!workspace.data || !productsRes.data) return <CostingLocked message={workspace.error ?? "โหลดเมนูไม่สำเร็จ"} />;

  const now = new Date();
  const range = parseUsageRange(params.range);
  const { status, stations, madeProducts } = setup.data;
  const today = storeDayRange(ctx.storeTimezone, now, ctx.reportDayStartHour);
  const window = usageReportWindow(range, status, today.from, now);
  const report = window ? await loadUsageReport(ctx.storeId, window) : null;

  const stationByProduct = new Map(madeProducts.map((p) => [p.id, p.stationId]));
  const products: UsageProduct[] = productsRes.data
    .filter((p) => stationByProduct.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, stationId: stationByProduct.get(p.id) ?? null, modifierGroups: p.modifierGroups }));

  return (
    <section className="page-shell max-w-5xl space-y-5">
      <CostingHeader
        active="/costing/usage"
        title="การใช้วัตถุดิบ"
        description="จดว่าแต่ละบิลใช้วัตถุดิบไปเท่าไรตามสูตร เพื่อเทียบกับของจริงก่อน — ยังไม่ตัดยอดคลัง"
      />
      <UsageManager
        enabled={status.enabled}
        startedAt={status.startedAt}
        daysDone={usageDaysDone(status, now)}
        canToggle={decision.canToggle}
        stations={stations}
        readiness={usageReadiness({ ...workspace.data, products, stations })}
        range={range}
        report={report?.data ?? null}
        reportError={report?.error ?? null}
        timeZone={ctx.storeTimezone}
      />
    </section>
  );
}
