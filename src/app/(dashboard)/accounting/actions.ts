"use server";

import { randomUUID } from "node:crypto";
import { getStoreLocalDate } from "@/modules/attendance/date";
import { financeDateDisposition } from "@/modules/accounting/backdate-policy";
import { requestFinanceBackdate, decideFinanceBackdate } from "@/modules/accounting/backdate-requests";
import { revalidatePath } from "next/cache";
import { getResolvedCurrentPermissions, requirePermission } from "@/modules/auth/guards";
import { getCurrentUser, getUserStores, resolveCurrentStore } from "@/modules/auth/session";
import {
  createAccountingCategory,
  createTransaction,
  deleteTransaction,
  getTransaction,
  listAccountingCategories,
  getLatestCashBalance,
  addCashLedgerEntry,
} from "@/modules/accounting/repository";
import { getTransactionImageUrls, transactionImageCleanup } from "@/modules/accounting/transaction-images";
import type { TransactionType } from "@/modules/accounting/types";
import { isRentExpense, RENT_EXPENSE_DENIED } from "@/modules/accounting/rent";
import { canViewRent } from "@/modules/costing/access-policy";
import { logSystemEvent } from "@/modules/system/event-log";
import { ingredientExpenseBlock } from "@/modules/purchasing/access";
import { isPurchaseBillTransaction } from "@/modules/purchasing/repository";
import { isPartnerLinkedError, partnerErrorMessage } from "@/modules/partners/ledger";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function getStoreContext() {
  const user = await getCurrentUser();
  if (!user) throw new Error("ไม่มีสิทธิ์เข้าถึง");
  const { organizations, stores, memberships } = await getUserStores();
  const ctx = await resolveCurrentStore(stores, organizations, memberships);
  if (!ctx) throw new Error("ไม่พบข้อมูลร้านค้า");
  return { user, ctx };
}

/** ปฏิเสธค่าเช่า + log (ไม่เก็บยอดหรือหมายเหตุ) */
async function logRentDenied(action: string, user: { id: string }, ctx: { organizationId: string; storeId: string }) {
  await logSystemEvent({
    level: "warn",
    source: "accounting",
    action,
    message: "ปฏิเสธรายจ่ายค่าเช่า: ไม่ใช่เจ้าของหรือแอดมิน",
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorUserId: user.id,
  });
}

function revalidate() {
  revalidatePath("/accounting", "page");
}

