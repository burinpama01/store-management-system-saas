import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { canUseFeature, DEFAULT_BILLING_STATE, explainFeatureLock } from "@/modules/billing/types";
import { decidePartnerAccess } from "./access-policy";
import { isLinkedPartner } from "./repository";

/** ด่านเดียวของหน้า/แอ็กชันหุ้นส่วน (ฐานข้อมูลตรวจสิทธิ์ซ้ำอีกชั้น) */
export async function getPartnerAccess() {
  const { user, ctx } = await getResolvedCurrentPermissions();
  const [billing, linked] = await Promise.all([
    getOrganizationBillingState(ctx.organizationId),
    isLinkedPartner(ctx.storeId, user.id),
  ]);
  const state = billing ?? DEFAULT_BILLING_STATE;
  const hasAdvancedReports = canUseFeature(state, "advancedReports");
  const decision = decidePartnerAccess({
    role: ctx.role,
    isLinkedPartner: linked,
    hasAdvancedReports,
    planLockMessage: hasAdvancedReports ? null : explainFeatureLock(state, "advancedReports"),
  });
  return { user, ctx, decision };
}
