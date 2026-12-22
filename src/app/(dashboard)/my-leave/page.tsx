/** ขอลา + คำขอของฉันทุกเรื่อง (หน้ารออนุมัติ A2) */
import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getStoreLocalDate } from "@/modules/attendance/date";
import { getAdvancedPayrollAccess } from "@/modules/hr/advanced/store-payroll";
import { loadMyRequests } from "@/modules/approvals/load";
import { MyLeaveView } from "./MyLeaveView";

export const dynamic = "force-dynamic";

export default async function MyLeavePage() {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("attendance.clock")) redirect("/dashboard");
  const access = await getAdvancedPayrollAccess(ctx.organizationId, ctx.storeId);
  const requests = await loadMyRequests({
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    timezone: ctx.storeTimezone,
    viewerUserId: user.id,
    advancesEnabled: access.entitled && access.settings.switches.salaryAdvance,
  });
  return <MyLeaveView today={getStoreLocalDate(ctx.storeTimezone)} storeName={ctx.storeName} requests={requests} />;
}
