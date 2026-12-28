import type { ReceiptData } from "./types";
import type { ReceiptPrintResult } from "./receipt-printer";
/** Stable document snapshot (not printedAt). If contents or total differ, show the new document before printing. */
export function tablePrintFingerprint(data: ReceiptData | null): string | null {
  if (!data) return null;
  const { printedAt: _printedAt, ...meaning } = data;
  return JSON.stringify(meaning);
}
export function tableQuickPrintMessage(result: ReceiptPrintResult): string {
  if (result.hubOnline === false) return "ส่งงานเข้าคิวแล้ว · Print Hub ออฟไลน์ ยังไม่ยืนยันว่าออกกระดาษ";
  if (result.channel === "pdf") return "เปิดหน้าต่างพิมพ์แล้ว · ตรวจการพิมพ์จากเครื่องที่เลือก";
  return "ส่งงานพิมพ์แล้ว · โปรดตรวจว่าออกกระดาษครบ";
}
