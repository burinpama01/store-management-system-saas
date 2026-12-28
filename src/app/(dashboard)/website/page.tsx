import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getPublishedFloorPlan } from "@/modules/floor-plan/repository";
import { listStoreTables } from "@/modules/stores/repository";
import { projectPublicFloorPlan } from "@/modules/store-website/public-floor-plan-repository";
import type { PublicFloorPlanSnapshot } from "@/modules/store-website/public-floor-plan-types";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { DEFAULT_BILLING_STATE } from "@/modules/billing/types";
import { canUseMemberPrivileges } from "@/modules/members/access";
import { isOpsManagerRole } from "@/modules/operations/access";
import { getStoreWebsite, listWebsiteVersions, loadVerifiedLunarDates, loadWebsiteRenderData } from "@/modules/store-website/repository";
import { activeFestival, pendingLunarFestivals, toFestivalView, upcomingFestivals } from "@/modules/store-website/festivals";
import { normalizeSlug } from "@/modules/store-website/schema";
import { listAvailableTemplates } from "@/modules/store-website/template-library";
import { WebsiteSetup } from "./WebsiteSetup";
import { WebsiteEditor } from "./WebsiteEditor";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/website");

export const dynamic = "force-dynamic";

function siteBase() {
  return (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "https://www.store-os.online").replace(/\/$/, "");
}

export default async function WebsitePage() {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!isOpsManagerRole(resolved.role)) redirect("/dashboard");
  const billing = (await getOrganizationBillingState(ctx.organizationId)) ?? DEFAULT_BILLING_STATE;

  return (
    <div className="page-shell">
      <div className="page-header">
        <div>
          <h1 className="page-title">เว็บไซต์ร้าน</h1>
          <p className="page-kicker">หน้าเว็บของร้านสำหรับแปะใน Facebook, Instagram, LINE — เมนู โปรโมชัน แพ็ก และสมาชิก</p>
        </div>
      </div>
      {canUseMemberPrivileges(billing) ? <WebsiteBody storeId={ctx.storeId} organizationId={ctx.organizationId} /> : (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">เว็บไซต์ร้านใช้ได้เฉพาะแพ็กเกจ Enterprise</p>
      )}
    </div>
  );
}

async function WebsiteBody({ storeId, organizationId }: { storeId: string; organizationId:string }) {
  const [website, renderData, templates] = await Promise.all([getStoreWebsite(storeId), loadWebsiteRenderData(storeId), listAvailableTemplates()]);
  if (!renderData) return <p className="alert-danger">โหลดข้อมูลร้านไม่สำเร็จ</p>;
  if (!website) {
    return <WebsiteSetup templates={templates} defaultSlug={normalizeSlug(renderData.store.slug).slice(0, 40)} siteBase={siteBase()} />;
  }
  const [versions, lunar, floorPlan] = await Promise.all([listWebsiteVersions(storeId), loadVerifiedLunarDates(), getPublishedFloorPlan(storeId).catch(()=>null)]);
  let floorPlanPreview: PublicFloorPlanSnapshot|null=null;
  if(floorPlan?.plan.zones.some(zone=>zone.objects.some(object=>object.kind==="table"))) {
    try {
      const tableRows=await listStoreTables(storeId);
      if(!tableRows.error)floorPlanPreview=projectPublicFloorPlan(floorPlan.plan,(tableRows.data??[]).map(t=>({id:t.id,store_id:t.storeId,organization_id:t.organizationId,is_active:t.isActive,number:t.number,seats:t.seats??null,status:t.status,session_started_at:t.sessionStartedAt??null,session_expires_at:t.sessionExpiresAt??null})),storeId,organizationId);
    } catch { /* ผังอ่านไม่สำเร็จ ไม่ส่งข้อมูลดิบหรือสถานะคาดเดาไปพรีวิว */ }
  }
  const floorPlanAvailable=!!floorPlanPreview;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const settings = website.festivalSettings;
  const currentFestival = toFestivalView(activeFestival(today, settings, lunar), settings);
  const upcoming = upcomingFestivals(today, settings, lunar).map((w) => ({
    key: w.festival.key,
    name: w.festival.name,
    startsOn: w.startsOn,
    endsOn: w.endsOn,
  }));
  return (
    <>
    <div className="page-shell pb-0">
      <a href="/website/orders" className="panel flex items-center justify-between p-3 text-sm hover:bg-[var(--surface-muted,#f5f5f4)]">
        <span>
          <b>สั่งออนไลน์</b> — รับที่ร้าน / ร้านส่งเอง จ่ายด้วย Beam (ตั้งค่าและดูคิวออเดอร์)
        </span>
        <span aria-hidden="true">→</span>
      </a>
    </div>
    <WebsiteEditor
      key={website.updatedAt}
      website={website}
      renderData={renderData}
      templates={templates}
      versions={versions}
      siteBase={siteBase()}
      today={today}
      currentFestival={currentFestival}
      upcomingFestivals={upcoming}
      pendingLunarKeys={pendingLunarFestivals(today, lunar)}
      floorPlanAvailable={floorPlanAvailable}
      floorPlanPreview={floorPlanPreview}
    />
    </>
  );
}