export async function createAccountingCategoryAction(
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  try {
    await requirePermission("cashflow.manage");
    const { ctx } = await getStoreContext();

    const type = formData.get("categoryType") as "income" | "expense" | null;
    const categoryName = (formData.get("categoryName") as string | null)?.trim() ?? "";

    if (!type || !["income", "expense"].includes(type))
      return { error: "ประเภทหมวดหมู่ไม่ถูกต้อง" };
    if (!categoryName) return { error: "กรุณากรอกชื่อหมวดหมู่" };
    if (categoryName.length > 60) return { error: "ชื่อหมวดหมู่ยาวเกิน 60 ตัวอักษร" };

    const catsRes = await listAccountingCategories(ctx.storeId);
    if (catsRes.error) return { error: catsRes.error.userMessage };
    const existingCategories = catsRes.data ?? [];
    const normalizedName = categoryName.toLowerCase();
    if (
      existingCategories.some(
        (category) =>
          category.type === type && category.name.trim().toLowerCase() === normalizedName,
      )
    ) {
      return { error: "มีหมวดหมู่นี้แล้ว" };
    }

    const sortOrder =
      Math.max(
        0,
        ...existingCategories
          .filter((category) => category.type === type)
          .map((category) => category.sortOrder),
      ) + 1;

    const result = await createAccountingCategory({
      storeId: ctx.storeId,
      organizationId: ctx.organizationId,
      name: categoryName,
      type,
      sortOrder,
    });
    if (result.error) {
      if (result.error.code === "23505") return { error: "มีหมวดหมู่นี้แล้ว" };
      return { error: result.error.userMessage };
    }

    revalidate();
    return { error: null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

export async function createTransactionAction(
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null; approvalStatus?: "pending" | "approved" | "rejected" }> {
  try {
    await requirePermission("cashflow.record");
    const { resolved } = await getResolvedCurrentPermissions();
    const canManageCashflow = resolved.can("cashflow.manage");
    const { user, ctx } = await getStoreContext();

    const type = formData.get("type") as TransactionType | null;
    const categoryId = (formData.get("categoryId") as string | null)?.trim() ?? "";
    const amountRaw = formData.get("amount") as string | null;
    const note = (formData.get("note") as string | null)?.trim() ?? "";
    const date = (formData.get("date") as string | null)?.trim() ?? "";
    // แอป POS ส่งรหัสคำขอมาด้วย: เน็ตหลุดแล้วกดซ้ำต้องไม่ได้รายการ/ตัดเงินสดสองครั้ง
    const requestId = (formData.get("requestId") as string | null)?.trim() || undefined;
    if (requestId && !UUID_RE.test(requestId)) return { error: "รหัสคำขอไม่ถูกต้อง" };
    // Cash adjustments are always cash; income/expense default to cash unless marked transfer.
    const paymentMethod: "cash" | "transfer" =
      type === "cash_adjustment"
        ? "cash"
        : (formData.get("paymentMethod") as string | null) === "transfer"
          ? "transfer"
          : "cash";

    if (!type || !["income", "expense", "cash_adjustment"].includes(type))
      return { error: "ประเภทรายการไม่ถูกต้อง" };
    if (type === "cash_adjustment" && !canManageCashflow)
      return { error: "ต้องมีสิทธิ์จัดการบัญชีเพื่อปรับเงินสด" };
    if (!UUID_RE.test(categoryId)) return { error: "กรุณาเลือกหมวดหมู่" };
    if (!DATE_RE.test(date) || isNaN(Date.parse(date)))
      return { error: "รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)" };
    if (note.length > 200) return { error: "หมายเหตุยาวเกิน 200 ตัวอักษร" };

    const rawAmount = parseFloat(amountRaw ?? "");
    const amount = Math.round(rawAmount * 100) / 100;
    if (isNaN(amount) || amount <= 0 || amount > 10_000_000)
      return { error: "จำนวนเงินไม่ถูกต้อง (0.01 – 10,000,000)" };

    const catsRes = await listAccountingCategories(ctx.storeId);
    const category = catsRes.data?.find((c) => c.id === categoryId);
    if (!category) return { error: "ไม่พบหมวดหมู่นี้" };
    if (category.type !== type) return { error: "ประเภทไม่ตรงกับหมวดหมู่" };
    if (!canViewRent(ctx.role) && isRentExpense({ type, categoryName: category.name, costType: category.costType, note })) {
      await logRentDenied("createTransaction", user, ctx);
      return { error: RENT_EXPENSE_DENIED };
    }
    if (type === "expense") {
      const blocked = await ingredientExpenseBlock(ctx, category.name);
      if (blocked) return { error: blocked.message };
    }

    if (type !== "cash_adjustment") {
      const disposition = financeDateDisposition(date, getStoreLocalDate(ctx.storeTimezone));
      if (disposition === "invalid") return { error: "วันที่ไม่ถูกต้องหรือเป็นวันที่ในอนาคต" };
      if (disposition === "approval") {
        const reason = (formData.get("backdateReason") as string | null)?.trim() || "";
        if (!reason || reason.length > 200) return { error: "บันทึกย้อนหลังตั้งแต่ 1 วัน ต้องส่งคำขอพร้อมเหตุผลผ่านหน้าบัญชีเว็บหรือแอปรุ่นใหม่" };
        const result = await requestFinanceBackdate({ organizationId: ctx.organizationId, storeId: ctx.storeId, userId: user.id, role: ctx.role, canManage: canManageCashflow }, {
          id: requestId ?? randomUUID(), type, categoryId, amount, paymentMethod, note, date, reason,
        });
        if (result.error) return { error: result.error };
        revalidatePath("/approvals", "page");
        revalidate();
        return { error: null, approvalStatus: result.status };
      }
    }
    const txRes = await createTransaction({
      id: requestId,
      storeId: ctx.storeId,
      organizationId: ctx.organizationId,
      type,
      categoryId,
      categoryName: category.name,
      amount,
      paymentMethod,
      note: note || undefined,
      date,
      createdByUserId: user.id,
    });
    if (requestId && txRes.error?.code === "23505") {
      const saved = (await getTransaction(requestId, ctx.storeId)).data;
      const same = saved && saved.createdByUserId === user.id && saved.type === type && saved.categoryId === categoryId
        && saved.amount === amount && saved.paymentMethod === paymentMethod && saved.date === date && (saved.note ?? "") === note;
      return { error: same ? null : "รายการนี้บันทึกไปแล้วด้วยข้อมูลอื่น — โหลดรายการใหม่แล้วตรวจก่อน" };
    }
    if (txRes.error) return { error: txRes.error.userMessage };

    // Only cash entries move the cash drawer; transfers count in P&L but not the drawer.
    if (paymentMethod === "cash") {
      // Append to cash ledger — best-effort (TOCTOU risk accepted for MVP; see ISSUE-056)
      const delta = type === "expense" ? -amount : amount;
      const prevBalance = await getLatestCashBalance(ctx.storeId);
      await addCashLedgerEntry({
        storeId: ctx.storeId,
        organizationId: ctx.organizationId,
        type: type === "cash_adjustment" ? "adjustment" : type,
        amount: Math.abs(delta),
        balanceAfter: prevBalance + delta,
        transactionId: txRes.data!.id,
        createdByUserId: user.id,
      });
    }

    revalidate();
    return { error: null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

export async function deleteTransactionAction(id: string): Promise<{ error: string | null }> {
  try {
    await requirePermission("cashflow.manage");
    const { user, ctx } = await getStoreContext();

    if (!UUID_RE.test(id)) return { error: "ID ไม่ถูกต้อง" };

    // Fetch transaction to check guards (MN-01, CR-02)
    const txRes = await getTransaction(id, ctx.storeId);
    if (txRes.error || !txRes.data) return { error: "ไม่พบรายการ" };
    const tx = txRes.data;
    const costType = (await listAccountingCategories(ctx.storeId)).data?.find((c) => c.id === tx.categoryId)?.costType;
    const isRent = isRentExpense({ ...tx, costType });
    if (isRent && !canViewRent(ctx.role)) {
      await logRentDenied("deleteTransaction", user, ctx);
      return { error: "ไม่พบรายการ" };
    }

    // MN-01: Block deletion of POS-linked transactions
    if (tx.orderId) return { error: "รายการที่เชื่อมกับออร์เดอร์ไม่สามารถลบได้" };

    // รายการจากบิลซื้อ: ลบตรงนี้แล้วบิล/ราคาวัตถุดิบจะไม่ตรงกับเงิน
    if (await isPurchaseBillTransaction(id)) return { error: "รายการนี้มาจากบิลซื้อ — ยกเลิกที่ ต้นทุน → บิลซื้อ" };

    // ต้องลบรายการให้สำเร็จก่อนแล้วค่อยกลับรายการเงินสด — ถ้าเขียน ledger ก่อนแล้วลบไม่ผ่าน
    // (เช่น RLS ปฏิเสธ) ยอดเงินสดในลิ้นชักจะถูกหักทิ้งทั้งที่รายการยังอยู่
    const removeImages = await transactionImageCleanup(ctx.storeId, id);
    const result = await deleteTransaction(id, ctx.storeId);
    // หุ้นส่วนเป็นคนจ่ายรายการนี้: ฐานข้อมูลไม่ให้ลบจนกว่าจะยกเลิกในสมุดหุ้นส่วน
    if (isPartnerLinkedError(result.error?.message)) return { error: partnerErrorMessage(result.error?.message) };
    if (result.error) return { error: result.error.code==="23503" && result.error.message.includes("finance_backdate_posted_transaction_fk") ? "รายการที่ผ่านอนุมัติย้อนหลังไม่สามารถลบโดยตรง เพื่อรักษาประวัติการอนุมัติและยอดเงินสด" : result.error.userMessage };
    if (!(await removeImages().catch(() => false))) {
      await logSystemEvent({ level: "warn", source: "accounting", action: "deleteTransactionImages", message: "ลบรายการแล้วแต่ลบไฟล์รูปใบเสร็จไม่สำเร็จ", organizationId: ctx.organizationId, storeId: ctx.storeId, actorUserId: user.id, context: { transactionId: id } });
    }

    // CR-02: Reverse the cash ledger entry to maintain balance integrity — only for cash
    // transactions (transfers never touched the drawer, so there is nothing to reverse).
    if (tx.paymentMethod === "cash") {
      const originalDelta = tx.type === "expense" ? -tx.amount : tx.amount;
      const reversalDelta = -originalDelta;
      const prevBalance = await getLatestCashBalance(ctx.storeId);
      const ledgerRes = await addCashLedgerEntry({
        storeId: ctx.storeId,
        organizationId: ctx.organizationId,
        type: "adjustment",
        amount: Math.abs(reversalDelta),
        balanceAfter: prevBalance + reversalDelta,
        // สมุดเงินสดอ่านได้ทุกคนในร้าน จึงไม่เขียนว่ายอดนี้คือค่าเช่า
        note: isRent ? "ยกเลิกรายจ่าย" : `ยกเลิก: ${tx.categoryName}`,
        createdByUserId: user.id,
      });
      // ลบรายการไปแล้วแต่กลับรายการเงินสดไม่สำเร็จ — ต้องบอกให้รู้ ไม่ปล่อยให้ลิ้นชักเพี้ยนเงียบ ๆ
      if (ledgerRes.error) {
        revalidate();
        return { error: "ลบรายการแล้ว แต่ปรับยอดเงินสดในลิ้นชักไม่สำเร็จ กรุณาปรับเงินสดด้วยตนเอง" };
      }
    }

    revalidate();
    return { error: null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

/** รูปใบเสร็จของรายการ — RLS ให้เห็นเฉพาะรูปของรายการที่ผู้ใช้คนนี้เห็น */
export async function getTransactionPhotosAction(id: string): Promise<{ error: string | null; urls: string[] }> {
  try {
    await requirePermission("cashflow.view");
    const { ctx } = await getStoreContext();
    if (!UUID_RE.test(id)) return { error: "ID ไม่ถูกต้อง", urls: [] };
    const urls = await getTransactionImageUrls(ctx.storeId, id);
    return urls ? { error: null, urls } : { error: "โหลดรูปไม่สำเร็จ ลองใหม่อีกครั้ง", urls: [] };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด", urls: [] };
  }
}

export async function decideFinanceBackdateAction(id: string, decision: "approve" | "reject", note = "", cashEffect?: "current" | "historical"): Promise<{error: string | null}> {
  try {
    if (!UUID_RE.test(id) || !["approve","reject"].includes(decision) || note.length > 200 || (cashEffect!==undefined && !["current","historical"].includes(cashEffect))) return {error:"ข้อมูลคำขอไม่ถูกต้อง"};
    await requirePermission("cashflow.manage");
    const {user,ctx,resolved} = await getResolvedCurrentPermissions();
    const r = await decideFinanceBackdate({organizationId:ctx.organizationId,storeId:ctx.storeId,userId:user.id,role:ctx.role,canManage:resolved.can("cashflow.manage")},id,decision,note.trim(),cashEffect);
    if (!r.error) { revalidate(); revalidatePath("/approvals","page"); }
    return r;
  } catch (e) { return {error:e instanceof Error ? e.message : "ดำเนินการไม่สำเร็จ"}; }
}
