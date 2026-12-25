"use server";

import { revalidatePath } from "next/cache";
import { setStationSide, setUsageRecording } from "@/modules/costing/usage-repository";
import { isStockSide, type StockSide } from "@/modules/costing/usage";
import { getInventoryAccess } from "@/modules/inventory/access";
import { logSystemEvent } from "@/modules/system/event-log";

type ActionResult = { error: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ทุกการตั้งค่าต้องทิ้ง log ทั้งสำเร็จและล้มเหลว (กฎโปรเจกต์: ห้ามสำเร็จแบบเงียบ) */
async function logUsage(input: {
  action: string;
  error: string | null;
  message: string;
  organizationId: string;
  storeId: string;
  actorUserId: string;
  context: Record<string, unknown>;
}) {
  await logSystemEvent({
    level: input.error ? "warn" : "info",
    source: "costing.usage",
    action: input.action,
    message: input.error ? `${input.message}ไม่สำเร็จ: ${input.error}` : input.message,
    organizationId: input.organizationId,
    storeId: input.storeId,
    actorUserId: input.actorUserId,
    context: input.context,
  }).catch(() => undefined);
}

export async function setUsageRecordingAction(enabled: boolean): Promise<ActionResult> {
  const { user, ctx, decision } = await getInventoryAccess();
  if (!decision.allowed) return { error: decision.message };
  if (!decision.canToggle) return { error: "เปิด/ปิดได้เฉพาะเจ้าของหรือแอดมิน" };
  const next = enabled === true;
  const { error } = await setUsageRecording(ctx.storeId, next);
  await logUsage({
    action: "setRecording",
    error,
    message: next ? "เริ่มจดการใช้วัตถุดิบ" : "หยุดจดการใช้วัตถุดิบ",
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorUserId: user.id,
    context: { enabled: next },
  });
  if (!error) revalidatePath("/costing/usage");
  return { error };
}

export async function setStationSideAction(stationId: string, side: StockSide | null): Promise<ActionResult> {
  const { user, ctx, decision } = await getInventoryAccess();
  if (!decision.allowed) return { error: decision.message };
  if (!UUID_RE.test(stationId) || (side !== null && !isStockSide(side))) return { error: "ข้อมูลสถานีไม่ถูกต้อง" };
  const { error } = await setStationSide(ctx.storeId, stationId, side);
  await logUsage({
    action: "setStationSide",
    error,
    message: "ตั้งฝั่งวัตถุดิบของสถานีครัว",
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorUserId: user.id,
    context: { stationId, side },
  });
  if (!error) revalidatePath("/costing/usage");
  return { error };
}
