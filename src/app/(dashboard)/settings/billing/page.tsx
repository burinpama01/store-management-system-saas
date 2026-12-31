import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { canUseFeature, DEFAULT_BILLING_STATE } from "@/modules/billing/types";
import { getPlatformSettings } from "@/modules/billing/platform-settings";
import { hasBillingAccess } from "@/modules/billing/pricing";
import { isExpiringState } from "@/modules/billing/types";
import { getBusinessPriceMap, getFreeTrialEligibility, listBillingPrices } from "@/modules/billing/pricing-repository";
import { isSlip2goConfigured } from "@/modules/billing/slip2go";
import { listEnterpriseRequestsForOrg } from "@/modules/enterprise/repository";
import { getAiUsageSummary } from "@/modules/ai/quota";
import { listCreditPacks, listTopupHistory } from "@/modules/ai/credits";
import { BillingManager } from "./BillingManager";
import { AiUsagePanel } from "./AiUsagePanel";
import { getPlatformBeamPublicSettings } from "@/modules/billing/beam-settings";
import { getLatestPlatformBillingOrder, getPendingPlatformBillingOrder } from "@/modules/billing/beam-billing";
import { PLAN_LABELS } from "@/modules/billing/types";
import { getPayableEnterpriseOffer } from "@/modules/billing/enterprise-offer-repository";
import { describeOffer } from "@/modules/billing/enterprise-offer";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/settings/billing");

export const dynamic = "force-dynamic";

export default async function BillingSettingsPage() {
  const { ctx, user, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("settings.view")) {
    // ห้าม redirect ไป /dashboard: ด่านบิลใน guards จะเด้งกลับมาที่นี่ทันที
    // กลายเป็นวนไม่จบ = จอขาวสำหรับพนักงานทุกครั้งที่แพ็กเกจหมดอายุ
    const state = (await getOrganizationBillingState(ctx.organizationId)) ?? DEFAULT_BILLING_STATE;
    if (hasBillingAccess(state)) redirect("/dashboard");
    return <BillingLockedNotice orgName={ctx.orgName} />;
  }

  const billingState =
    (await getOrganizationBillingState(ctx.organizationId)) ?? DEFAULT_BILLING_STATE;
  const settings = await getPlatformSettings();
  const beam = settings.billingProvider === "beam" ? await getPlatformBeamPublicSettings() : null;
  const beamOrder = resolved.can("billing.manage") ? await getPendingPlatformBillingOrder(ctx.organizationId) : null;
  // รายการล่าสุดล้ม = ร้านเคยพยายามจ่ายแล้วไม่สำเร็จ ต้องบอกก่อนให้เลือกใหม่
  const latestOrder = resolved.can("billing.manage") && !beamOrder
    ? await getLatestPlatformBillingOrder(ctx.organizationId)
    : null;
  const prices = await listBillingPrices();
  const businessPrices = await getBusinessPriceMap();
  const freeTrial = await getFreeTrialEligibility(ctx.organizationId, user.id);
  const enterpriseRequests = await listEnterpriseRequestsForOrg(ctx.organizationId);
  const latestEnterpriseRequest = enterpriseRequests[0] ?? null;

  const active = hasBillingAccess(billingState);

  // ข้อเสนอต่ออายุ Enterprise ที่ซุปเปอร์แอดมินตั้งไว้ให้บัญชีนี้ (ส่วนใหญ่ไม่มี = null)
  const offer = resolved.can("billing.manage")
    ? await getPayableEnterpriseOffer(ctx.organizationId)
    : null;

  const [aiSummary, aiPacks, aiHistory] = await Promise.all([
    getAiUsageSummary({ organizationId: ctx.organizationId }),
    listCreditPacks(),
    listTopupHistory(ctx.organizationId),
  ]);

  return (
    <>
    <BillingManager
      orgName={ctx.orgName}
      plan={billingState.plan}
      currentPeriodEnd={billingState.currentPeriodEnd}
      isActive={active}
      prices={prices}
      businessPrices={businessPrices}
      currentBusiness={billingState.business ?? null}
      canManage={resolved.can("billing.manage")}
      paymentConfigured={Boolean(beamOrder || beam?.configured || settings.promptpayId || settings.promptpayStaticPayload)}
      beamEnabled={Boolean(beam?.enabled || beamOrder)}
      beamFallbackEnabled={Boolean(beam?.fallbackEnabled && beam.environment === "live")}
      beamOrder={beamOrder}
      lastPaymentFailed={
        latestOrder?.status === "failed"
          ? { planLabel: PLAN_LABELS[latestOrder.plan], amount: Number(latestOrder.amount) }
          : null
      }
      recipientName={settings.promptpayName}
      slipVerificationReady={isSlip2goConfigured()}
      promoTrial={billingState.promoTrial === true}
      expires={isExpiringState(billingState)}
      freeTrialAvailable={freeTrial.available}
      freeTrialEndsAt={freeTrial.campaignEndsAt}
      enterpriseOffer={
        offer
          ? {
              amount: offer.amount,
              summary: describeOffer(offer, billingState.currentPeriodEnd || null),
              note: null,
            }
          : null
      }
      enterpriseRequest={
        latestEnterpriseRequest
          ? { status: latestEnterpriseRequest.status, createdAt: latestEnterpriseRequest.createdAt }
          : null
      }
    />
      <div className="page-shell pt-0">
        <AiUsagePanel
          initialSummary={aiSummary}
          initialPacks={aiPacks}
          initialHistory={aiHistory}
          canManageBilling={resolved.can("billing.manage")}
          paymentConfigured={Boolean(settings.promptpayId || settings.promptpayStaticPayload)}
          recipientName={settings.promptpayName}
          aiIncluded={canUseFeature(billingState, "aiAssistant") || canUseFeature(billingState, "aiVision")}
        />
      </div>
    </>
  );
}

/** พนักงานที่ไม่มีสิทธิ์ดูการเรียกเก็บเงิน แต่แพ็กเกจหมดอายุ — บอกให้ไปตามเจ้าของร้าน */
function BillingLockedNotice({ orgName }: Readonly<{ orgName: string }>) {
  return (
    <div className="page-shell">
      <div className="page-header">
        <div>
          <h1 className="page-title">แพ็กเกจหมดอายุ</h1>
          <p className="page-kicker">{orgName}</p>
        </div>
      </div>
      <section className="panel max-w-xl p-5">
        <p className="text-sm text-[var(--ink-2)]">
          แพ็กเกจของร้านหมดอายุหรือยังไม่ได้ชำระเงิน จึงใช้งานระบบต่อไม่ได้ชั่วคราว
        </p>
        <p className="mt-2 text-sm text-[var(--muted)]">
          บัญชีของคุณไม่มีสิทธิ์จัดการการชำระเงิน กรุณาแจ้งเจ้าของร้านหรือผู้จัดการให้ต่ออายุแพ็กเกจ
        </p>
      </section>
    </div>
  );
}
