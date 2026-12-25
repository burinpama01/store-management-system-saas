/**
 * ใครส่งบิลซื้อ/อนุมัติได้ (pure — เทสต์ได้) · Plan v5
 * - ส่งบิล (รวมบิลเงินสดเขียนมือ): สมาชิกสาขาทุกระดับ เมื่อแพ็กเกจมี stockManagement และสาขาเปิดคลังหรือเปิดแนบบิลในรายจ่าย (v6)
 * - รออนุมัติเมื่อ: ไม่ใช่เจ้าของ และ (บิลเขียนมือ หรือผู้ส่งต่ำกว่าผู้จัดการ) — ตรงกับ purchase_bill_post ใน DB
 * - อนุมัติ: ผู้จัดการขึ้นไป ห้ามอนุมัติบิลที่ตัวเองส่ง ยกเว้นเจ้าของร้าน
 */
import type { EvidenceKind } from "./types";

export const PURCHASE_MANAGER_ROLES = ["super_admin", "owner", "admin", "manager"] as const;
export const PURCHASE_OWNER_ROLES = ["super_admin", "owner"] as const;

export const isPurchaseManager = (role: string) => (PURCHASE_MANAGER_ROLES as readonly string[]).includes(role);
export const isPurchaseOwner = (role: string) => (PURCHASE_OWNER_ROLES as readonly string[]).includes(role);

export const EXPENSE_BILLS_UNREADABLE = "อ่านการตั้งค่าแนบบิลไม่สำเร็จ — ลองใหม่อีกครั้ง";

export const BILLING_UNREADABLE = "อ่านข้อมูลแพ็กเกจของร้านไม่สำเร็จ — ลองใหม่อีกครั้ง";

export type PurchaseSubmitDecision = { allowed: true; isManager: boolean; isOwner: boolean; stockOn: boolean; expenseMode: boolean } | { allowed: false; message: string };

export function decidePurchaseSubmit(input: {
  /** null = อ่านแพ็กเกจไม่สำเร็จ (ห้ามนับเป็นแพ็กเกจฟรี) */
  hasStockManagement: boolean | null;
  inventoryEnabled: boolean;
  /** โหมดแนบบิลจากรายจ่าย (v6): อัปเดตราคาได้โดยไม่ต้องเปิดนับสต็อก · null = อ่านสวิตช์ไม่สำเร็จ */
  expenseBillsEnabled: boolean | null;
  role: string;
}): PurchaseSubmitDecision {
  if (input.hasStockManagement === null) return { allowed: false, message: BILLING_UNREADABLE };
  if (!input.hasStockManagement) return { allowed: false, message: "การส่งบิลซื้ออยู่ในแพ็กเกจที่มีระบบสต็อก" };
  if (input.expenseBillsEnabled === null) return { allowed: false, message: EXPENSE_BILLS_UNREADABLE };
  if (!input.inventoryEnabled && !input.expenseBillsEnabled) {
    return { allowed: false, message: "สาขานี้ยังไม่ได้เปิดแนบบิลในรายจ่ายหรือคลังวัตถุดิบ — เจ้าของเปิดได้ที่ ต้นทุน → บิลซื้อ" };
  }
  return {
    allowed: true,
    isManager: isPurchaseManager(input.role),
    isOwner: isPurchaseOwner(input.role),
    stockOn: input.inventoryEnabled,
    expenseMode: input.expenseBillsEnabled,
  };
}

/** บิลนี้จะรออนุมัติไหม (แสดงในฟอร์มก่อนกดส่ง) */
export function needsApproval(role: string, kind: EvidenceKind): boolean {
  if (isPurchaseOwner(role)) return false;
  return kind === "handwritten" || !isPurchaseManager(role);
}

/** ผู้ใช้คนนี้อนุมัติบิลนี้ได้ไหม (ซ่อนปุ่ม — DB ตรวจซ้ำ) */
export function canApproveBill(input: { role: string; userId: string; postedBy: string | null }): boolean {
  if (!isPurchaseManager(input.role)) return false;
  return input.postedBy !== input.userId || isPurchaseOwner(input.role);
}
