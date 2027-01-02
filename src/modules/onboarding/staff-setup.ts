// ขั้นเตรียมพนักงาน — แยกจาก readiness เพราะไม่ใช่เงื่อนไขของการขายบิลแรก
// จึงไม่นับในแถบ "ขั้นต่อไป" และไม่ส่งแจ้งเตือน แต่ยังเห็นได้หลังร้านเริ่มขายแล้ว
export type StaffSetupStepId = "staff-accounts" | "staff-pay" | "staff-checklist";

export type StaffSetupSnapshot = Readonly<{
  /** บัญชีพนักงานของสาขานี้ (ไม่นับเจ้าของ) */
  staff: number;
  /** ในจำนวนนั้น ตั้งค่าจ้างแล้วกี่คน */
  staffWithPay: number;
  checklistEnabled: boolean;
}>;

export type StaffSetupStep = Readonly<{
  id: StaffSetupStepId;
  status: "complete" | "pending";
  href: string;
  title: string;
  desc: string;
}>;

/** ตั้งค่าจ้างแล้ว = ช่องเงินของประเภทค่าจ้างที่เลือกมากกว่า 0 (บันทึกโปรไฟล์ที่ค่าจ้างเป็น 0 ยังไม่นับ) */
export function hasPaySet(profile: {
  pay_type: string;
  monthly_salary: number;
  daily_rate: number;
  hourly_rate: number;
}): boolean {
  if (profile.pay_type === "monthly") return Number(profile.monthly_salary) > 0;
  if (profile.pay_type === "daily") return Number(profile.daily_rate) > 0;
  if (profile.pay_type === "hourly") return Number(profile.hourly_rate) > 0;
  return false;
}

export function getStaffSetup(s: StaffSetupSnapshot): { steps: StaffSetupStep[]; completed: number } {
  const hasAccounts = s.staff > 0;
  const steps: StaffSetupStep[] = [
    {
      id: "staff-accounts",
      status: hasAccounts ? "complete" : "pending",
      href: "/staff",
      title: "สร้างบัญชีให้พนักงาน",
      desc: hasAccounts
        ? `มีบัญชีพนักงานแล้ว ${s.staff} คน เพิ่มคนต่อไปได้ที่หน้าเดิม`
        : "กด “เพิ่มพนักงานใหม่” ใส่อีเมล รหัสผ่านชั่วคราว และบทบาท แล้วส่งให้พนักงานเข้าสู่ระบบ",
    },
    {
      id: "staff-pay",
      status: hasAccounts && s.staffWithPay >= s.staff ? "complete" : "pending",
      href: "/staff",
      title: "ตั้งค่าจ้างและวันทำงาน",
      desc: hasAccounts
        ? `ตั้งค่าจ้างแล้ว ${s.staffWithPay} จาก ${s.staff} คน ระบบใช้คิดเงินจากเวลาเข้า-ออกงาน`
        : "ทำหลังมีบัญชีพนักงานแล้ว ระบบใช้คิดเงินจากเวลาเข้า-ออกงาน",
    },
    {
      id: "staff-checklist",
      status: s.checklistEnabled ? "complete" : "pending",
      href: "/settings/operations",
      title: "เปิดเช็กลิสต์เปิด-ปิดร้าน (ไม่บังคับ)",
      desc: "เลือกแม่แบบ ตั้งผู้รับผิดชอบ แล้วกดเปิดใช้ เมื่อเปิดแล้วผู้รับผิดชอบต้องส่งเช็กลิสต์ก่อนออกงาน",
    },
  ];
  return { steps, completed: steps.filter((step) => step.status === "complete").length };
}
