import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { canUseFeature, DEFAULT_BILLING_STATE } from "@/modules/billing/types";
import { isInventoryEnabled } from "@/modules/inventory/repository";
import { decidePurchaseSubmit, EXPENSE_BILLS_UNREADABLE } from "./access-policy";
import { readExpenseBillsEnabled } from "./repository";
import { INGREDIENT_EXPENSE_CATEGORIES } from "./types";

/** ด่านส่งบิลซื้อ/อัปโหลดรูปของพนักงานทุกระดับ (Plan v5) — DB ตรวจซ้ำใน purchase_assert_submitter */
export async function getPurchaseSubmitAccess() {
  const { user, ctx } = await getResolvedCurrentPermissions();
  const billing = (await getOrganizationBillingState(ctx.organizationId)) ?? DEFAULT_BILLING_STATE;
  const hasStockManagement = canUseFeature(billing, "stockManagement");
  const [inventoryEnabled, expenseBillsEnabled] = hasStockManagement
    ? await Promise.all([isInventoryEnabled(ctx.storeId), readExpenseBillsEnabled(ctx.storeId)])
    : [false, false];
  const decision = decidePurchaseSubmit({ hasStockManagement, inventoryEnabled, expenseBillsEnabled, role: ctx.role });
  return { user, ctx, decision };
}

/**
 * เปิดโหมดแนบบิลแล้ว รายจ่ายวัตถุดิบลงตรงในบัญชีไม่ได้ (ต้องผ่านบิล — ไม่งั้นเงินสดถูกตัดสองครั้ง)
 * คืนเหตุผลที่ปฏิเสธ หรือ null ถ้าลงได้ · แพ็กเกจไม่มีสต็อก = ส่งบิลไม่ได้ จึงไม่กัน
 * อ่านสวิตช์ไม่สำเร็จ = ไม่รับรายการ (retry) โดยไม่ดูแพ็กเกจต่อ เพราะตอนฐานข้อมูลสะดุด แพ็กเกจจะถูกอ่านเป็นฟรี
 */
export async function ingredientExpenseBlock(scope: { organizationId: string; storeId: string }, categoryName: string): Promise<{ message: string; retry: boolean } | null> {
  if (!INGREDIENT_EXPENSE_CATEGORIES.includes(categoryName.trim())) return null;
  const enabled = await readExpenseBillsEnabled(scope.storeId);
  if (enabled === null) return { message: EXPENSE_BILLS_UNREADABLE, retry: true };
  if (!enabled) return null;
  const billing = (await getOrganizationBillingState(scope.organizationId)) ?? DEFAULT_BILLING_STATE;
  if (!canUseFeature(billing, "stockManagement")) return null;
  return { message: "รายจ่ายวัตถุดิบต้องลงผ่านปุ่ม แนบบิลซื้อ (ระบบลงรายจ่ายให้จากบิล)", retry: false };
}
