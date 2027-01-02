import Link from "next/link";
import type { BillingState } from "@/modules/billing/types";
import { hasBillingAccess } from "@/modules/billing/pricing";

/** สถานะแพ็กเกจที่มีผลกับข้อความท้ายขั้นเตรียมร้าน — ด่านเดียวกับ guards.ts (ไม่มีแพ็กเกจ = ถูกพาไปหน้าแพ็กเกจ) */
export type PackageStatus = "trial" | "active" | "none";

export function getPackageStatus(state: BillingState | null, isSuperAdmin = false, now: Date = new Date()): PackageStatus {
  if (isSuperAdmin) return "active";
  if (!state || !hasBillingAccess(state, now)) return "none";
  return state.promoTrial ? "trial" : "active";
}

const PACKAGE_TEXT: Record<PackageStatus, string> = {
  trial: "เพิ่มพนักงานทำภายหลังได้ ทำเองคนเดียวก็เริ่มขายได้ ส่วนแพ็กเกจเลือกก่อนหมดช่วงทดลอง:",
  active: "เพิ่มพนักงานทำภายหลังได้ ทำเองคนเดียวก็เริ่มขายได้:",
  none: "ต้องเลือกแพ็กเกจก่อน จึงจะเปิดหน้าตั้งค่าและหน้าขายได้ ส่วนพนักงานเพิ่มภายหลังได้:",
};

export function SetupFootnote({ status, canAddStaff }: { status: PackageStatus; canAddStaff: boolean }) {
  return (
    <p
      className={
        status === "none"
          ? "rounded-[var(--radius-lg)] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"
          : "text-xs text-[var(--muted)]"
      }
    >
      {PACKAGE_TEXT[status]}{" "}
      {/* ไม่มีแพ็กเกจ = หน้าพนักงานยังเปิดไม่ได้ จึงให้ลิงก์เดียวที่ไปต่อได้จริง */}
      {canAddStaff && status !== "none" ? (
        <>
          <Link href="/staff" className="font-bold underline">
            พนักงาน
          </Link>{" "}
          ·{" "}
        </>
      ) : null}
      <Link href="/settings/billing" className="font-bold underline">
        แพ็กเกจ
      </Link>
    </p>
  );
}
