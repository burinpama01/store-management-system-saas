import { getInventoryAccess } from "@/modules/inventory/access";
import { purchaseDenyMessage } from "@/modules/purchasing/access";
import { listInventoryItems, listSuppliers } from "@/modules/inventory/repository";
import { EXPENSE_BILLS_UNREADABLE } from "@/modules/purchasing/access-policy";
import { listExpenseCategories, listPurchaseBills, loadRememberedLines, readExpenseBillsEnabled } from "@/modules/purchasing/repository";
import { CostingHeader, CostingLocked } from "../CostingChrome";
import { getStoreTaxProfile } from "@/modules/tax/repository";
import { ExpenseBillsSwitch } from "./ExpenseBillsSwitch";
import { PurchaseBillsManager } from "./PurchaseBillsManager";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/costing/purchases");

export const dynamic = "force-dynamic";

export default async function CostingPurchasesPage() {
  const { user, ctx, decision } = await getInventoryAccess();
  if (!decision.allowed) return <CostingLocked message={await purchaseDenyMessage(ctx.organizationId, decision.message)} />;

  const [billsRes, itemsRes, suppliersRes, categoriesRes, rememberedRes, taxRes, expenseMode] = await Promise.all([
    listPurchaseBills(ctx.storeId),
    listInventoryItems(ctx.storeId),
    listSuppliers(ctx.storeId),
    listExpenseCategories(ctx.storeId),
    loadRememberedLines(ctx.storeId),
    getStoreTaxProfile(ctx.storeId),
    readExpenseBillsEnabled(ctx.storeId),
  ]);
  const error = billsRes.error ?? itemsRes.error ?? suppliersRes.error ?? categoriesRes.error ?? rememberedRes.error ?? taxRes.error;
  if (error) return <CostingLocked message={error} />;
  if (expenseMode === null) return <CostingLocked message={EXPENSE_BILLS_UNREADABLE} />;

  return (
    <section className="page-shell max-w-5xl space-y-5">
      <CostingHeader
        active="/costing/purchases"
        title="บิลซื้อ"
        description="บันทึกบิลซื้อ → อัปเดตราคาซื้อ + ลงรายจ่าย (และรับเข้าคลังถ้าสาขานับสต็อก) · บิลเขียนมือ/บิลจากพนักงานต้องอนุมัติ · รูปบิลเก็บเป็นหลักฐานยื่นภาษี"
      />
      <ExpenseBillsSwitch enabled={expenseMode} stockOn={decision.enabled} canToggle={decision.canToggle} />
      <PurchaseBillsManager
        bills={billsRes.data ?? []}
        items={(itemsRes.data ?? []).filter((i) => i.isActive)}
        suppliers={(suppliersRes.data ?? []).filter((s) => s.isActive)}
        categories={categoriesRes.data ?? []}
        remembered={rememberedRes.data ?? []}
        vatRegistered={taxRes.data?.vatRegistered === true}
        enabled={decision.enabled || expenseMode}
        stockOn={decision.enabled}
        expenseMode={expenseMode}
        canEdit={decision.canEdit}
        role={ctx.role}
        userId={user.id}
      />
    </section>
  );
}
