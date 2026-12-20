// ออเดอร์ QR ใหม่ที่ครัวยังไม่รับ (สำหรับ dialog แจ้งเตือน) — ทางสำรองแบบ polling คู่กับ realtime
// เหมือน /api/connect/pending: บางจอ (เช่น POS) realtime ของ orders ไม่ส่งเหตุการณ์มา dialog เลยไม่เด้ง
// คิวรีอยู่ที่ listPendingQrOrders (ใช้ร่วมกับแอป POS) — กรองขอบเขตสถานีครัวฝั่งเซิร์ฟเวอร์เอง ไม่เชื่อค่าจาก client
import { getOptionalResolvedCurrentPermissions } from "@/modules/auth/guards";
import { listPendingQrOrders } from "@/modules/qr-ordering/pending-qr-orders";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const authz = await getOptionalResolvedCurrentPermissions();
  if (!authz) return Response.json({ orders: [] }, { status: 401 });
  const { user, ctx, resolved } = authz;
  if (!resolved.can("orders.manage_qr")) return Response.json({ orders: [] }, { status: 403 });

  const orders = await listPendingQrOrders({ storeId: ctx.storeId, userId: user.id, role: ctx.role });
  return Response.json({ orders });
}
