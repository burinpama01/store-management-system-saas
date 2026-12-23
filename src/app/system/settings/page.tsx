import { headers } from "next/headers";
import { requireSystemAccess } from "@/modules/auth/guards";
import { getPlatformSettings } from "@/modules/billing/platform-settings";
import { isSlip2goConfigured } from "@/modules/billing/slip2go";
import { SystemSettingsForm } from "./SystemSettingsForm";
import { BeamBillingSettings } from "./BeamBillingSettings";
import { getPlatformBeamPublicSettings } from "@/modules/billing/beam-settings";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/system/settings");

export const dynamic = "force-dynamic";

export default async function SystemSettingsPage() {
  await requireSystemAccess();
  const settings = await getPlatformSettings();
  const beam = await getPlatformBeamPublicSettings();

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const connectWebhookUrl = host ? `${proto}://${host}/api/connect/v1/webhooks/jdc/order` : "";

  return (
    <div className="space-y-5">
      <div className="page-header">
        <div>
          <h1 className="page-title">ตั้งค่าแพลตฟอร์ม</h1>
          <p className="page-kicker">ช่องทางรับชำระเงินค่าสมาชิก SaaS และอีเมลผู้ส่งคำขอ Enterprise</p>
        </div>
      </div>
      <BeamBillingSettings settings={beam} webhookUrl={host ? `${proto}://${host}/api/billing/beam/webhook` : "/api/billing/beam/webhook"} />
      <SystemSettingsForm
        settings={settings}
        slipReady={isSlip2goConfigured()}
        connectWebhookUrl={connectWebhookUrl}
      />
    </div>
  );
}
