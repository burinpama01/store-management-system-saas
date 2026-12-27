import type { TableBill } from "@/app/pos/actions";
import { resolveKitchenStationScope } from "@/modules/qr-ordering/kitchen-stations";
import type { ReceiptData } from "./types";

type CopyScope = { storeId: string; userId: string; role: string; can: (permission: string) => boolean };
type CopyResult = { ok: true; data: ReceiptData } | { ok: false; status: number; error: string };
const reject = (status: number, error: string): CopyResult => ({ ok: false, status, error });

/**
 * สำเนารายการที่ครัวรับแล้วเท่านั้น (ทั้งออเดอร์ที่เลือก) — ไม่ใช่คำสั่งเตรียมอาหารใหม่
 * ผู้เรียกใช้บิลที่อ่านจาก listTableBillsAction ของ active store ที่ยืนยันสิทธิ์แล้วเท่านั้น
 * การพิมพ์สำเนานี้ไม่ผ่าน claim/dispatch/result ของตั๋วครัวใด ๆ
 */
export async function buildTableKitchenCopyReceipt(
  scope: CopyScope,
  bill: TableBill,
  orderId: string,
  storeName: string,
  paperWidth: ReceiptData["paperWidth"],
): Promise<CopyResult> {
  if (!scope.can("pos.use") || !scope.can("orders.manage_qr")) return reject(403, "ไม่มีสิทธิ์พิมพ์สำเนาครัว");
  if (!(await resolveKitchenStationScope(scope.storeId, scope.userId, scope.role)).canSeeAll) {
    return reject(403, "พนักงานที่ผูกสถานีครัวไม่สามารถพิมพ์สำเนาทั้งออเดอร์ได้");
  }
  const order = bill.qrOrders.find(candidate => candidate.id === orderId && candidate.tableId === bill.tableId);
  if (!order || order.tableBill) return reject(404, "ไม่พบออเดอร์ของโต๊ะนี้");
  if (!["preparing", "ready", "served"].includes(order.prepStatus) ||
      !["open", "pending_payment"].includes(order.status)) {
    return reject(409, "พิมพ์สำเนาได้เฉพาะออเดอร์เดิมที่ครัวรับและยังเปิดอยู่");
  }
  const items = order.items.filter(item => !item.voided).map(item => ({
    name: item.productName, variantName: item.variantName,
    modifierNames: item.modifiers.map(modifier => modifier.option.name), quantity: item.quantity,
    unitPrice: 0, totalPrice: 0, note: item.note,
  }));
  if (!items.length) return reject(409, "ไม่มีรายการที่ยังใช้งานอยู่ในออเดอร์นี้");
  return {
    ok: true,
    data: {
      storeName, orderNumber: order.orderNumber, tableNumber: bill.tableNumber,
      ticketMode: "kitchen", stationName: "สำเนาทั้งออเดอร์ (ทุกสถานี) / COPY — ไม่ใช่คำสั่งครัวใหม่ · ห้ามทำซ้ำ",
      isReprint: true, showTaxId: false, items, subtotal: 0, discount: 0, total: 0,
      payments: [], showQrPayment: false, paperWidth, printCopies: 1,
      printedAt: new Date().toISOString(),
    },
  };
}
