// POST /api/customer-display/pair/poll — จอถามว่าแคชเชียร์ใส่รหัสแล้วหรือยัง (public; ต้องมีรหัสลับของจอ)
// จับคู่สำเร็จ = ได้ token ยาวครั้งเดียว จอเก็บไว้ใช้ทุกครั้งที่เปิด
import { NextResponse } from "next/server";
import { pollDisplayPairing } from "@/modules/customer-display-link/service";
import { logSystemEvent } from "@/modules/system/event-log";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { requestId?: unknown; secret?: unknown };
  try {
    const result = await pollDisplayPairing({ requestId: body.requestId, secret: body.secret });
    if (result.status === "paired") {
      void logSystemEvent({
        level: "info",
        source: "customer-display.link",
        action: "pair.completed",
        message: "จอลูกค้าผ่านเครือข่ายจับคู่สำเร็จ",
        storeId: result.storeId,
        organizationId: result.organizationId,
        context: { linkId: result.linkId },
      });
      return NextResponse.json({ status: "paired", token: result.token }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json(result, { status: result.status === "gone" ? 404 : 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    void logSystemEvent({
      level: "error",
      source: "customer-display.link",
      action: "pair.poll",
      message: error instanceof Error ? error.message : "poll failed",
    });
    return NextResponse.json({ error: "ตรวจสถานะไม่สำเร็จ" }, { status: 500 });
  }
}
