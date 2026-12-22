// GET /api/pos/customer-display/links?deviceId=web-…&storeId=… — เว็บ POS ถามว่าเบราว์เซอร์นี้ต้องส่งบิลไปจอผ่านเครือข่ายช่องไหน
// เรียกตอนเปิด POS และทุก 5 นาที · บิลส่งตรงทาง Supabase Realtime ไม่ผ่าน endpoint นี้
import { NextResponse } from "next/server";
import { getOptionalResolvedCurrentPermissions, requireFeature } from "@/modules/auth/guards";
import { listSenderDisplayLinks } from "@/modules/customer-display-link/service";
import { logActionError } from "@/modules/system/event-log";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request) {
  let permissions: Awaited<ReturnType<typeof getOptionalResolvedCurrentPermissions>>;
  try {
    permissions = await getOptionalResolvedCurrentPermissions();
  } catch {
    return NextResponse.json({ links: [] }, { status: 401, headers: NO_STORE });
  }
  if (!permissions) return NextResponse.json({ links: [] }, { status: 401, headers: NO_STORE });
  if (!permissions.resolved.can("pos.use")) return NextResponse.json({ links: [] }, { status: 403, headers: NO_STORE });
  try {
    await requireFeature("customerDisplay");
  } catch {
    return NextResponse.json({ links: [] }, { status: 403, headers: NO_STORE });
  }
  const deviceId = new URL(request.url).searchParams.get("deviceId") ?? "";
  if (!deviceId.startsWith("web-")) return NextResponse.json({ links: [] }, { headers: NO_STORE });
  const { ctx } = permissions;
  // หน้าขายบอกสาขาที่กำลังแสดง: สาขาปัจจุบันเปลี่ยนไปแล้ว (สลับจากอีกแท็บ) = ห้ามคืนจอของสาขาอื่น
  const wanted = new URL(request.url).searchParams.get("storeId");
  if (wanted && wanted !== ctx.storeId) return NextResponse.json({ error: "store_changed" }, { status: 409, headers: NO_STORE });
  try {
    const links = await listSenderDisplayLinks({ storeId: ctx.storeId, senderDeviceId: deviceId });
    return NextResponse.json(
      {
        storeId: ctx.storeId,
        topics: links.map((link) => link.topic),
        displays: links.map((link) => ({ id: link.id, label: link.label, status: link.status })),
        supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
        publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    logActionError({ source: "pos.customer-display", action: "GET /api/pos/customer-display/links", error, storeId: ctx.storeId, organizationId: ctx.organizationId });
    return NextResponse.json({ topics: [] }, { status: 500, headers: NO_STORE });
  }
}
