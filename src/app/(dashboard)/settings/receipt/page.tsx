import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getReceiptSettings } from "@/modules/settings/repository";
import { listPrinters } from "@/modules/stores/repository";
import { ReceiptSettingsForm } from "./ReceiptSettingsForm";
import { ReceiptTests } from "./ReceiptTests";
import { PrinterConnect } from "./PrinterConnect";
import { saveHubBluetoothPrinterAction, saveNetworkPrinterAction } from "./actions";
import { PrintModeCard } from "./PrintModeCard";
import { PrinterLayoutCard } from "./PrinterLayoutCard";
import { getStorePrintMode } from "@/modules/printing/direct-print-repository";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/settings/receipt");

export const dynamic = "force-dynamic";

export default async function ReceiptSettingsPage() {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("settings.view")) redirect("/dashboard");
  if (!resolved.can("settings.manage_store") && !resolved.can("settings.manage_printer")) redirect("/settings/store");

  const settingsRes = await getReceiptSettings(ctx.storeId, ctx.organizationId);
  const printersRes = await listPrinters(ctx.storeId, ctx.organizationId);
  const printMode = await getStorePrintMode(ctx.storeId);
  const canEdit = resolved.can("settings.manage_store");

  return (
    <div className="page-shell">
      {canEdit && (
        <ReceiptSettingsForm
          settings={settingsRes.data}
          storeName={ctx.storeName}
          canEdit={canEdit}
          organizationId={ctx.organizationId}
          storeId={ctx.storeId}
        />
      )}
      <PrintModeCard mode={printMode} canEdit={resolved.can("settings.manage_printer")} />
      <PrinterConnect
        printers={printersRes.data}
        printerLoadError={printersRes.error?.userMessage ?? null}
        storeName={settingsRes.data?.storeName ?? ctx.storeName}
        paperWidth={settingsRes.data?.paperWidth === "58mm" ? "58mm" : "80mm"}
        saveNetworkPrinterAction={saveNetworkPrinterAction}
        saveHubBluetoothPrinterAction={saveHubBluetoothPrinterAction}
      />
      <PrinterLayoutCard printers={printersRes.data ?? []} canEdit={resolved.can("settings.manage_printer")} />
      {canEdit && (
        <ReceiptTests
          promptpayConfigured={Boolean(settingsRes.data?.promptpayId)}
          storeName={settingsRes.data?.storeName ?? ctx.storeName}
          paperWidth={settingsRes.data?.paperWidth === "58mm" ? "58mm" : "80mm"}
          printers={printersRes.data}
        />
      )}
    </div>
  );
}
