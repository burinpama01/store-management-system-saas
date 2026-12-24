import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getAdvancedPayrollAccess } from "@/modules/hr/advanced/store-payroll";
import { loadApprovals } from "@/modules/approvals/load";
import { ApprovalCenter } from "./ApprovalCenter";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/approvals");

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("attendance.manage")) redirect("/dashboard");
  const access = await getAdvancedPayrollAccess(ctx.organizationId, ctx.storeId);
  const advancesEnabled = access.entitled && access.settings.switches.salaryAdvance;
  const { pending, done, errors } = await loadApprovals({
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    timezone: ctx.storeTimezone,
    viewerUserId: user.id,
    advancesEnabled,
  });
  return (
    <ApprovalCenter
      storeName={ctx.storeName}
      pending={pending}
      done={done}
      errors={errors}
      kinds={advancesEnabled ? ["backdate", "advance", "leave"] : ["backdate", "leave"]}
    />
  );
}
