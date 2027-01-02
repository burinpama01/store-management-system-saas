"use server";

import { revalidatePath } from "next/cache";
import { getInventoryAccess } from "@/modules/inventory/access";
import { validateBuySettings, type BuySettings } from "@/modules/inventory/buy-list";
import { saveBuySettings } from "@/modules/inventory/buy-repository";
import {
  changeRestockOrder,
  createRestockOrder,
  receiveRestockOrder,
  saveMinimums,
  saveRestockConfig,
  saveRestockSettings,
} from "@/modules/inventory/restock-repository";
import type { BuySource, RestockItemConfig, RestockSettings } from "@/modules/inventory/restock-types";
import {
  cleanNote,
  isDate,
  isQty,
  UUID_RE,
  validateRestockConfig,
  validateRestockOrder,
  validateRestockSettings,
} from "@/modules/inventory/restock-validate";
import { logSystemEvent } from "@/modules/system/event-log";

type ActionResult = { error: string | null };

/** ด่านและ log ร่วม: ทุกเส้นทางทิ้ง log ทั้งสำเร็จและล้มเหลว */
async function run(
  action: string,
  message: string,
  context: Record<string, unknown>,
  need: "edit" | "toggle",
  work: (storeId: string) => Promise<{ error: string | null }>,
): Promise<ActionResult> {
  const { user, ctx, decision } = await getInventoryAccess();
  if (!decision.allowed) return { error: decision.message };
  if (need === "toggle" && !decision.canToggle) return { error: "ตั้งค่าการเตือนได้เฉพาะเจ้าของหรือแอดมิน" };
  if (need === "edit" && !decision.canManageSuppliers) return { error: "ต้องมีสิทธิ์จัดการเมนูจึงจะทำรายการนี้ได้" };
  const result = await work(ctx.storeId);
  await logSystemEvent({
    level: result.error ? "warn" : "info",
    source: "inventory.restock",
    action,
    message: result.error ? `${message}ไม่สำเร็จ: ${result.error}` : message,
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorUserId: user.id,
    context,
  }).catch(() => undefined);
  if (!result.error) {
    revalidatePath("/costing/restock");
    revalidatePath("/costing/inventory");
  }
  return { error: result.error };
}

export async function saveRestockSettingsAction(input: RestockSettings): Promise<ActionResult> {
  const checked = validateRestockSettings(input);
  if ("error" in checked) return checked;
  return run("saveSettings", "ตั้งค่าการเตือนวัตถุดิบ", { ...checked.value }, "toggle", (storeId) => saveRestockSettings(storeId, checked.value));
}

/** รายการออกไปซื้อในเช็กลิสต์พนักงาน: สวิตช์แยก ปิดไว้ก่อน */
export async function saveBuySettingsAction(input: BuySettings): Promise<ActionResult> {
  const checked = validateBuySettings(input);
  if ("error" in checked) return checked;
  const result = await run("saveBuySettings", checked.value.enabled ? "เปิดรายการออกไปซื้อ" : "ปิดรายการออกไปซื้อ", { ...checked.value }, "toggle", (storeId) =>
    saveBuySettings(storeId, checked.value),
  );
  if (!result.error) revalidatePath("/ops");
  return result;
}

export async function saveRestockConfigAction(ingredientId: string, input: RestockItemConfig): Promise<ActionResult> {
  if (!UUID_RE.test(ingredientId)) return { error: "ข้อมูลวัตถุดิบไม่ถูกต้อง" };
  const checked = validateRestockConfig(input);
  if ("error" in checked) return checked;
  return run("saveItemConfig", "ตั้งวิธีสั่งของวัตถุดิบ", { ingredientId, ...checked.value }, "edit", (storeId) =>
    saveRestockConfig(storeId, ingredientId, checked.value),
  );
}

export async function applySuggestedMinimumsAction(items: Array<{ ingredientId: string; minQty: number }>): Promise<ActionResult> {
  if (items.length < 1 || items.length > 500 || items.some((item) => !UUID_RE.test(item.ingredientId) || !isQty(item.minQty))) {
    return { error: "ข้อมูลขั้นต่ำไม่ถูกต้อง" };
  }
  const clean = items.map(({ ingredientId, minQty }) => ({ ingredientId, minQty }));
  return run("applySuggestedMinimums", "ใช้ขั้นต่ำที่แนะนำ", { items: clean }, "edit", (storeId) => saveMinimums(storeId, clean));
}

export async function createRestockOrderAction(input: {
  ingredientId: string;
  qty: number;
  expectedOn: string | null;
  source: BuySource | null;
  note: string | null;
  requestId: string;
}): Promise<ActionResult> {
  const error = validateRestockOrder(input);
  if (error) return { error };
  const order = { ...input, note: cleanNote(input.note, 200) };
  return run("createOrder", "บันทึกของที่สั่งแล้ว", order, "edit", (storeId) => createRestockOrder(storeId, order));
}

export async function receiveRestockOrderAction(input: { orderId: string; qty: number; requestId: string }): Promise<ActionResult> {
  if (!UUID_RE.test(input.orderId) || !UUID_RE.test(input.requestId)) return { error: "ข้อมูลที่ส่งไม่ถูกต้อง" };
  if (!isQty(input.qty)) return { error: "จำนวนต้องมากกว่า 0" };
  return run("receiveOrder", "บันทึกของที่รับแล้ว", { ...input }, "edit", (storeId) => receiveRestockOrder(storeId, input));
}

export async function changeRestockOrderAction(input: {
  orderId: string;
  action: "reschedule" | "stop";
  expectedOn: string | null;
}): Promise<ActionResult> {
  if (!UUID_RE.test(input.orderId) || (input.action !== "reschedule" && input.action !== "stop")) return { error: "ข้อมูลที่ส่งไม่ถูกต้อง" };
  if (input.action === "reschedule" && !isDate(input.expectedOn)) return { error: "วันที่ของจะถึงไม่ถูกต้อง" };
  return run("changeOrder", input.action === "stop" ? "หยุดรอของที่สั่ง" : "เลื่อนวันของที่สั่ง", { ...input }, "edit", (storeId) =>
    changeRestockOrder(storeId, input),
  );
}
