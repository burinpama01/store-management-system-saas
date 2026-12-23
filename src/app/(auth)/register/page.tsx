import { FREE_TRIAL_DAYS, isFreeTrialCampaignOpen } from "@/modules/billing/free-trial";
import { getFreeTrialCampaign } from "@/modules/billing/platform-settings";
import { RegisterForm } from "./RegisterForm";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/register");

// อ่านสถานะแคมเปญทุกครั้ง ให้ข้อเสนอตรงกับหน้าแรกและสิทธิ์ที่ได้จริงตอนสมัคร
export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  // อ่านไม่ได้ = ไม่โฆษณาข้อเสนอที่ยืนยันไม่ได้ แต่ยังสมัครได้
  const trialOpen = await getFreeTrialCampaign()
    .then((campaign) => isFreeTrialCampaignOpen(campaign))
    .catch(() => false);
  return <RegisterForm trialDays={trialOpen ? FREE_TRIAL_DAYS : null} />;
}
