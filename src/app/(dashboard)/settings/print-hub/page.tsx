import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { summarizeHubStatus } from "@/modules/printing/print-hub";
import { getStorePrintMode } from "@/modules/printing/direct-print-repository";
import { getHubStatus, getStoreHubAuth } from "@/modules/printing/print-hub-repository";
import { listPrinters } from "@/modules/stores/repository";
import {
  saveHubBluetoothPrinterAction,
  saveHubUsbPrinterAction,
  saveNetworkPrinterAction,
} from "../receipt/actions";
import { PrintHubManager } from "./PrintHubManager";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/settings/print-hub");

export const dynamic = "force-dynamic";

export default async function PrintHubSettingsPage() {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("settings.view")) redirect("/dashboard");
  if (!resolved.can("settings.manage_printer") && !resolved.can("settings.manage_store")) {
    redirect("/settings/receipt");
  }

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "store-os-manage.vercel.app";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const serverUrl = `${proto}://${host}`;

  const [statusRes, authRes, printersRes, printMode] = await Promise.all([
    getHubStatus(ctx.storeId),
    getStoreHubAuth(ctx.storeId),
    listPrinters(ctx.storeId, ctx.organizationId),
    getStorePrintMode(ctx.storeId),
  ]);

  const summary = summarizeHubStatus(statusRes.data?.lastSeen ?? null);
  const printers = printersRes.data ?? [];
  // Any printer the Hub can print to: LAN (IP/escpos), Bluetooth-via-Hub, or a
  // USB printer cabled to the cashier PC (printed through the Windows spooler).
  const printablePrinters = printers.filter(
    (printer) =>
      ((printer.type === "ip" || printer.type === "escpos") && printer.ipAddress) ||
      (printer.type === "bluetooth" && printer.hubBluetoothPort) ||
      (printer.type === "usb" && printer.hubUsbEnabled),
  );
  const defaultPrinter = printablePrinters.find((p) => p.isDefault) ?? printablePrinters[0] ?? null;
  const paperWidth = (defaultPrinter?.paperWidth ?? "80mm") as "58mm" | "80mm";
  const testPrinter = defaultPrinter ? { id: defaultPrinter.id, paperWidth } : null;

  return (
    <>
    {printMode === "direct" ? (
      <section role="status" className="card mb-4 border-amber-300 bg-amber-50 text-sm text-amber-900">
        <b>ร้านนี้ปิด Print Hub แล้ว</b> — แต่ละเครื่องพิมพ์ตรงด้วยช่องทางของตัวเอง (โปรแกรม StoreOS POS → เครื่องพิมพ์ IP, แอปมือถือ → Bluetooth, เบราว์เซอร์ → Bluetooth/USB)
        <br />
        Print Hub ที่ยังติดตั้งอยู่บนเครื่องร้านจะไม่พิมพ์อะไรอีก ถอนการติดตั้งได้ (ดับเบิลคลิก uninstall.cmd ในโฟลเดอร์ Print Hub
        หรือถอน StoreOS Launcher ตัวเก่า) · กลับไปใช้ Print Hub ได้ที่{" "}
        <a href="/settings/receipt" className="font-semibold underline">วิธีพิมพ์ของร้าน</a>
      </section>
    ) : null}
    <PrintHubManager
      hubDisabled={printMode === "direct"}
      serverUrl={serverUrl}
      storeId={ctx.storeId}
      storeName={ctx.storeName}
      hasToken={Boolean(authRes.data?.tokenHash)}
      testPrinter={testPrinter}
      printers={printers}
      paperWidth={paperWidth}
      initialStatus={{
        online: summary.online,
        secondsAgo: summary.secondsAgo,
        pendingJobs: statusRes.data?.pendingJobs ?? 0,
        claimedJobs: statusRes.data?.claimedJobs ?? 0,
        unknownJobs: statusRes.data?.unknownJobs ?? 0,
        failedJobs: statusRes.data?.failedJobs ?? 0,
        unknownJobList: statusRes.data?.unknownJobList ?? [],
        devices: statusRes.data?.devices ?? [],
      }}
      loadError={statusRes.error?.userMessage ?? null}
      saveNetworkPrinterAction={saveNetworkPrinterAction}
      saveHubBluetoothPrinterAction={saveHubBluetoothPrinterAction}
      saveHubUsbPrinterAction={saveHubUsbPrinterAction}
    />
    </>
  );
}
