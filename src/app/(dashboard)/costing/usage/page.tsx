import { listProducts } from "@/modules/catalog/repository";
import { loadCostingWorkspace } from "@/modules/costing/repository";
import { loadOwnUseReport, loadUsageReport, loadUsageSetup, loadWasteReport } from "@/modules/costing/usage-repository";
import { clampToRecording, parseUsageRange, reportWindow, usageDaysDone, usageReadiness, type UsageProduct } from "@/modules/costing/usage";
import { getInventoryAccess } from "@/modules/inventory/access";
import { addCalendarDays, storeDayRange, storeDayStartUtc } from "@/shared/utils/datetime";
import { pageMetadata } from "@/shared/navigation/page-titles";
import { CostingHeader, CostingLocked } from "../CostingChrome";
import { UsageManager } from "./UsageManager";

export const metadata = pageMetadata("/costing/usage");

export const dynamic = "force-dynamic";

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string | undefined): value is string => Boolean(value && YMD.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));

export default async function CostingUsagePage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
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
  const { status, stations, madeProducts } = setup.data;
  const today = storeDayRange(ctx.storeTimezone, now, ctx.reportDayStartHour);
  const dayStart = (date: string) => storeDayStartUtc(date, ctx.storeTimezone, ctx.reportDayStartHour);
  const asked = parseUsageRange(params.range);
  const dates = isDate(params.from) && isDate(params.to) && params.from <= params.to ? { from: params.from, to: params.to } : null;
  const range = asked === "custom" && !dates ? "all" : asked;
  const window = reportWindow(
    range,
    status,
    {
      todayStart: today.from,
      monthStart: dayStart(`${today.date.slice(0, 7)}-01`),
      custom: dates ? { from: dayStart(dates.from), toExclusive: dayStart(addCalendarDays(dates.to, 1)) } : null,
    },
    now,
  );
  const recorded = clampToRecording(window, status);
  // รายชื่อรายคนมีทั้งชื่อและต้นทุน: เจ้าของ/แอดมินเท่านั้น (ฐานข้อมูลตรวจซ้ำ)
  const [report, waste, ownUse] = await Promise.all([
    recorded ? loadUsageReport(ctx.storeId, recorded) : null,
    status.startedAt && window ? loadWasteReport(ctx.storeId, window) : null,
    status.startedAt && window && decision.canToggle ? loadOwnUseReport(ctx.storeId, window) : null,
  ]);

  const stationByProduct = new Map(madeProducts.map((p) => [p.id, p.stationId]));
  const products: UsageProduct[] = productsRes.data
    .filter((p) => stationByProduct.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, stationId: stationByProduct.get(p.id) ?? null, modifierGroups: p.modifierGroups }));

  return (
    <section className="page-shell max-w-5xl space-y-5">
      <CostingHeader
        active="/costing/usage"
        title="การใช้วัตถุดิบ"
        description="จดว่าแต่ละบิลใช้วัตถุดิบไปเท่าไรตามสูตร ตัดยอดคลัง และดูของเสียเป็นบาท"
      />
      <UsageManager
        mode={status.mode}
        inventoryEnabled={status.inventoryEnabled}
        startedAt={status.startedAt}
        deductStartedAt={status.deductStartedAt}
        daysDone={usageDaysDone(status, now)}
        canToggle={decision.canToggle}
        stations={stations}
        readiness={usageReadiness({ ...workspace.data, products, stations })}
        range={range}
        customDates={range === "custom" ? dates : null}
        today={today.date}
        report={report?.data ?? null}
        reportError={report?.error ?? null}
        waste={waste?.data ?? null}
        wasteError={waste?.error ?? null}
        ownUse={ownUse?.data ?? null}
        ownUseError={ownUse?.error ?? null}
        timeZone={ctx.storeTimezone}
      />
    </section>
  );
}
