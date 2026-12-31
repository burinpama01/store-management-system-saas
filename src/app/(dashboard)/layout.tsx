import Link from "next/link";
import { Suspense, type CSSProperties, type ReactNode } from "react";
import { canUseMemberPrivileges } from "@/modules/members/access";
import { isOpsManagerRole } from "@/modules/operations/access";
import { ConnectionBadge } from "@/shared/components/ConnectionBadge";
import { TopbarGuideLink } from "@/shared/components/TopbarGuideLink";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import type { PermissionKey } from "@/modules/tenants/types";
import { getResolvedCurrentPermissions, shouldStartAtAttendance } from "@/modules/auth/guards";
import { ATTENDANCE_REQUIRED_HREF, isDocumentRequest, isOpenBeforeClockIn } from "@/modules/attendance/clock-in-gate";
import { ClockInGate } from "./ClockInGate";
import { getUserStores } from "@/modules/auth/session";
import { buildThemeStyle } from "@/modules/theme/presets";
import { parseSetupProfileOrNull } from "@/modules/onboarding/setup-profile";
import { StoreSwitcher } from "@/shared/components/store-switcher";
import { SideNav } from "@/shared/components/SideNav";
import { StoreAlertNotifiers } from "@/shared/notifications/StoreAlertNotifiers";
import { AppUpdateNotice } from "./AppUpdateNotice";
import { BackOfficeAssistant } from "./BackOfficeAssistant";
import {
  ACCOUNTING_ASSISTANT_ROLES,
  BACK_OFFICE_ASSISTANT_PERMISSION,
  CASHIER_ASSISTANT_PATH_PREFIX,
} from "@/modules/ai-assistant/tools/back-office-access";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { canUseFeature, getPlanFeatures } from "@/modules/billing/types";
import { getAdvancedPayrollSettings } from "@/modules/hr/advanced/repository";
import {
  ANDROID_VERSION_NAME,
  isAndroidApp,
  isOutdated,
  parseAppVersionName,
} from "@/modules/mobile/android-version";
import { PushTokenRegistrar } from "./PushTokenRegistrar";
import { signOut } from "./actions";
import { SubmitButton } from "@/shared/components/ui";
import { CommandPalette } from "@/shared/components/CommandPalette";
import type { CommandItem } from "@/modules/assistant/command-index";
import { decideCostingAccess } from "@/modules/costing/access-policy";
import { hasPartnerBook } from "@/modules/partners/repository";
import { isConsignmentNavVisible } from "@/modules/consignment/access-policy";
import { isOnlineOrderingEnabled } from "@/modules/online-orders/repository";
import { countPendingApprovals } from "@/modules/approvals/load";
import { loadSetupNextStep } from "@/modules/onboarding/next-step";
import { SetupNextStepBar } from "./SetupNextStepBar";
import { TopbarTitle } from "./TopbarTitle";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { user, ctx: storeContext, resolved } = await getResolvedCurrentPermissions();
  if (!storeContext) redirect("/login");
  // super_admin is a platform operator with no store dashboard.
  if (storeContext.role === "super_admin") redirect("/system");
  const requestHeaders = await headers();
  const path = requestHeaders.get("x-pathname") ?? "";
  // รุ่นแอปที่ติดตั้งอยู่ อ่านจาก User-Agent ที่ Capacitor พ่วงมา — คำนวณฝั่ง server
  // เพื่อไม่ให้ markup ต่างกันตอน hydrate และให้เบราว์เซอร์ปกติ/iOS ไม่โหลดแบนเนอร์เลย
  const userAgent = requestHeaders.get("user-agent") ?? "";
  const installedAppVersion = isAndroidApp(userAgent) ? parseAppVersionName(userAgent) : null;
  const outdatedAppVersion =
    installedAppVersion && isOutdated(installedAppVersion, ANDROID_VERSION_NAME)
      ? installedAppVersion
      : null;
  // ค่าที่ส่งให้ ClockInGate ต้องไม่ขึ้นกับหน้าที่เปิดอยู่: layout ไม่ render ใหม่ตอนเปลี่ยนหน้า
  // ถ้าคำนวณจาก path เปิด /attendance ก่อนแล้วกดไปหน้าอื่นจะหลุดการตรวจ
  const clockInRequired = await shouldStartAtAttendance({ user, ctx: storeContext, resolved });
  const mustClockIn = clockInRequired && !isOpenBeforeClockIn(path);
  // redirect() ใน layout ได้เฉพาะตอนเปิดหน้าเต็ม: ระหว่าง server action หรือ router.refresh() (กดรับออเดอร์ /
  // บอร์ดรีเฟรชเอง) เบราว์เซอร์จะวน redirect ไม่จบ จอว่าง — เข้าแบบไม่โหลดหน้าเต็มให้ ClockInGate พาไปแทน
  if (mustClockIn && isDocumentRequest(requestHeaders.get("accept"))) redirect(ATTENDANCE_REQUIRED_HREF);
  const { stores } = await getUserStores();
  const switcherStores = stores.map(({ id, name, logo_url }) => ({ id, name, logo_url }));
  const can = (permission: PermissionKey) => resolved.can(permission);
  const canManageQr = can("orders.manage_qr");
  const currentStoreRow = stores.find((s) => s.id === storeContext.storeId) as
    | {
        buffet_enabled?: boolean;
        qr_ordering_enabled?: boolean;
        music_request_enabled?: boolean;
        music_license_status?: string;
        setup_profile?: unknown;
        notification_voice_enabled?: boolean;
        operations_enabled?: boolean;
        inventory_enabled?: boolean;
        expense_bills_enabled?: boolean;
      }
    | undefined;
  const qrOrderingEnabled = Boolean(currentStoreRow?.qr_ordering_enabled);
  // ผู้ช่วยหลังร้านอยู่หลัง entitlement เดียวกับผู้ช่วย AI ตัวอื่น — แพ็กเกจที่ไม่มีต้องไม่เห็นปุ่ม
  const assistantBilling = await getOrganizationBillingState(storeContext.organizationId);
  const assistantEnabled = assistantBilling ? canUseFeature(assistantBilling, "aiAssistant") : false;
  const cashierAssistantAllowed = ACCOUNTING_ASSISTANT_ROLES.includes(
    storeContext.role as (typeof ACCOUNTING_ASSISTANT_ROLES)[number],
  );
  // ขอบเขตของปุ่ม: full = ทุกเรื่อง, accounting = เฉพาะลงรายรับ-รายจ่าย, null = ไม่มีปุ่ม
  const assistantScope = !assistantEnabled
    ? null
    : can(BACK_OFFICE_ASSISTANT_PERMISSION)
      ? ("full" as const)
      : cashierAssistantAllowed && path.startsWith(CASHIER_ASSISTANT_PATH_PREFIX)
        ? ("accounting" as const)
        : null;
  // สลิปของฉัน (R17, R32, R33): แสดงเมนูเฉพาะร้านที่มีแพ็ก "เงินเดือนขั้นสูง" และเปิดสวิตช์
  const payrollSwitches =
    (can("attendance.clock") || can("attendance.manage")) && !!assistantBilling && getPlanFeatures(assistantBilling).advancedPayroll
      ? (await getAdvancedPayrollSettings(storeContext.storeId)).switches
      : null;
  const myPayslipVisible = can("attendance.clock") && !!payrollSwitches?.myPayslip;
  // เบิกเงิน (B2): แพ็กเงินเดือนขั้นสูง + เปิดสวิตช์
  const myAdvanceVisible = can("attendance.clock") && !!payrollSwitches?.salaryAdvance;
  // ค่าเริ่มต้นเสียงพูดของร้าน — แต่ละเครื่องปรับทับได้เองที่หน้าตั้งค่าแจ้งเตือน
  const notificationVoiceEnabled = Boolean(currentStoreRow?.notification_voice_enabled);
  // F1: profile-driven nav hiding — legacy stores (no profile) keep the legacy nav;
  // permission checks still gate every route, hiding is presentation only.
  const setupProfile = parseSetupProfileOrNull(currentStoreRow?.setup_profile);
  // ร้านใหม่: แถบ "ขั้นต่อไป" จนขายบิลแรก — เฉพาะคนที่ตั้งค่าร้านได้
  const setupNextStep = can("settings.manage_store")
    ? await loadSetupNextStep(storeContext.storeId, storeContext.organizationId, setupProfile)
    : null;
  const qrOrdersVisible = canManageQr && setupProfile?.usesTables !== false;
  const musicRequestsVisible =
    canManageQr &&
    Boolean(currentStoreRow?.music_request_enabled) &&
    currentStoreRow?.music_license_status === "approved";
  // ระบบต้นทุน: แพ็กเกจรายงานขั้นสูง + manager ขึ้นไป + ร้านอาหาร (หรือร้านเก่าที่ยังไม่มีโปรไฟล์)
  const costingVisible = decideCostingAccess({
    canViewReports: can("reports.view"),
    canManageCatalog: can("catalog.manage"),
    role: storeContext.role,
    hasAdvancedReports: assistantBilling ? canUseFeature(assistantBilling, "advancedReports") : false,
    businessMode: setupProfile?.businessMode ?? null,
  }).allowed;
  // สมุดหุ้นส่วน: โชว์เมื่อร้านเพิ่มหุ้นส่วนแล้ว และคนนี้ดูได้ (RLS) — ร้านที่ไม่มีหุ้นส่วนเมนูไม่รก เจ้าของเข้าได้จากหน้าบัญชี
  const partnersVisible =
    !!assistantBilling && canUseFeature(assistantBilling, "partnerLedger") && (await hasPartnerBook(storeContext.storeId));
  // สินค้าซื้อขาด/ฝากขาย (C0): Enterprise + manager ขึ้นไป — เห็นแม้ยังไม่เปิดสวิตช์ เพื่อเข้าไปเปิด
  const consignmentVisible = isConsignmentNavVisible({
    hasConsignment: assistantBilling ? canUseFeature(assistantBilling, "consignment") : false,
    role: storeContext.role,
  });
  const websiteVisible =
    isOpsManagerRole(storeContext.role) && !!assistantBilling && canUseMemberPrivileges(assistantBilling);
  // สั่งออนไลน์ (เว็บร้าน S2) — แสดงในเมนูเมื่อร้าน Enterprise เปิดสวิตช์แล้ว (เจ้าของเข้าตั้งค่าได้จากหน้าเว็บไซต์ร้าน)
  const onlineOrdersVisible =
    canManageQr &&
    !!assistantBilling &&
    canUseMemberPrivileges(assistantBilling) &&
    (await isOnlineOrderingEnabled(storeContext.storeId));
  // หน้ารออนุมัติ (A1): เจ้าของ/ผู้จัดการ — ตัวเลขค้างบนเมนู
  const pendingApprovals = can("attendance.manage")
    ? await countPendingApprovals(storeContext.storeId, !!payrollSwitches?.salaryAdvance)
    : 0;
  const navItems = [
    ...(can("dashboard.view") ? [{ href: "/dashboard", label: "ภาพรวม" }] : []),
    ...(can("catalog.manage") ? [{ href: "/catalog", label: "เมนูสินค้า" }] : []),
    ...(can("stock.manage") ? [{ href: "/stock", label: "สต็อก" }] : []),
    ...(can("pos.use") ? [{ href: "/pos", label: "POS" }] : []),
    ...(can("catalog.manage") ? [{ href: "/customers", label: "ลูกค้า" }] : []),
    // เว็บไซต์ร้าน — owner/admin ของร้าน Enterprise
    ...(websiteVisible ? [{ href: "/website", label: "เว็บไซต์ร้าน" }] : []),
    ...(qrOrdersVisible ? [{ href: "/qr-orders", label: "QR Order" }] : []),
    ...(canManageQr ? [{ href: "/delivery", label: "เดลิเวอรี" }] : []),
    ...(onlineOrdersVisible ? [{ href: "/website/orders", label: "สั่งออนไลน์" }] : []),
    ...(musicRequestsVisible ? [{ href: "/music-requests", label: "ขอเพลง" }] : []),
    ...(can("cashflow.view") ? [{ href: "/accounting", label: "บัญชี" }] : []),
    ...(partnersVisible ? [{ href: "/partners", label: "หุ้นส่วน" }] : []),
    ...(can("reports.view") ? [{ href: "/reports", label: "รายงาน" }] : []),
    ...(costingVisible ? [{ href: "/costing", label: "ต้นทุน" }] : []),
    ...(consignmentVisible ? [{ href: "/consignment", label: "ฝากขาย" }] : []),
    // ส่งบิลซื้อ (บิลตลาด/เขียนมือ รออนุมัติ) — พนักงานที่ไม่เห็นเมนูต้นทุน เมื่อสาขาเปิดคลังวัตถุดิบหรือแนบบิลในรายจ่าย (Plan v5/v6)
    ...(!costingVisible && (currentStoreRow?.inventory_enabled || currentStoreRow?.expense_bills_enabled) ? [{ href: "/purchase-bills", label: "ส่งบิลซื้อ" }] : []),
    ...(can("reports.view") ? [{ href: "/notifications", label: "แจ้งเตือน" }] : []),
    ...(can("attendance.clock") ? [{ href: "/attendance", label: "การเข้างาน" }] : []),
    ...(can("attendance.clock") ? [{ href: "/my-leave", label: "ขอลา" }] : []),
    // งานหน้าร้าน (เช็กลิสต์) — เห็นเมื่อสาขาเปิดระบบแล้วเท่านั้น; เจ้าของตั้งค่าได้ที่ /ops/templates
    ...(currentStoreRow?.operations_enabled ? [{ href: "/ops", label: "งานหน้าร้าน" }] : []),
    ...(myPayslipVisible ? [{ href: "/my-payslips", label: "สลิปของฉัน" }] : []),
    ...(myAdvanceVisible ? [{ href: "/my-advance", label: "เบิกเงิน" }] : []),
    ...(can("attendance.clock") ? [{ href: "/my-profile", label: "ข้อมูลของฉัน" }] : []),
    ...(can("attendance.manage")
      ? [{ href: "/approvals", label: "รออนุมัติ", badge: pendingApprovals }]
      : []),
    ...(can("attendance.manage") ? [{ href: "/staff", label: "พนักงาน" }] : []),
    ...(
      storeContext && canManageQr && currentStoreRow?.buffet_enabled
        ? [{ href: "/buffet", label: "บุฟเฟต์" }]
        : []
    ),
    ...(can("settings.view") ? [{ href: "/settings", label: "ตั้งค่า" }] : []),
    ...(can("system.manage") ? [{ href: "/system", label: "ระบบ (Platform)" }] : []),
  ];
  // Task 12/E: Ctrl+K palette — ชั้น 1 deterministic fuzzy search (no AI).
  const commandItems: CommandItem[] = [
    ...navItems.map((item) => ({ id: item.href, label: item.label, href: item.href, permission: "nav", formFactors: ["mobile", "tablet", "desktop"] as const })),
    ...(can("settings.manage_printer") ? ([{ id: "/settings/receipt", label: "เครื่องพิมพ์", href: "/settings/receipt", permission: "settings.manage_printer", formFactors: ["desktop"] as const }, { id: "/settings/print-hub", label: "Print Hub", href: "/settings/print-hub", permission: "settings.manage_printer", formFactors: ["desktop"] as const }, { id: "/settings/devices", label: "อุปกรณ์นี้", href: "/settings/devices", permission: "settings.manage_printer", formFactors: ["desktop"] as const }]) : []),
    ...(can("settings.manage_store") ? [{ id: "/onboarding", label: "ตั้งค่าเริ่มต้น", href: "/onboarding", permission: "settings.manage_store", formFactors: ["mobile", "tablet", "desktop"] as const }] : []),
  ];
  const themeStyle = buildThemeStyle({
    presetId: storeContext.themePresetId,
    primaryColor: storeContext.themePrimaryColor,
    primaryStrongColor: storeContext.themePrimaryStrongColor,
    primarySoftColor: storeContext.themePrimarySoftColor,
    accentColor: storeContext.themeAccentColor,
  }) as CSSProperties;

  return (
    <div className="storeos-app" style={themeStyle}>
      <ClockInGate required={clockInRequired} />
      <aside className="storeos-sidebar hidden md:flex">
        <div className="brand">
          <div className="brand-mark brand-mark--logo" aria-hidden="true" />
          <div className="min-w-0">
            <div className="brand-name">StoreOS</div>
            <div className="brand-sub truncate">{storeContext?.orgName ?? "ระบบจัดการร้าน"}</div>
          </div>
        </div>
        <div className="store-switch-shell">
          {storeContext ? (
            <StoreSwitcher stores={switcherStores} currentStoreId={storeContext.storeId} />
          ) : (
            <span className="store-switch text-sm text-[var(--muted)]">ไม่มีร้านค้า</span>
          )}
        </div>
        <SideNav items={navItems} />
        <div className="border-t border-[var(--border)] p-3">
          <div className="mb-3 flex min-w-0 items-center gap-2 rounded-[var(--radius-md)] p-2 hover:bg-[var(--surface-muted)]">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--tenant-primary-soft)] text-sm font-extrabold text-[var(--tenant-primary-strong)]">
              {user.email?.slice(0, 1).toUpperCase() ?? "U"}
            </span>
            {/* tablet rail ซ่อนข้อความนี้ด้วย CSS (sr-only) — อีเมล/role ยังอ่านได้โดย screen reader */}
            <div className="storeos-sidebar-label min-w-0">
              <p className="truncate text-sm font-bold text-[var(--ink)]">{user.email}</p>
              <p className="text-xs capitalize text-[var(--muted)]">{storeContext?.role ?? "user"}</p>
            </div>
          </div>
          <form action={signOut}>
            {/* tablet rail: ปุ่ม icon-only ต้องมี aria-label + tooltip (Design System v1 §5) */}
            <SubmitButton
              variant="secondary"
              className="w-full text-xs"
              aria-label="ออกจากระบบ"
              title="ออกจากระบบ"
            >
              <span aria-hidden="true" className="storeos-sidebar-signout-icon">
                ⏻
              </span>
              <span className="storeos-sidebar-label">ออกจากระบบ</span>
            </SubmitButton>
          </form>
        </div>
      </aside>

      <div className="storeos-main">
        <header className="topbar gap-3">
          <div className="min-w-0 flex-1">
            <TopbarTitle />
            <div className="page-kicker truncate">
              {storeContext
                ? `${storeContext.storeName} · ${storeContext.role}`
                : "ไม่มีร้านค้า — โปรดติดต่อผู้ดูแลระบบ"}
            </div>
          </div>
          {storeContext && (
            <span className="badge badge-brand hidden sm:inline-flex">
              {storeContext.orgName}
            </span>
          )}
          <ConnectionBadge className="hidden sm:inline-flex" />
          <TopbarGuideLink />
          {/* มือถือ: เมนูล่างยาวต้องเลื่อนหา — มีคำขอค้างจึงบอกไว้บนหัว */}
          {pendingApprovals > 0 && (
            <Link href="/approvals" className="flex min-h-11 items-center gap-1.5 whitespace-nowrap text-xs font-bold text-[var(--ink)] md:hidden">
              รออนุมัติ
              <span className="rounded-full bg-red-600 px-1.5 leading-5 text-white">{pendingApprovals > 99 ? "99+" : pendingApprovals}</span>
            </Link>
          )}
          {/* บนมือถือแถบข้างถูกซ่อน (hidden md:flex) ปุ่มออกจากระบบที่อยู่ในนั้นจึง
              เข้าไม่ถึงเลย — แถบล่างมีแต่รายการเมนู จึงต้องมีทางออกตรงนี้ */}
          <form action={signOut} className="md:hidden">
            <SubmitButton variant="secondary" className="whitespace-nowrap text-xs">
              ออกจากระบบ
            </SubmitButton>
          </form>
        </header>
        {stores.length > 1 && (
          <div className="shrink-0 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2 md:hidden">
            <StoreSwitcher stores={switcherStores} currentStoreId={storeContext.storeId} />
          </div>
        )}
        {setupNextStep && <SetupNextStepBar step={setupNextStep} />}
        {/* หน้าที่ไม่มีปุ่มข้างใน (เช่น ภาพรวม) ต้องเลื่อนด้วยคีย์บอร์ดได้ */}
        <main className="scroll-area" tabIndex={0}>{children}</main>
        <nav className="shrink-0 overflow-x-auto border-t border-[var(--border)] bg-[var(--surface)] md:hidden">
          <SideNav items={navItems} orientation="horizontal" />
        </nav>
      </div>
      <CommandPalette commands={commandItems} />
      <PushTokenRegistrar />
      {/* ผู้ช่วย — เจ้าของ/ผู้จัดการได้ทุกหน้าและทุกเรื่อง, แคชเชียร์ได้เฉพาะหน้าบัญชี
          และเฉพาะเรื่องลงรายรับ-รายจ่าย (ฝั่ง server กั้นซ้ำที่ tool ทุกตัวด้วย
          permission + บทบาท ปุ่มที่หลุดมาก็สั่งนอกขอบเขตไม่ได้) */}
      {assistantScope ? <BackOfficeAssistant scope={assistantScope} /> : null}

      {/* แอปมือถือไม่ได้อยู่บน Store จึงไม่มี auto-update — เว็บเป็นคนบอกว่ามีรุ่นใหม่ */}
      {outdatedAppVersion && <AppUpdateNotice installedVersion={outdatedAppVersion} />}
      {/* ตัวเด้งชุดเดียวกับหน้า POS — โหลดสถานีครัว/เครื่องพิมพ์ข้างในตัวเอง */}
      <Suspense fallback={null}>
        <StoreAlertNotifiers
          storeId={storeContext.storeId}
          organizationId={storeContext.organizationId}
          storeName={storeContext.storeName}
          userId={user.id}
          role={storeContext.role}
          qrOrderingEnabled={qrOrderingEnabled}
          canManageQr={canManageQr}
          canViewNotifications={can("reports.view")}
          voiceEnabled={notificationVoiceEnabled}
        />
      </Suspense>
    </div>
  );
}
