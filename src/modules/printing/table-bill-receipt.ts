import type { TableBill } from "@/app/pos/actions";
import type { ReceiptSettings } from "@/modules/stores/types";
import type { ReceiptData } from "./types";

export type TableBillPrintMode =
  | { status: "unpaid" }
  | {
      status: "paid";
      method: "cash" | "qr_promptpay";
      receivedAmount?: number;
      changeAmount?: number;
    };

/** สร้างข้อมูลใบเสร็จรวมของโต๊ะ (QR orders + ตั๋ว POS) — ใบแจ้งยอด (unpaid, มี QR ชำระ) หรือใบเสร็จรับเงิน */
export function buildTableBillReceipt(
  bill: TableBill,
  settings: ReceiptSettings | null,
  storeName: string,
  mode: TableBillPrintMode,
  hidePromptPayQr = false,
): ReceiptData {
  const items = [
    ...bill.qrOrders.flatMap((order) =>
      order.items
        .filter((item) => !item.voided)
        .map((item) => ({
          name: item.productName,
          variantName: item.variantName,
          modifierNames: item.modifiers.map((m) => m.option.name),
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          note: item.note,
        })),
    ),
    ...bill.tickets.flatMap((ticket) => ticket.items.map((item) => ({ ...item }))),
  ];
  const subtotal = Math.round(items.reduce((sum, item) => sum + item.totalPrice, 0) * 100) / 100;
  const total = bill.grandTotal;
  const discount = Math.max(0, Math.round((subtotal - total) * 100) / 100);
  const unpaid = mode.status === "unpaid";
  return {
    storeName: settings?.storeName || storeName,
    address: settings?.address,
    phone: settings?.phone,
    taxId: settings?.taxId,
    showTaxId: settings?.showTaxId ?? false,
    orderNumber: `TABLE-${bill.tableNumber}`,
    tableNumber: bill.tableNumber,
    items,
    subtotal,
    discount,
    total,
    payments: unpaid
      ? []
      : [
          {
            method: mode.method,
            amount: total,
            receivedAmount: mode.receivedAmount,
            changeAmount: mode.changeAmount,
          },
        ],
    paymentStatus: mode.status,
    vatRate:
      settings && settings.showVatBreakdown && settings.vatRate > 0 ? settings.vatRate : undefined,
    footerText: settings?.footerText,
    headerText: settings?.headerText,
    logoUrl: settings?.logoUrl,
    footerImageUrl: settings?.footerImageUrl,
    // ใบแจ้งยอด: โชว์ QR PromptPay ล็อกยอดให้ลูกค้าสแกนจ่ายที่โต๊ะ; ใบเสร็จรับเงิน: ไม่ต้อง
    showQrPayment: unpaid && !hidePromptPayQr,
    promptpayId: hidePromptPayQr ? undefined : settings?.promptpayId,
    paperWidth: settings?.paperWidth ?? "80mm",
    printCopies: unpaid ? 1 : settings?.printCopies ?? 1,
    printedAt: new Date().toISOString(),
  };
}
