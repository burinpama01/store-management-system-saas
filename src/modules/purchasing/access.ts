import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { readBillingStateStrict } from "@/modules/billing/billing-service";
import { canUseFeature } from "@/modules/billing/types";
import { isInventoryEnabled } from "@/modules/inventory/repository";
import { BILLING_UNREADABLE, decidePurchaseSubmit, EXPENSE_BILLS_UNREADABLE } from "./access-policy";
import { readExpenseBillsEnabled } from "./repository";
import { INGREDIENT_EXPENSE_CATEGORIES } from "./types";

/** ด่านส่งบิลซื้อ/อัปโหลดรูปของพนักงานทุกระดับ (Plan v5) — DB ตรวจซ้ำใน purchase_assert_submitter */
export async function getPurchaseSubmitAccess() {
  const { user, ctx } = await getResolvedCurrentPermissions();
  const billing = await readBillingStateStrict(ctx.organizationId);
  const hasStockManagement = billing && canUseFeature(billing, "stockManagement");
  const [inventoryEnabled, expenseBillsEnabled] = hasStockManagement
    ? await Promise.all([isInventoryEnabled(ctx.storeId), readExpenseBillsEnabled(ctx.storeId)])
    : [false, false];
  const decision = decidePurchaseSubmit({ hasStockManagement, inventoryEnabled, expenseBillsEnabled, role: ctx.role });
  return { user, ctx, decision };
}

/**
 * ข้อความปฏิเสธของหน้าบิลฝั่งผู้จัดการ (ด่านคลังใช้ร่วมกับหน้าอื่น และเห็นแพ็กเกจที่อ่านไม่สำเร็จเป็นฟรี)
 * อ่านแพ็กเกจไม่สำเร็จ = บอกให้ลองใหม่ ไม่ใช่บอกว่าต้องอัปเกรด
 */
export async function purchaseDenyMessage(organizationId: string, message: string): Promise<string> {
  return (await readBillingStateStrict(organizationId)) ? message : BILLING_UNREADABLE;
}

/**
 * เปิดโหมดแนบบิลแล้ว รายจ่ายวัตถุดิบลงตรงในบัญชีไม่ได้ (ต้องผ่านบิล — ไม่งั้นเงินสดถูกตัดสองครั้ง)
 * คืนเหตุผลที่ปฏิเสธ หรือ null ถ้าลงได้ · แพ็กเกจไม่มีสต็อก = ส่งบิลไม่ได้ จึงไม่กัน
 * อ่านสวิตช์หรือแพ็กเกจไม่สำเร็จ = ไม่รับรายการ (retry) ห้ามนับเป็นปิดหรือเป็นแพ็กเกจฟรี
 */
export async function ingredientExpenseBlock(scope: { organizationId: string; storeId: string }, categoryName: string): Promise<{ message: string; retry: boolean } | null> {
  if (!INGREDIENT_EXPENSE_CATEGORIES.includes(categoryName.trim())) return null;
  const enabled = await readExpenseBillsEnabled(scope.storeId);
  if (enabled === null) return { message: EXPENSE_BILLS_UNREADABLE, retry: true };
  if (!enabled) return null;
  const billing = await readBillingStateStrict(scope.organizationId);
  if (!billing) return { message: BILLING_UNREADABLE, retry: true };
  if (!canUseFeature(billing, "stockManagement")) return null;
  return { message: "รายจ่ายวัตถุดิบต้องลงผ่านปุ่ม แนบบิลซื้อ (ระบบลงรายจ่ายให้จากบิล)", retry: false };
}
