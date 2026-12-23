import type { Role } from "@/modules/tenants/types";

/** ชื่อบทบาทภาษาไทยที่เดียวของระบบ — หน้าจอห้ามแสดงค่า role ดิบจากฐานข้อมูล */
export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "ผู้ดูแลแพลตฟอร์ม",
  owner: "เจ้าของร้าน",
  admin: "แอดมิน",
  manager: "ผู้จัดการ",
  cashier: "แคชเชียร์",
  staff: "พนักงาน",
};

export function roleLabel(role: string | null | undefined): string {
  return ROLE_LABELS[role as Role] ?? "ผู้ใช้";
}
