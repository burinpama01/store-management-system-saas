/**
 * ใครเห็น/แก้สมุดหุ้นส่วนได้ (pure — เทสต์ได้) ตรงกับ can_view_partner_ledger ในฐานข้อมูล
 * - แก้: เจ้าของร้าน · ดู: เจ้าของร้าน และหุ้นส่วนที่ผูกบัญชีไว้ (ทุกบทบาท)
 * - แอดมินที่ไม่ใช่หุ้นส่วน ผู้จัดการ แคชเชียร์ พนักงาน: ไม่เห็น
 * - แพ็กเกจที่มีรายงานขั้นสูง (Standard ขึ้นไป หรือ Business ที่เลือกรายงานขั้นสูง)
 */
const OWNER_ROLES: readonly string[] = ["super_admin", "owner"];

export type PartnerAccessDecision =
  | { allowed: true; canEdit: boolean }
  | { allowed: false; reason: "role" | "plan"; message: string };

export function decidePartnerAccess(input: {
  role: string;
  isLinkedPartner: boolean;
  hasAdvancedReports: boolean;
  planLockMessage?: string | null;
}): PartnerAccessDecision {
  const canEdit = OWNER_ROLES.includes(input.role);
  if (!canEdit && !input.isLinkedPartner) {
    return { allowed: false, reason: "role", message: "สมุดหุ้นส่วนดูได้เฉพาะเจ้าของร้านและหุ้นส่วน" };
  }
  if (!input.hasAdvancedReports) {
    return { allowed: false, reason: "plan", message: input.planLockMessage ?? "สมุดหุ้นส่วนอยู่ในแพ็กเกจที่มีรายงานขั้นสูง (Standard ขึ้นไป)" };
  }
  return { allowed: true, canEdit };
}
