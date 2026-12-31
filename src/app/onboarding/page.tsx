import Link from "next/link";
import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getReadinessSnapshot, getStaffSetupSnapshot } from "@/modules/onboarding/repository";
import { getStoreReadiness } from "@/modules/onboarding/readiness";
import { getStaffSetup } from "@/modules/onboarding/staff-setup";
import { getStepCopy } from "@/modules/onboarding/step-copy";
import { getStore } from "@/modules/stores/repository";
import { LineAddDialog } from "./LineAddDialog";
import { MenuTemplatePicker } from "./MenuTemplatePicker";
import { SetupProfileForm } from "./SetupProfileForm";
import { StaffSetupSection } from "./StaffSetupSection";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/onboarding");

export const dynamic = "force-dynamic";

function resolveLineAddFriendUrl() {
  if (process.env.LINE_ADD_FRIEND_URL) return process.env.LINE_ADD_FRIEND_URL;
  if (process.env.LINE_OFFICIAL_ACCOUNT_ID) {
    return `https://line.me/R/ti/p/${process.env.LINE_OFFICIAL_ACCOUNT_ID}`;
  }
  return null;
}

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!ctx) redirect("/login");
  const params = await searchParams;
  const addFriendUrl = resolveLineAddFriendUrl();
  const providerReady = Boolean(
    process.env.LINE_CHANNEL_ACCESS_TOKEN &&
      process.env.LINE_CHANNEL_SECRET &&
      process.env.LINE_ACCOUNT_LINK_BASE_URL &&
      addFriendUrl,
  );
  const canManage = resolved.can("settings.manage_store");

  // Legacy-safe: no saved profile yet ({} or missing) → show all steps and keep
  // the legacy navigation; never interpret the empty profile as "all false".
  const storeRes = await getStore(ctx.storeId);
  const profile = storeRes.data?.setupProfile ?? null;
  const readinessProfile = profile ?? { usesTables: true, needsPrinting: true };

  const snapshotRes = await getReadinessSnapshot(ctx.storeId, ctx.organizationId);
  const readiness = snapshotRes.data ? getStoreReadiness(snapshotRes.data, readinessProfile) : null;
  // ร้านที่ตอบว่ามีพนักงาน: ขั้นของพนักงานแยกส่วน ไม่ขวางการขายบิลแรก — เฉพาะคนที่เพิ่มพนักงานได้
  const canAddStaff = resolved.can("users.manage") && resolved.can("attendance.manage");
  const staffRes =
    profile?.hasStaff && canAddStaff ? await getStaffSetupSnapshot(ctx.storeId, ctx.organizationId) : null;
  const membersCount = snapshotRes.data?.members ?? null;
  const setupForm = (
    <SetupProfileForm
      canManage={canManage}
      initial={{
        businessMode: profile?.businessMode ?? "",
        usesTables: profile?.usesTables ?? true,
        needsPrinting: profile?.needsPrinting ?? true,
        takesPromptPay: profile?.takesPromptPay ?? true,
        hasStaff: profile?.hasStaff ?? false,
        hasProfile: profile !== null,
      }}
    />
  );

  return (
    <main className="min-h-screen bg-[var(--canvas)]">
      <LineAddDialog
        open={params.linePrompt === "1"}
        userId={user.id}
        addFriendUrl={addFriendUrl}
        providerReady={providerReady}
      />
      <div className="mx-auto max-w-3xl px-6 py-10">
        <span className="badge badge-brand mb-3">ยินดีต้อนรับ</span>
        <h1 className="text-3xl font-extrabold text-[var(--ink)]">เริ่มต้นใช้งาน {ctx.orgName}</h1>
        <p className="mt-2 text-[var(--ink-2)]">
          ร้าน <strong>{ctx.storeName}</strong> — ระบบดูสถานะจริงของร้านแล้วช่วยนำทางทีละขั้น
        </p>

        {/* ยังไม่เคยตอบ: ถามก่อน เพราะคำตอบกำหนดว่าต้องทำขั้นไหนบ้าง */}
        {profile === null ? <div className="mt-6">{setupForm}</div> : null}
        {profile && canManage && resolved.can("catalog.manage") ? (
          <MenuTemplatePicker key={ctx.storeId + profile.businessMode} storeId={ctx.storeId} mode={profile.businessMode} />
        ) : null}
        {snapshotRes.data && snapshotRes.data.products > 0 && resolved.can("pos.use") ? (
          <div className="mt-5 rounded-[var(--radius-lg)] border border-green-200 bg-green-50 p-4 text-green-900">
            <p className="font-bold">มีเมนูในระบบแล้ว</p>
            <p className="mt-1 text-sm">เปิด POS เพื่อตรวจเมนูและเริ่มขายหน้าร้าน ตั้งโต๊ะ เครื่องพิมพ์และทีมงานภายหลังได้ตามความเหมาะสม</p>
            <Link href="/pos" className="btn-primary mt-3 inline-block min-h-11">เปิด POS</Link>
          </div>
        ) : null}

        {snapshotRes.error && !readiness ? (
          <div className="mt-6 rounded-[var(--radius-lg)] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            โหลดสถานะร้านไม่สำเร็จ ({snapshotRes.error}) — ลองรีเฟรช หรือไปที่หน้า{" "}
            <Link href="/settings/store" className="font-bold underline">
              ตั้งค่าร้าน
            </Link>{" "}
            และ{" "}
            <Link href="/catalog" className="font-bold underline">
              เมนูสินค้า
            </Link>{" "}
            ก่อนก็ได้
          </div>
        ) : null}

        {readiness ? (
          <div className="mt-6 space-y-3">
            <div className="flex items-center justify-between text-sm text-[var(--muted)]">
              <span>
                ความพร้อมเปิดขาย {readiness.completed}/{readiness.steps.length} ขั้น
              </span>
              {membersCount !== null ? (
                <span>สมาชิก {membersCount} คน (ข้อมูลประกอบ — ไม่บังคับ)</span>
              ) : null}
            </div>
            {readiness.steps.map((step, i) => {
              const link = getStepCopy(step.id, profile?.businessMode ?? null);
              return (
                <Link
                  key={step.id}
                  href={link.href}
                  className={`flex items-start gap-4 rounded-[var(--radius-lg)] border p-4 transition-colors hover:border-[var(--tenant-primary)] ${
                    step.status === "complete"
                      ? "border-green-200 bg-green-50/60"
                      : "border-[var(--border)] bg-[var(--surface)]"
                  }`}
                >
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-extrabold ${
                      step.status === "complete"
                        ? "bg-green-700 text-white"
                        : "bg-[var(--tenant-primary-soft)] text-[var(--tenant-primary-strong)]"
                    }`}
                    aria-label={step.status === "complete" ? "เสร็จแล้ว" : `ขั้นที่ ${i + 1} ยังไม่เสร็จ`}
                  >
                    {step.status === "complete" ? "✓" : i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="font-bold text-[var(--ink)]">
                      {link.title}
                      {step.status === "pending" && readiness.nextStep === step.id ? (
                        <span className="badge badge-brand ml-2 align-middle">ทำต่อที่นี่</span>
                      ) : null}
                    </p>
                    <p className="text-sm text-[var(--muted)]">{link.desc}</p>
                  </div>
                </Link>
              );
            })}
            <p className="text-xs text-[var(--muted)]">
              เพิ่มพนักงานและเลือกแพ็กเกจทำภายหลังได้ — ทำเองคนเดียวก็เริ่มขายได้:{" "}
              {canAddStaff ? (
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
          </div>
        ) : null}

        {staffRes ? <StaffSetupSection setup={staffRes.data ? getStaffSetup(staffRes.data) : null} /> : null}

        {profile !== null ? (
          <details className="mt-8">
            <summary className="flex min-h-11 cursor-pointer items-center font-bold text-[var(--ink-2)]">เปลี่ยนคำตอบ 5 ข้อของร้าน</summary>
            <div className="mt-2">{setupForm}</div>
          </details>
        ) : null}

        <p className="mt-6 text-sm text-[var(--ink-2)]">
          อยากรับแจ้งเตือนทาง LINE?{" "}
          <Link href="/settings/notifications?lineLink=1" className="inline-flex min-h-11 items-center font-bold underline">
            ผูก LINE กับร้านนี้
          </Link>
        </p>

        <Link href="/dashboard" className="btn-primary mt-8 inline-block">
          ไปที่แดชบอร์ด
        </Link>
      </div>
    </main>
  );
}