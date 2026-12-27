/**
 * โหลดรายจ่ายแบบละเอียดผ่าน client ของผู้ใช้ (RLS) — ผู้เรียกต้องเช็ก canViewExpenseReport ก่อน
 * อ่านไม่ครบแหล่งใดแหล่งหนึ่ง = ไม่แสดงยอดรวม (ยอดขาดอันตรายกว่าไม่มียอด)
 */
import { listCostBudgets, listExpenseCategories } from "@/modules/costing/break-even-repository";
import { logSystemEvent } from "@/modules/system/event-log";
import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { buildExpenseReport, type ExpenseReport, type ExpenseTransaction } from "./expense-report";
import { loadAllRows } from "./pagination";

interface TransactionRow {
  id: string;
  date: string;
  amount: number | string;
  note: string | null;
  payment_method: string | null;
  category_id: string | null;
  category_name: string | null;
}

async function listExpenseTransactions(storeId: string, from: string, to: string): Promise<ExpenseTransaction[]> {
  const supabase = await createSupabaseServerClient();
  const rows = await loadAllRows<TransactionRow>((start, end) =>
    supabase
      .from("transactions")
      .select("id, date, amount, note, payment_method, category_id, category_name")
      .eq("store_id", storeId)
      .eq("type", "expense")
      .gte("date", from)
      .lte("date", to)
      .order("id")
      .range(start, end)
      .returns<TransactionRow[]>(),
  );
  return rows.map((row) => ({
    id: row.id,
    date: row.date,
    amount: Number(row.amount),
    note: row.note?.trim() || null,
    paymentMethod: row.payment_method === "transfer" ? "transfer" : "cash",
    categoryId: row.category_id,
    categoryName: row.category_name?.trim() || "ไม่มีหมวด",
  }));
}

export async function getExpenseReport(
  scope: { organizationId: string; storeId: string; userId: string },
  from: string,
  to: string,
): Promise<{ data: ExpenseReport | null; error: string | null }> {
  const startedAt = Date.now();
  const log = (level: "info" | "error", message: string, context: Record<string, unknown> = {}) =>
    logSystemEvent({
      level,
      source: "reports.expenses",
      action: "getExpenseReport",
      message,
      organizationId: scope.organizationId,
      storeId: scope.storeId,
      actorUserId: scope.userId,
      durationMs: Date.now() - startedAt,
      context: { dateFrom: from, dateTo: to, ...context },
    }).catch(() => undefined);

  try {
    const [transactions, categories, budgets] = await Promise.all([
      listExpenseTransactions(scope.storeId, from, to),
      listExpenseCategories(scope.storeId),
      listCostBudgets(scope.storeId, true),
    ]);
    const failed = categories.error ?? budgets.error;
    if (failed) throw new Error(failed);
    const data = buildExpenseReport({
      from,
      to,
      transactions,
      categoryTypes: new Map(categories.data.map((c) => [c.id, c.costType])),
      budgets: budgets.data,
    });
    // log เฉพาะจำนวนรายการ ไม่เก็บยอดเงินหรือโน้ต
    await log("info", "โหลดรายงานรายจ่าย", { days: data.days, transactions: transactions.length, categories: data.groups.length, budgets: data.budgets.length });
    return { data, error: null };
  } catch (error) {
    const message = error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
    await log("error", `โหลดรายงานรายจ่ายไม่สำเร็จ: ${message}`);
    return { data: null, error: "โหลดรายจ่ายไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
  }
}
