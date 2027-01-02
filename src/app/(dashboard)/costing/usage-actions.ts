"use server";

import { revalidatePath } from "next/cache";
import { setStationSide, setUsageMode } from "@/modules/costing/usage-repository";
import { isStockSide, isUsageMode, type StockSide, type UsageMode } from "@/modules/costing/usage";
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

const MODE_MESSAGE: Record<UsageMode, string> = {
  off: "หยุดจดการใช้วัตถุดิบ",
  record: "จดการใช้วัตถุดิบโดยไม่ตัดยอด",
  deduct: "เปิดตัดยอดคลังจากการขาย",
};

export async function setUsageModeAction(mode: UsageMode): Promise<ActionResult> {
  const { user, ctx, decision } = await getInventoryAccess();
  if (!decision.allowed) return { error: decision.message };
  if (!decision.canToggle) return { error: "เปิด/ปิดได้เฉพาะเจ้าของหรือแอดมิน" };
  if (!isUsageMode(mode)) return { error: "ข้อมูลไม่ถูกต้อง" };
  const { error } = await setUsageMode(ctx.storeId, mode);
  await logUsage({
    action: "setUsageMode",
    error,
    message: MODE_MESSAGE[mode],
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorUserId: user.id,
    context: { mode },
  });
  if (!error) {
    revalidatePath("/costing/usage");
    revalidatePath("/costing/menu");
  }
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
