import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions, requireFeature } from "@/modules/auth/guards";
import { getCustomerDisplaySettings } from "@/modules/settings/repository";
import { CustomerDisplaySettingsForm } from "./CustomerDisplaySettingsForm";
import { headers } from "next/headers";
import { listStoreDisplayLinks, type StoreDisplayLinkView } from "@/modules/customer-display-link/service";
import { logActionError } from "@/modules/system/event-log";
import { NetworkDisplayLinks } from "./NetworkDisplayLinks";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/settings/customer-display");

export const dynamic = "force-dynamic";

export default async function CustomerDisplaySettingsPage() {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("settings.view")) redirect("/dashboard");
  if (!resolved.can("settings.manage_store")) redirect("/settings/store");
  await requireFeature("customerDisplay");

  const settingsRes = await getCustomerDisplaySettings(ctx.storeId, ctx.organizationId);
  // จอผ่านเครือข่าย (E3) — อ่านไม่ได้ = แสดงรายการว่าง หน้าตั้งค่าโฆษณายังใช้ได้
  let links: StoreDisplayLinkView[] = [];
  try {
    links = await listStoreDisplayLinks(ctx.storeId);
  } catch (error) {
    logActionError({ source: "pos.customer-display", action: "listStoreDisplayLinks", error, storeId: ctx.storeId, organizationId: ctx.organizationId });
  }
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "store-os-manage.vercel.app";
  const origin = `${requestHeaders.get("x-forwarded-proto") ?? "https"}://${host}`;

  return (
    <div className="page-shell space-y-5">
      <NetworkDisplayLinks links={links} origin={origin} />
      <CustomerDisplaySettingsForm
        settings={settingsRes.data}
        storeName={ctx.storeName}
        organizationId={ctx.organizationId}
        storeId={ctx.storeId}
        loadError={settingsRes.error?.userMessage ?? null}
      />
    </div>
  );
}
