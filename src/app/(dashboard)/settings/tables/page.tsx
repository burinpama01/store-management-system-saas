import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { listManagedTables, getStore } from "@/modules/stores/repository";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { DEFAULT_BILLING_STATE, getPlanFeatures } from "@/modules/billing/types";
import { getQrReadiness } from "@/modules/qr-ordering/readiness";
import { loadQrMenuCounts } from "@/modules/qr-ordering/readiness-repository";
import { QrReadinessCard } from "./QrReadinessCard";
import { TablesManager } from "./TablesManager";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/settings/tables");

export const dynamic = "force-dynamic";

export default async function TablesSettingsPage() {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("settings.view")) redirect("/dashboard");
  if (!resolved.can("settings.manage_store")) redirect("/settings/store");

  const [tablesRes, storeRes, h, menuCounts, billing] = await Promise.all([
    listManagedTables(ctx.storeId),
    getStore(ctx.storeId),
    headers(),
    loadQrMenuCounts(ctx.storeId),
    getOrganizationBillingState(ctx.organizationId),
  ]);

  const host = h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const baseUrl = host ? `${proto}://${host}` : "";

  const store = storeRes.data;
  const tables = tablesRes.data ?? [];
  // อ่านข้อมูลไม่ครบ = ไม่แสดงรายการตรวจ ดีกว่าบอกผิดว่ายังไม่พร้อม
  const readiness =
    store && tablesRes.data && menuCounts
      ? getQrReadiness({
          planIncludesQr: getPlanFeatures(billing ?? DEFAULT_BILLING_STATE).qrOrdering,
          qrOrderingEnabled: store.qrOrderingEnabled,
          ...menuCounts,
          usableTables: tables.filter((t) => t.isActive && t.qrEnabled).length,
          qrOrderingMode: store.qrOrderingMode,
          tableOpenPolicy: store.tableOpenPolicy,
        })
      : null;

  return (
    <div className="space-y-4">
      {readiness && <QrReadinessCard readiness={readiness} />}
      <TablesManager tables={tables} storeSlug={store?.slug ?? ""} baseUrl={baseUrl} />
    </div>
  );
}
