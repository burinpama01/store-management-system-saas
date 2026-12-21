// POST /api/customer-display/pair/start — จอลูกค้า (/display) ขอรหัสจับคู่ (public: จอไม่มีใครล็อกอิน)
// คืนรหัสสั้น (โชว์บนจอให้แคชเชียร์พิมพ์ในแอป POS) + รหัสลับของจอ (เก็บในจอเท่านั้น)
import { NextResponse } from "next/server";
import { hashClientIp } from "@/modules/auth/device-login";
import { DisplayPairRateLimitError, startDisplayPairing } from "@/modules/customer-display-link/service";
import { logSystemEvent } from "@/modules/system/event-log";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { label?: unknown };
  try {
    const created = await startDisplayPairing({
      label: body.label,
      userAgent: request.headers.get("user-agent"),
      ipHash: hashClientIp(request.headers.get("x-forwarded-for"), request.headers.get("x-real-ip")),
    });
    return NextResponse.json(created, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof DisplayPairRateLimitError) {
      return NextResponse.json({ error: error.message }, { status: 429, headers: { "Retry-After": "120" } });
    }
    void logSystemEvent({
      level: "error",
      source: "customer-display.link",
      action: "pair.start",
      message: error instanceof Error ? error.message : "start failed",
    });
    return NextResponse.json({ error: "สร้างรหัสจับคู่ไม่สำเร็จ ลองใหม่อีกครั้ง" }, { status: 500 });
  }
}
