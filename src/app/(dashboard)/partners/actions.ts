"use server";

import { revalidatePath } from "next/cache";
import { saveTransactionImage, transactionImageCleanup } from "@/modules/accounting/transaction-images";
import { getStoreLocalDate } from "@/modules/attendance/date";
import { listAccountingCategories } from "@/modules/accounting/repository";
import { getPartnerAccess } from "@/modules/partners/access";
import { checkShares, checkSplit, ENTRY_KIND_LABELS, validAmount } from "@/modules/partners/ledger";
import {
  createdTransactionOf,
  isPartnerTransaction,
  recordMoney,
  recordPurchase,
  savePartner,
  setShares,
  tagExisting,
  voidEntryGroup,
} from "@/modules/partners/repository";
import type { PartnerEntryKind, PayerInput, ShopSide } from "@/modules/partners/types";
import { ingredientExpenseBlock } from "@/modules/purchasing/access";
import { logSystemEvent } from "@/modules/system/event-log";

type ActionResult = { error: string | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const BAD_INPUT = "ข้อมูลไม่ถูกต้อง โหลดหน้าใหม่แล้วลองอีกครั้ง";
const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;

const isId = (value: unknown): value is string => typeof value === "string" && UUID_RE.test(value);
const text = (value: unknown, max: number): string | null => {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length <= max ? trimmed : null;
};

/** ตรวจว่าเป็นเจ้าของร้าน → ทำงาน → log (ไม่เก็บยอดเงินหรือชื่อหุ้นส่วน) → โหลดหน้าใหม่ */
async function asOwner(
  action: string,
  run: (scope: { organizationId: string; storeId: string; userId: string; today: string }) => Promise<ActionResult>,
): Promise<ActionResult> {
  const { user, ctx, decision } = await getPartnerAccess();
  if (!decision.allowed) return { error: decision.message };
  if (!decision.canEdit) return { error: "เฉพาะเจ้าของร้านเท่านั้นที่บันทึกหรือแก้สมุดหุ้นส่วนได้" };
  const result = await run({ organizationId: ctx.organizationId, storeId: ctx.storeId, userId: user.id, today: getStoreLocalDate(ctx.storeTimezone) });
  await logSystemEvent({
    level: result.error ? "warn" : "info",
    source: "partners",
    action,
    message: result.error ? `บันทึกสมุดหุ้นส่วนไม่สำเร็จ: ${result.error}` : "บันทึกสมุดหุ้นส่วน",
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorUserId: user.id,
  }).catch(() => undefined);
  if (!result.error) {
    revalidatePath("/partners");
    revalidatePath("/accounting");
    revalidatePath("/costing/break-even");
  }
  return result;
}

function cleanPayers(value: unknown): PayerInput[] | null {
  if (!Array.isArray(value)) return null;
  const payers: PayerInput[] = [];
  for (const row of value) {
    if (!row || !isId(row.partnerId) || typeof row.amount !== "number") return null;
    payers.push({ partnerId: row.partnerId, amount: row.amount, refund: row.refund === true });
  }
  return payers;
}

function dateError(date: unknown, today: string): string | null {
  if (typeof date !== "string" || !DATE_RE.test(date) || Number.isNaN(Date.parse(date))) return "วันที่ไม่ถูกต้อง";
  return date > today ? "ลงวันที่ในอนาคตไม่ได้" : null;
}

export async function savePartnerAction(input: { id: string; name: string; userId: string | null; note: string; isActive: boolean }): Promise<ActionResult> {
  return asOwner("savePartner", async ({ storeId }) => {
    const name = text(input.name, 80);
    const note = text(input.note, 200);
    if (!isId(input.id) || (input.userId !== null && !isId(input.userId)) || typeof input.isActive !== "boolean") return { error: BAD_INPUT };
    if (!name) return { error: "ชื่อหุ้นส่วนต้องมี 1–80 ตัวอักษร" };
    if (note === null) return { error: "หมายเหตุยาวเกิน 200 ตัวอักษร" };
    return savePartner(storeId, { id: input.id, name, userId: input.userId, note, isActive: input.isActive });
  });
}

export async function setSharesAction(input: { id: string; month: string; items: Array<{ partnerId: string; percent: number }>; note: string }): Promise<ActionResult> {
  return asOwner("setShares", async ({ storeId }) => {
    const note = text(input.note, 200);
    if (!isId(input.id) || typeof input.month !== "string" || !MONTH_RE.test(input.month) || !Array.isArray(input.items) || !input.items.every((i) => i && isId(i.partnerId))) return { error: BAD_INPUT };
    if (note === null) return { error: "หมายเหตุยาวเกิน 200 ตัวอักษร" };
    const items = input.items.map((i) => ({ partnerId: i.partnerId, percent: i.percent }));
    const invalid = checkShares(items);
    if (invalid) return { error: invalid };
    return setShares(storeId, { id: input.id, month: input.month, items, note });
  });
}

export async function recordMoneyAction(input: {
  id: string; partnerId: string; kind: PartnerEntryKind; amount: number; date: string; throughDrawer: boolean; description: string;
}): Promise<ActionResult> {
  return asOwner("recordMoney", async ({ storeId, today }) => {
    if (!isId(input.id) || !isId(input.partnerId) || !Object.hasOwn(ENTRY_KIND_LABELS, input.kind) || typeof input.throughDrawer !== "boolean") return { error: BAD_INPUT };
    if (!validAmount(input.amount)) return { error: "จำนวนเงินต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง" };
    const invalidDate = dateError(input.date, today);
    if (invalidDate) return { error: invalidDate };
    const description = text(input.description, 200);
    if (description === null) return { error: "คำอธิบายยาวเกิน 200 ตัวอักษร" };
    return recordMoney(storeId, {
      id: input.id, partnerId: input.partnerId, kind: input.kind, amount: input.amount, date: input.date, throughDrawer: input.throughDrawer,
      description: description || ENTRY_KIND_LABELS[input.kind],
    });
  });
}

export async function recordPurchaseAction(input: {
  id: string; side: ShopSide; categoryId: string | null; description: string; total: number; shopAmount: number; date: string; lifeMonths: number | null; payers: PayerInput[];
}): Promise<ActionResult> {
  return asOwner("recordPurchase", async ({ organizationId, storeId, today }) => {
    const payers = cleanPayers(input.payers);
    if (!isId(input.id) || !payers || (input.side !== "expense" && input.side !== "startup")) return { error: BAD_INPUT };
    const description = text(input.description, 200);
    if (!description) return { error: "ใส่ว่าซื้ออะไรหรือจ่ายอะไร ไม่เกิน 200 ตัวอักษร" };
    const invalid = checkSplit(input.total, input.shopAmount, payers) ?? dateError(input.date, today);
    if (invalid) return { error: invalid };
    if (input.lifeMonths !== null && (!Number.isInteger(input.lifeMonths) || input.lifeMonths < 1 || input.lifeMonths > 600)) return { error: "อายุใช้งานต้องเป็นจำนวนเดือน 1–600" };
    if (input.side === "expense") {
      if (!isId(input.categoryId)) return { error: "เลือกหมวดรายจ่าย" };
      const categories = await listAccountingCategories(storeId);
      const category = categories.data?.find((c) => c.id === input.categoryId && c.type === "expense");
      if (!category) return { error: "ไม่พบหมวดรายจ่ายนี้" };
      // ร้านที่ให้ลงวัตถุดิบผ่านบิลซื้อ: ลงบิลก่อนแล้วค่อยระบุคนจ่าย ไม่อย่างนั้นสต็อกไม่เข้า
      const blocked = await ingredientExpenseBlock({ organizationId, storeId }, category.name);
      if (blocked) return { error: blocked.retry ? blocked.message : "ของวัตถุดิบให้แนบบิลซื้อแบบโอนก่อน แล้วกลับมากด ระบุคนจ่าย ที่หน้านี้" };
    }
    return recordPurchase(storeId, {
      id: input.id, side: input.side, categoryId: input.side === "expense" ? input.categoryId : null, description, total: input.total,
      shopAmount: input.shopAmount, date: input.date, lifeMonths: input.side === "startup" ? input.lifeMonths : null, payers,
    });
  });
}

export async function tagExistingAction(input: { id: string; side: ShopSide; targetId: string; total: number; shopAmount: number; payers: PayerInput[] }): Promise<ActionResult> {
  return asOwner("tagExisting", async ({ storeId }) => {
    const payers = cleanPayers(input.payers);
    if (!isId(input.id) || !isId(input.targetId) || !payers || (input.side !== "expense" && input.side !== "startup")) return { error: BAD_INPUT };
    const invalid = checkSplit(input.total, input.shopAmount, payers);
    if (invalid) return { error: invalid };
    return tagExisting(storeId, { id: input.id, side: input.side, targetId: input.targetId, shopAmount: input.shopAmount, payers });
  });
}

export async function voidEntryAction(input: { groupId: string; reason: string; removeShopSide: boolean }): Promise<ActionResult> {
  return asOwner("voidEntry", async ({ storeId }) => {
    const reason = text(input.reason, 200);
    if (!isId(input.groupId) || typeof input.removeShopSide !== "boolean") return { error: BAD_INPUT };
    if (!reason) return { error: "ใส่เหตุผลที่ยกเลิก ไม่เกิน 200 ตัวอักษร" };
    const transactionId = input.removeShopSide ? await createdTransactionOf(storeId, input.groupId) : null;
    const removeImages = transactionId ? await transactionImageCleanup(storeId, transactionId) : null;
    const result = await voidEntryGroup(storeId, { groupId: input.groupId, reason, removeShopSide: input.removeShopSide });
    // รูปลบไม่สำเร็จไม่ทำให้การยกเลิกล้ม (แถวรูปหายไปพร้อมรายจ่ายแล้ว)
    if (!result.error && removeImages) await removeImages().catch(() => false);
    return result;
  });
}

/** แนบรูปใบเสร็จกับรายจ่ายที่หุ้นส่วนจ่าย — รูปไปอยู่กับรายการในหน้าบัญชี */
export async function attachReceiptAction(transactionId: string, formData: FormData): Promise<ActionResult> {
  return asOwner("attachReceipt", async ({ organizationId, storeId, userId }) => {
    const imageId = formData.get("imageId");
    const file = formData.get("file");
    if (!isId(transactionId) || !isId(imageId) || !(file instanceof File)) return { error: BAD_INPUT };
    if (file.size === 0 || file.size > MAX_RECEIPT_BYTES) return { error: "ไฟล์รูปใหญ่เกินไป" };
    if (!(await isPartnerTransaction(storeId, transactionId))) return { error: "ไม่พบรายการนี้" };
    const saved = await saveTransactionImage({ organizationId, storeId, transactionId, imageId, userId, bytes: Buffer.from(await file.arrayBuffer()) });
    return { error: saved.ok ? null : saved.error };
  });
}
