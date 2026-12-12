// POST /api/print/local-alert — บันทึกการ์ด "พิมพ์ไม่ออก" ในเครื่อง (แผน Print Hub Reduction v1 — R3e)
//
// โหมดพิมพ์ตรงไม่มีคิวบน server ให้ย้อนดู — ถ้าไม่บันทึก ร้าน/ผู้ดูแลจะไม่รู้เลยว่าเครื่องพิมพ์ไหนล้มบ่อย
// ยิงเฉพาะตอนพิมพ์ล้ม/กดพิมพ์ใหม่/ปิดการ์ด ไม่ใช่ทุกงานพิมพ์ จึงไม่เพิ่มภาระตอนปกติ
import { NextRequest, NextResponse } from "next/server";
import { AuthorizationError, getOptionalResolvedCurrentPermissions } from "@/modules/auth/guards";
import { logSystemEvent } from "@/modules/system/event-log";

export const dynamic = "force-dynamic";

const EVENTS = new Set(["shown", "retry", "dismissed"]);
const KINDS = new Set(["receipt", "kitchen", "table", "other"]);
const OUTCOMES = new Set(["failed", "unknown"]);
const RESULTS = new Set(["printed", "failed", "unknown", "confirmed", "closed"]);

function text(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

export async function POST(req: NextRequest) {
  let authz: Awaited<ReturnType<typeof getOptionalResolvedCurrentPermissions>>;
  try {
    authz = await getOptionalResolvedCurrentPermissions();
  } catch (error) {
    if (error instanceof AuthorizationError) return NextResponse.json({ error: error.message }, { status: 403 });
    throw error;
  }
  if (!authz) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { ctx } = authz;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const event = typeof body.event === "string" && EVENTS.has(body.event) ? body.event : null;
  const kind = typeof body.kind === "string" && KINDS.has(body.kind) ? body.kind : null;
  const outcome = typeof body.outcome === "string" && OUTCOMES.has(body.outcome) ? body.outcome : null;
  if (!event || !kind || !outcome) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const result = typeof body.result === "string" && RESULTS.has(body.result) ? body.result : null;
  const retryCount = typeof body.retryCount === "number" && Number.isFinite(body.retryCount) ? Math.max(0, Math.min(99, Math.floor(body.retryCount))) : 0;
  const label = text(body.label, 80);
  const error = text(body.error, 200);

  const message =
    event === "shown"
      ? `พิมพ์ไม่ออก (${outcome}) — ขึ้นการ์ดพิมพ์ใหม่ในเครื่อง: ${error ?? "-"}`
      : event === "retry"
        ? `กดพิมพ์ใหม่จากการ์ด ครั้งที่ ${retryCount} → ${result ?? "-"}`
        : `ปิดการ์ดพิมพ์ไม่ออก (${result === "confirmed" ? "ยืนยันว่าออกแล้ว" : "ปิดเฉย ๆ"})`;

  void logSystemEvent({
    level: event === "retry" && result === "printed" ? "info" : event === "dismissed" ? "info" : "warn",
    source: "printing.direct",
    action: `local_alert_${event}`,
    message,
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorUserId: ctx.userId,
    context: { kind, outcome, label, result, retryCount },
  });
  return NextResponse.json({ ok: true });
}
