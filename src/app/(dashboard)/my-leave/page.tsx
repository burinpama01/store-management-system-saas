/** ขอลา + คำขอของฉันทุกเรื่อง (หน้ารออนุมัติ A2) */
import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getStoreLocalDate } from "@/modules/attendance/date";
import { getActiveRecordToday } from "@/modules/attendance/repository";
import { storeClock } from "@/modules/attendance/my-view";
import { getAdvancedPayrollAccess } from "@/modules/hr/advanced/store-payroll";
import { loadMyRequests } from "@/modules/approvals/load";
import { MyLeaveView } from "./MyLeaveView";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/my-leave");

export const dynamic = "force-dynamic";

export default async function MyLeavePage() {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("attendance.clock")) redirect("/dashboard");
  const access = await getAdvancedPayrollAccess(ctx.organizationId, ctx.storeId);
  const today = getStoreLocalDate(ctx.storeTimezone);
  const active = await getActiveRecordToday(user.id, ctx.organizationId, today);
  const requests = await loadMyRequests({
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    timezone: ctx.storeTimezone,
    viewerUserId: user.id,
    advancesEnabled: access.entitled && access.settings.switches.salaryAdvance,
  });
  return <MyLeaveView today={today} workingSince={active ? storeClock(active.clockInAt, ctx.storeTimezone) : null} storeName={ctx.storeName} requests={requests} />;
}
