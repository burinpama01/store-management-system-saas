import { getStoreLocalDate } from "@/modules/attendance/date";
import { listFinanceBackdates } from "@/modules/accounting/backdate-requests";
import { canApproveFinanceBackdate } from "@/modules/accounting/backdate-policy";
import { FinanceBackdatePanel } from "./FinanceBackdatePanel";
import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import {
  listTransactions,
  listAccountingCategories,
  getTransactionSummary,
} from "@/modules/accounting/repository";
import { listCashSessions, getCurrentCashDrawer } from "@/modules/cashflow/repository";
import { isRentExpense } from "@/modules/accounting/rent";
import { canViewRent } from "@/modules/costing/access-policy";
import { countTransactionImages } from "@/modules/accounting/transaction-images";
import { getStore } from "@/modules/stores/repository";
import { getPurchaseSubmitAccess } from "@/modules/purchasing/access";
import { getPartnerAccess } from "@/modules/partners/access";
import { listPayersByTransaction } from "@/modules/partners/repository";
import { AccountingManager } from "./AccountingManager";
import { CashSessionsHistory } from "./CashSessionsHistory";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/accounting");

export const dynamic = "force-dynamic";

export default async function AccountingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("cashflow.view")) redirect("/dashboard");

  const params = await searchParams;
  const today = getStoreLocalDate(ctx.storeTimezone);
  const monthStart = today.slice(0, 7) + "-01";
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const isValidDate = (s: string) => DATE_RE.test(s) && !isNaN(Date.parse(s));
  const dateFrom = isValidDate(params.dateFrom ?? "") ? params.dateFrom : monthStart;
  const dateTo = isValidDate(params.dateTo ?? "") ? params.dateTo : today;
  const canManageCashflow = resolved.can("cashflow.manage");
  const validTypes = canManageCashflow
    ? ["all", "income", "expense", "cash_adjustment"]
    : ["all", "income", "expense"];
  const typeFilter = validTypes.includes(params.type ?? "") ? params.type : "all";
  const showRent = canViewRent(ctx.role);
  const page = Math.max(1, parseInt(params.page ?? "1") || 1);

  const [txRes, catsRes, summary, cashBalance, cashSessionsRes, storeRes, billAccess] = await Promise.all([
    listTransactions(ctx.storeId, {
      dateFrom,
      dateTo,
      type: typeFilter as "all" | "income" | "expense" | "cash_adjustment",
      page,
      pageSize: 20,
      canViewRent: showRent,
    }),
    listAccountingCategories(ctx.storeId),
    getTransactionSummary(ctx.storeId, dateFrom, dateTo, showRent),
    getCurrentCashDrawer(ctx.storeId),
    listCashSessions(ctx.storeId, { limit: 30 }),
    getStore(ctx.storeId),
    getPurchaseSubmitAccess(),
  ]);

  const photoCounts = Object.fromEntries((await countTransactionImages((txRes.data ?? []).map((tx) => tx.id))) ?? []);

  // สมุดหุ้นส่วน: เจ้าของร้านเท่านั้นที่ระบุคนจ่ายได้ · ชื่อคนจ่ายเห็นเฉพาะเจ้าของร้านและหุ้นส่วน
  // ข้อมูลเสริม: อ่านไม่ได้ต้องไม่ทำให้หน้าบัญชีล้ม
  const partnerDecision = await getPartnerAccess().then((access) => access.decision, () => null);
  const partnerPayers = partnerDecision?.allowed ? await listPayersByTransaction((txRes.data ?? []).filter((tx) => tx.type === "expense" && tx.paymentMethod === "transfer").map((tx) => tx.id)) : {};

  const currency = storeRes.data?.currencyCode ?? "THB";
  const scope = {organizationId:ctx.organizationId,storeId:ctx.storeId,userId:user.id,role:ctx.role,canManage:canManageCashflow};
  const requests = await listFinanceBackdates(scope);

  return (
    <>
      <AccountingManager
        today={today}
        storeId={ctx.storeId}
        canAttachBill={billAccess.decision.allowed}
        billsRequired={billAccess.decision.allowed && billAccess.decision.expenseMode}
        canManage={canManageCashflow}
        canRecord={resolved.can("cashflow.record")}
        canViewTotals={resolved.can("reports.view")}
        initialTransactions={txRes.data ?? []}
        totalCount={txRes.count}
        photoCounts={photoCounts}
        partnerPayers={partnerPayers}
        canTagPartner={partnerDecision?.allowed === true && partnerDecision.canEdit}
        canViewRent={showRent}
        categories={(catsRes.data ?? []).filter((c) => showRent || !isRentExpense({ type: c.type, categoryName: c.name, costType: c.costType }))}
        summary={summary}
        cashBalance={cashBalance}
        dateFrom={dateFrom}
        dateTo={dateTo}
        typeFilter={typeFilter}
        page={page}
      />
      <div className="page-shell pt-0"><FinanceBackdatePanel rows={requests.data} error={requests.error} canApprove={canApproveFinanceBackdate(ctx.role,canManageCashflow)} /></div>
      <div className="page-shell pt-0">
        <CashSessionsHistory sessions={cashSessionsRes.data ?? []} currency={currency} />
      </div>
    </>
  );
}
