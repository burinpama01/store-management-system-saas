"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/modules/auth/guards";
import { logSystemEvent } from "@/modules/system/event-log";
import { getCurrentUser, getUserStores, resolveCurrentStore } from "@/modules/auth/session";
import { normalizeNetworkPrinterEndpoint } from "@/modules/printing/network-printer";
import { validateHubBluetoothPort, validateHubUsbPrinterName } from "@/modules/printing/print-hub";
import { RECEIPT_MESSAGE_MAX_LENGTH } from "@/modules/settings/receipt-limits";
import { upsertReceiptSettings } from "@/modules/settings/repository";
import { clearKitchenFailoverCache } from "@/modules/printing/direct-print-repository";
import {
  upsertHubBluetoothPrinter,
  upsertHubUsbPrinter,
  updatePrinterLayout,
  upsertNetworkPrinter,
} from "@/modules/stores/printer-admin-repository";
import { MAX_FEED_LINES, MAX_TICKET_COPIES } from "@/modules/printing/printer-layout";

/** Accepts only http(s) image URLs within a sane length (Supabase public URL or pasted link). */
function isValidImageUrl(value: string): boolean {
  if (value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

async function getStoreContext() {
  const user = await getCurrentUser();
  if (!user) throw new Error("ไม่มีสิทธิ์เข้าถึง");
  const { organizations, stores, memberships } = await getUserStores();
  const ctx = await resolveCurrentStore(stores, organizations, memberships);
  if (!ctx) throw new Error("ไม่พบข้อมูลร้านค้า");
  return { user, ctx };
}

export async function upsertReceiptSettingsAction(
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  try {
    await requirePermission("settings.manage_store");
    const { user, ctx } = await getStoreContext();

    const storeName = (formData.get("storeName") as string | null)?.trim() ?? "";
    const address = (formData.get("address") as string | null)?.trim() || undefined;
    const phone = (formData.get("phone") as string | null)?.trim() || undefined;
    const taxId = (formData.get("taxId") as string | null)?.trim() || undefined;
    const showTaxId = formData.get("showTaxId") === "1";
    const showQrPayment = formData.get("showQrPayment") === "1";
    const promptpayId = (formData.get("promptpayId") as string | null)?.trim() || undefined;
    const headerText = (formData.get("headerText") as string | null)?.trim() || undefined;
    const footerText = (formData.get("footerText") as string | null)?.trim() || undefined;
    const logoUrl = (formData.get("logoUrl") as string | null)?.trim() || undefined;
    const footerImageUrl = (formData.get("footerImageUrl") as string | null)?.trim() || undefined;
    const footerImageLabel = (formData.get("footerImageLabel") as string | null)?.trim().slice(0, 80) || undefined;
    const hideFooterImageWithSystemQr = formData.get("hideFooterImageWithSystemQr") === "on";
    const autoPrintReceipt = formData.get("autoPrintReceipt") === "1";
    const autoPrintStationTickets = formData.get("autoPrintStationTickets") === "1";
    const kitchenFailoverRaw = formData.get("kitchenFailover");
    const kitchenFailover = kitchenFailoverRaw === "on" ? true : kitchenFailoverRaw === "off" ? false : null;
    const paperWidth = formData.get("paperWidth") as "58mm" | "80mm" | null;
    const printCopiesRaw = formData.get("printCopies") as string | null;
    const showVatBreakdown = formData.get("showVatBreakdown") === "1";
    const vatRateRaw = (formData.get("vatRate") as string | null)?.trim() ?? "7";

    if (!storeName) return { error: "กรุณาระบุชื่อร้านในใบเสร็จ" };
    if (storeName.length > 100) return { error: "ชื่อร้านในใบเสร็จยาวเกิน 100 ตัวอักษร" };
    if (taxId && (taxId.length > 13 || !/^\d+$/.test(taxId)))
      return { error: "เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข ไม่เกิน 13 หลัก" };
    if (promptpayId && (promptpayId.length > 13 || !/^\d+$/.test(promptpayId)))
      return { error: "PromptPay ID ต้องเป็นตัวเลข ไม่เกิน 13 หลัก" };
    if (showQrPayment && !promptpayId) return { error: "กรุณาระบุหมายเลข PromptPay" };
    if (headerText && headerText.length > RECEIPT_MESSAGE_MAX_LENGTH)
      return { error: `ข้อความส่วนหัวยาวเกิน ${RECEIPT_MESSAGE_MAX_LENGTH} ตัวอักษร` };
    if (footerText && footerText.length > RECEIPT_MESSAGE_MAX_LENGTH)
      return { error: `ข้อความส่วนท้ายยาวเกิน ${RECEIPT_MESSAGE_MAX_LENGTH} ตัวอักษร` };
    if (logoUrl && !isValidImageUrl(logoUrl)) return { error: "ลิงก์โลโก้หัวใบเสร็จไม่ถูกต้อง" };
    if (footerImageUrl && !isValidImageUrl(footerImageUrl)) return { error: "ลิงก์รูปท้ายใบเสร็จไม่ถูกต้อง" };
    if (!paperWidth || !["58mm", "80mm"].includes(paperWidth))
      return { error: "ความกว้างกระดาษไม่ถูกต้อง" };
    const printCopies = parseInt(printCopiesRaw ?? "", 10);
    if (!Number.isInteger(printCopies) || printCopies < 1 || printCopies > 5)
      return { error: "จำนวนสำเนาต้องอยู่ระหว่าง 1–5" };
    const vatRate = Number(vatRateRaw || "7");
    if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100)
      return { error: "อัตรา VAT ต้องอยู่ระหว่าง 0–100" };

    const result = await upsertReceiptSettings(ctx.storeId, ctx.organizationId, {
      storeName,
      address,
      phone,
      taxId,
      showTaxId,
      showQrPayment,
      promptpayId,
      headerText,
      footerText,
      logoUrl,
      footerImageUrl,
      footerImageLabel,
      hideFooterImageWithSystemQr,
      autoPrintReceipt,
      autoPrintStationTickets,
      kitchenFailover,
      paperWidth,
      printCopies,
      showVatBreakdown,
      vatRate,
    });

    if (result.error) return { error: result.error.userMessage };

    clearKitchenFailoverCache(ctx.storeId);
    // ครัวสำรอง (R3b) — log ทุกครั้งที่บันทึก ให้ผู้ดูแลเห็นว่าร้านตั้งเปิด/ปิดเมื่อไร
    void logSystemEvent({
      level: "info",
      source: "printing.direct",
      action: "kitchen_failover_saved",
      message: `ตั้งค่าครัวสำรอง: ${kitchenFailover === null ? "อัตโนมัติ" : kitchenFailover ? "เปิด" : "ปิด"}`,
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      actorUserId: user.id,
      context: { kitchenFailover },
    });
    revalidatePath("/settings/receipt");
    return { error: null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

export async function saveNetworkPrinterAction(
  _prev: { error: string | null; saved?: boolean },
  formData: FormData,
): Promise<{ error: string | null; saved?: boolean }> {
  try {
    await requirePermission("settings.manage_printer");
    const { ctx } = await getStoreContext();

    const id = (formData.get("printerId") as string | null)?.trim() || undefined;
    const name = (formData.get("name") as string | null)?.trim() ?? "";
    const ipAddress = (formData.get("ipAddress") as string | null)?.trim() ?? "";
    const portRaw = (formData.get("port") as string | null)?.trim() ?? "";
    const paperWidthRaw = (formData.get("paperWidth") as string | null)?.trim() ?? "";
    const isDefault = formData.get("isDefault") === "on";

    if (!name) return { error: "กรุณาระบุชื่อเครื่องพิมพ์" };
    if (!ipAddress) return { error: "กรุณาระบุ IP เครื่องพิมพ์" };
    const port = portRaw ? Number(portRaw) : 9100;
    if (!Number.isInteger(port)) return { error: "พอร์ตต้องเป็นตัวเลขจำนวนเต็ม" };
    if (paperWidthRaw !== "58mm" && paperWidthRaw !== "80mm") return { error: "ขนาดกระดาษไม่ถูกต้อง" };

    let endpoint: { host: string; port: number };
    try {
      endpoint = normalizeNetworkPrinterEndpoint({ host: ipAddress, port });
    } catch {
      return { error: "IP/พอร์ตไม่ถูกต้อง ต้องเป็น Private LAN เช่น 192.168.x.x, 10.x.x.x หรือ 172.16-31.x.x" };
    }

    const result = await upsertNetworkPrinter(ctx.storeId, ctx.organizationId, {
      id,
      name,
      ipAddress: endpoint.host,
      port: endpoint.port,
      paperWidth: paperWidthRaw,
      isDefault,
    });
    if (result.error) return { error: result.error.userMessage };

    clearKitchenFailoverCache(ctx.storeId); // เครื่องหลักอาจเปลี่ยน
    revalidatePath("/settings/receipt");
    return { error: null, saved: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

/**
 * บันทึกเครื่องพิมพ์ USB ที่เสียบกับพีซีแคชเชียร์และพิมพ์ผ่าน Print Hub.
 * ช่อง windowsPrinterName ว่าง = ให้ Hub ตรวจจับเครื่องพิมพ์ USB ที่เสียบอยู่เองทุกครั้ง
 * (ย้ายพอร์ต/เปลี่ยนสายแล้วไม่ต้องมาตั้งค่าใหม่ — โจทย์หลักของฟีเจอร์นี้)
 */
export async function saveHubUsbPrinterAction(
  _prev: { error: string | null; saved?: boolean },
  formData: FormData,
): Promise<{ error: string | null; saved?: boolean }> {
  try {
    await requirePermission("settings.manage_printer");
    const { ctx } = await getStoreContext();

    const id = (formData.get("printerId") as string | null)?.trim() || undefined;
    const name = (formData.get("name") as string | null)?.trim() ?? "";
    const windowsPrinterNameRaw = (formData.get("windowsPrinterName") as string | null)?.trim() ?? "";
    const paperWidthRaw = (formData.get("paperWidth") as string | null)?.trim() ?? "";
    const isDefault = formData.get("isDefault") === "on";

    if (!name) return { error: "กรุณาระบุชื่อเครื่องพิมพ์" };
    if (paperWidthRaw !== "58mm" && paperWidthRaw !== "80mm") return { error: "ขนาดกระดาษไม่ถูกต้อง" };

    const usbCheck = validateHubUsbPrinterName(windowsPrinterNameRaw);
    if (usbCheck.error) return { error: usbCheck.error };

    const result = await upsertHubUsbPrinter(ctx.storeId, ctx.organizationId, {
      id,
      name,
      windowsPrinterName: usbCheck.device ?? null,
      paperWidth: paperWidthRaw,
      isDefault,
    });
    if (result.error) {
      await logSystemEvent({
        level: "error",
        source: "printing.hub-usb",
        action: "saveHubUsbPrinterAction",
        message: "บันทึกเครื่องพิมพ์ USB ผ่าน Print Hub ไม่สำเร็จ",
        organizationId: ctx.organizationId,
        storeId: ctx.storeId,
        context: { printerName: name, autoDetect: !usbCheck.device },
      });
      return { error: result.error.userMessage };
    }

    // เส้นทางสำเร็จก็ต้องมี log (กฎ: ฟีเจอร์ใหม่ต้องบันทึกทั้งสำเร็จและล้มเหลว)
    await logSystemEvent({
      level: "info",
      source: "printing.hub-usb",
      action: "saveHubUsbPrinterAction",
      message: usbCheck.device
        ? "ตั้งค่าเครื่องพิมพ์ USB ผ่าน Print Hub (ระบุชื่อเครื่องพิมพ์)"
        : "ตั้งค่าเครื่องพิมพ์ USB ผ่าน Print Hub (โหมดตรวจจับอัตโนมัติ)",
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      context: {
        printerId: result.data?.id ?? null,
        printerName: name,
        windowsPrinterName: usbCheck.device,
        autoDetect: !usbCheck.device,
        isDefault,
      },
    });

    revalidatePath("/settings/receipt");
    revalidatePath("/settings/print-hub");
    return { error: null, saved: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

export async function saveHubBluetoothPrinterAction(
  _prev: { error: string | null; saved?: boolean },
  formData: FormData,
): Promise<{ error: string | null; saved?: boolean }> {
  try {
    await requirePermission("settings.manage_printer");
    const { ctx } = await getStoreContext();

    const id = (formData.get("printerId") as string | null)?.trim() || undefined;
    const name = (formData.get("name") as string | null)?.trim() ?? "";
    const comPortRaw = (formData.get("comPort") as string | null)?.trim() ?? "";
    const paperWidthRaw = (formData.get("paperWidth") as string | null)?.trim() ?? "";
    const isDefault = formData.get("isDefault") === "on";

    if (!name) return { error: "กรุณาระบุชื่อเครื่องพิมพ์" };
    if (paperWidthRaw !== "58mm" && paperWidthRaw !== "80mm") return { error: "ขนาดกระดาษไม่ถูกต้อง" };

    const portCheck = validateHubBluetoothPort(comPortRaw);
    if (portCheck.error || !portCheck.device) {
      return { error: portCheck.error ?? "พอร์ต COM ไม่ถูกต้อง" };
    }

    const result = await upsertHubBluetoothPrinter(ctx.storeId, ctx.organizationId, {
      id,
      name,
      comPort: portCheck.device,
      paperWidth: paperWidthRaw,
      isDefault,
    });
    if (result.error) return { error: result.error.userMessage };

    clearKitchenFailoverCache(ctx.storeId); // เครื่องหลักอาจเปลี่ยน
    revalidatePath("/settings/receipt");
    return { error: null, saved: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

/**
 * R3d — ตั้งค่าต่อเครื่องพิมพ์: บรรทัดว่างเพิ่มก่อนตัด (0–10) และจำนวนสำเนาตั๋วครัว (1–5)
 * ค่าว่าง = ค่าเริ่มต้น (ไม่เพิ่มบรรทัด / 1 ใบ)
 */
export async function savePrinterLayoutAction(
  _prev: { error: string | null; saved?: boolean },
  formData: FormData,
): Promise<{ error: string | null; saved?: boolean }> {
  try {
    await requirePermission("settings.manage_printer");
    const { user, ctx } = await getStoreContext();

    const printerId = (formData.get("printerId") as string | null)?.trim() ?? "";
    if (!printerId) return { error: "ไม่พบเครื่องพิมพ์" };
    const parse = (key: string, min: number, max: number, label: string): number | null | string => {
      const raw = (formData.get(key) as string | null)?.trim() ?? "";
      if (!raw) return null;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < min || n > max) return `${label}ต้องเป็นตัวเลข ${min}–${max}`;
      return n;
    };
    const feedLines = parse("feedLines", 0, MAX_FEED_LINES, "บรรทัดว่าง");
    if (typeof feedLines === "string") return { error: feedLines };
    const ticketCopies = parse("ticketCopies", 1, MAX_TICKET_COPIES, "จำนวนสำเนาตั๋วครัว");
    if (typeof ticketCopies === "string") return { error: ticketCopies };

    const result = await updatePrinterLayout(ctx.storeId, ctx.organizationId, {
      printerId,
      feedLines: feedLines === 0 ? null : feedLines,
      ticketCopies: ticketCopies === 1 ? null : ticketCopies,
    });
    if (result.error) return { error: result.error.userMessage };
    if (!result.data) return { error: "ไม่พบเครื่องพิมพ์ของร้านนี้" };

    clearKitchenFailoverCache(ctx.storeId); // เครื่องหลักที่แคชไว้มีค่าบรรทัดว่าง/สำเนาเก่า
    void logSystemEvent({
      level: "info",
      source: "printing.settings",
      action: "printer_layout_saved",
      message: `ตั้งค่าเครื่องพิมพ์ "${result.data.name}": บรรทัดว่าง +${feedLines ?? 0} · สำเนาตั๋วครัว ${ticketCopies ?? 1}`,
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      actorUserId: user.id,
      context: { printerId, feedLines, ticketCopies },
    });
    revalidatePath("/settings/receipt");
    return { error: null, saved: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}
