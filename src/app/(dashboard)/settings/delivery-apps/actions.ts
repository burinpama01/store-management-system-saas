"use server";

import { revalidatePath } from "next/cache";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { parseDeliveryAppInput } from "@/modules/delivery-apps/gp";
import { deactivateDeliveryApp, saveDeliveryApp } from "@/modules/delivery-apps/repository";
import { logSystemEvent } from "@/modules/system/event-log";

type ActionResult = { error: string | null };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** เพิ่ม/แก้แอป — บิลเก่าเก็บชื่อและ % ของตัวเองไว้แล้ว แก้ที่นี่มีผลเฉพาะบิลใหม่ */
export async function saveDeliveryAppAction(input: { id: string | null; name: string; gpPercent: string }): Promise<ActionResult> {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("settings.manage_store")) return { error: "ไม่มีสิทธิ์แก้การตั้งค่าร้าน" };
  const id = input.id === null ? null : String(input.id);
  if (id !== null && !UUID_RE.test(id)) return { error: "ข้อมูลไม่ถูกต้อง" };
  const parsed = parseDeliveryAppInput({ name: String(input.name ?? ""), gpPercent: String(input.gpPercent ?? "") });
  if (!parsed.ok) return { error: parsed.error };

  const error = await saveDeliveryApp(ctx, { id, name: parsed.name, gpPercent: parsed.gpPercent });
  await logSystemEvent({
    level: error ? "warn" : "info",
    source: "settings.delivery-apps",
    action: id ? "updateDeliveryApp" : "createDeliveryApp",
    message: error ? `บันทึกแอปเดลิเวอรีไม่สำเร็จ: ${error}` : `ตั้งค่า GP ${parsed.name} = ${parsed.gpPercent}%`,
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorUserId: user.id,
    context: { id, name: parsed.name, gpPercent: parsed.gpPercent },
  }).catch(() => undefined);
  if (!error) revalidatePath("/settings/delivery-apps");
  return { error };
}

export async function removeDeliveryAppAction(id: string): Promise<ActionResult> {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("settings.manage_store")) return { error: "ไม่มีสิทธิ์แก้การตั้งค่าร้าน" };
  if (typeof id !== "string" || !UUID_RE.test(id)) return { error: "ข้อมูลไม่ถูกต้อง" };
  const error = await deactivateDeliveryApp(ctx.storeId, id);
  await logSystemEvent({
    level: error ? "warn" : "info",
    source: "settings.delivery-apps",
    action: "removeDeliveryApp",
    message: error ? `เอาแอปเดลิเวอรีออกไม่สำเร็จ: ${error}` : "เอาปุ่มแอปเดลิเวอรีออกจากหน้าขาย",
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorUserId: user.id,
    context: { id },
  }).catch(() => undefined);
  if (!error) revalidatePath("/settings/delivery-apps");
  return { error };
}
