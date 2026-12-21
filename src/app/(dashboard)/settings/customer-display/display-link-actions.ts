"use server";

// จอลูกค้าผ่านเครือข่าย (E3) ฝั่งหลังร้าน: จับคู่จอกับเว็บ POS บนเบราว์เซอร์นี้ + ยกเลิกจอของสาขา
import { revalidatePath } from "next/cache";
import { requireFeature, requirePermission } from "@/modules/auth/guards";
import { getCurrentUser, getUserStores, resolveCurrentStore } from "@/modules/auth/session";
import { approveDisplayPairing, revokeDisplayLink } from "@/modules/customer-display-link/service";
import { logSystemEvent } from "@/modules/system/event-log";

const PAGE = "/settings/customer-display";

async function storeContext() {
  const user = await getCurrentUser();
  if (!user) throw new Error("ไม่มีสิทธิ์เข้าถึง");
  const { organizations, stores, memberships } = await getUserStores();
  const ctx = await resolveCurrentStore(stores, organizations, memberships);
  if (!ctx) throw new Error("ไม่พบข้อมูลร้านค้า");
  return { user, ctx };
}

/** ใส่รหัสจากจอ /display → จอนั้นรับบิลจากเว็บ POS ของเบราว์เซอร์นี้ (deviceId สุ่มเก็บใน localStorage) */
export async function pairWebDisplayAction(input: { code: string; deviceId: string }): Promise<{ error: string | null }> {
  try {
    await requirePermission("pos.use");
    await requireFeature("customerDisplay");
    if (typeof input.deviceId !== "string" || !input.deviceId.startsWith("web-")) return { error: "ไม่พบรหัสเบราว์เซอร์นี้ ลองรีเฟรชหน้า" };
    const { user, ctx } = await storeContext();
    const result = await approveDisplayPairing({ code: input.code, senderDeviceId: input.deviceId, userId: user.id, storeId: ctx.storeId, organizationId: ctx.organizationId });
    if (!result.ok) return { error: result.error };
    await logSystemEvent({
      level: "info",
      source: "pos.customer-display",
      action: "display-link.approved",
      message: "จับคู่จอลูกค้าผ่านเครือข่ายกับเว็บ POS บนเบราว์เซอร์นี้",
      storeId: ctx.storeId,
      organizationId: ctx.organizationId,
      actorUserId: user.id,
      context: { linkId: result.linkId, label: result.label, sender: "web" },
    });
    revalidatePath(PAGE);
    return { error: null };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "จับคู่ไม่สำเร็จ" };
  }
}

/** หน้าขาย: ยกเลิกจอที่รับบิลจากเบราว์เซอร์นี้ — ทุกคนที่ขายได้ (จอของเครื่องอื่นต้องไปหลังร้าน)
 * ไม่ตรวจแพ็กเกจโดยตั้งใจ: ร้านที่แพ็กเกจหมดต้องยังยกเลิกจอเก่าได้ */
export async function unpairWebDisplayAction(input: { linkId: string; deviceId: string }): Promise<{ error: string | null }> {
  try {
    await requirePermission("pos.use");
    if (typeof input.deviceId !== "string" || !input.deviceId.startsWith("web-")) return { error: "ไม่พบรหัสเบราว์เซอร์นี้ ลองรีเฟรชหน้า" };
    const { user, ctx } = await storeContext();
    const ok = await revokeDisplayLink({ linkId: input.linkId, storeId: ctx.storeId, userId: user.id, senderDeviceId: input.deviceId });
    if (!ok) return { error: "ไม่พบจอนี้ หรือยกเลิกไปแล้ว" };
    await logSystemEvent({
      level: "info",
      source: "pos.customer-display",
      action: "display-link.revoked",
      message: "ยกเลิกการจับคู่จอลูกค้าผ่านเครือข่ายจากหน้าขาย",
      storeId: ctx.storeId,
      organizationId: ctx.organizationId,
      actorUserId: user.id,
      context: { linkId: input.linkId, sender: "web" },
    });
    revalidatePath(PAGE);
    return { error: null };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ยกเลิกไม่สำเร็จ" };
  }
}

/** ยกเลิกจอ (จากแอปหรือเว็บก็ได้) — ผู้จัดการร้านเท่านั้น */
export async function revokeStoreDisplayLinkAction(linkId: string): Promise<{ error: string | null }> {
  try {
    await requirePermission("settings.manage_store");
    const { user, ctx } = await storeContext();
    const ok = await revokeDisplayLink({ linkId, storeId: ctx.storeId, userId: user.id });
    if (!ok) return { error: "ไม่พบจอนี้ หรือยกเลิกไปแล้ว" };
    await logSystemEvent({
      level: "info",
      source: "pos.customer-display",
      action: "display-link.revoked",
      message: "ยกเลิกการจับคู่จอลูกค้าผ่านเครือข่ายจากหลังร้าน",
      storeId: ctx.storeId,
      organizationId: ctx.organizationId,
      actorUserId: user.id,
      context: { linkId },
    });
    revalidatePath(PAGE);
    return { error: null };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "ยกเลิกไม่สำเร็จ" };
  }
}
