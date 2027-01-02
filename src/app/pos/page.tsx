import { Suspense } from "react";
import { canUseMemberPrivileges } from "@/modules/members/access";
import { resolveMemberPassAccess } from "@/modules/prepaid-passes/grace";
import { isMemberCodeEnabled } from "@/modules/members/repository";
import { listPassSaleProducts } from "@/modules/prepaid-passes/repository";
import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions, requireClockInForSales } from "@/modules/auth/guards";
import type { PermissionKey } from "@/modules/tenants/types";
import { listCategories, listProducts } from "@/modules/catalog/repository";
import { getReceiptSettings, getStore, listPrinters, listStoreTables } from "@/modules/stores/repository";
import { listKitchenStations } from "@/modules/qr-ordering/kitchen-stations";
import { getOpenCashSession, getCashSalesSince, getCashMovementSince } from "@/modules/cashflow/repository";
import { buildThemeStyle } from "@/modules/theme/presets";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { canUseFeature, DEFAULT_BILLING_STATE, explainFeatureLock } from "@/modules/billing/types";
import { getEnabledTrueMoneyManualConfig } from "@/modules/payments/repository";
import { getBeamPosOptions } from "@/modules/payments/beam-service";
import { PosTerminal } from "./PosTerminal";
import { resolveUnifiedPosSurface, toUnifiedTableSummaries } from "./unified/types";
import { UnifiedPosWorkspace } from "./unified/UnifiedPosWorkspace";
import { listUnifiedPosKitchenQueue } from "@/modules/unified-pos/kitchen-repository";
import { DASHBOARD_COMMANDS } from "@/modules/assistant/command-index";
import { listVoiceAliases } from "@/modules/voice-pos/alias-repository";
import { readAssistantConfig } from "@/modules/ai-assistant/config";
import { StoreAlertNotifiers } from "@/shared/notifications/StoreAlertNotifiers";
import { isOnlineOrderingEnabled } from "@/modules/online-orders/repository";
import { ClockInGate } from "@/app/(dashboard)/ClockInGate";
import { PushTokenRegistrar } from "@/app/(dashboard)/PushTokenRegistrar";
import { pageMetadata } from "@/shared/navigation/page-titles";
import { listDeliveryAppsForSale } from "@/modules/delivery-apps/repository";

export const metadata = pageMetadata("/pos");

export const dynamic = "force-dynamic";

/** First non-POS route the user can reach, used as the POS "exit" target. */
function firstHomeRoute(can: (p: PermissionKey) => boolean): string | null {
  const routes: Array<[PermissionKey, string]> = [
    ["dashboard.view", "/dashboard"],
    ["catalog.manage", "/catalog"],
    ["cashflow.view", "/accounting"],
    ["reports.view", "/reports"],
    ["attendance.clock", "/attendance"],
    ["settings.view", "/settings"],
  ];
  return routes.find(([p]) => can(p))?.[1] ?? null;
}

export default async function PosPage() {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("pos.use")) {
    redirect(firstHomeRoute(resolved.can) ?? "/dashboard");
  }
  const clockInRequired = await requireClockInForSales({ user, ctx, resolved });

  const [categoriesResult, productsResult, receiptSettingsResult, storeResult, cashSessionResult, printersResult, billingState, stationsResult] =
    await Promise.all([
      listCategories(ctx.storeId),
      listProducts(ctx.storeId, { includeInactive: false }),
      getReceiptSettings(ctx.storeId),
      getStore(ctx.storeId),
      getOpenCashSession(ctx.storeId),
      listPrinters(ctx.storeId, ctx.organizationId),
      getOrganizationBillingState(ctx.organizationId),
      listKitchenStations(ctx.storeId),
    ]);

  const cashSession = cashSessionResult.data ?? null;
  const [cashSalesPreview, cashMovementPreview] = cashSession
    ? await Promise.all([
        getCashSalesSince(ctx.storeId, cashSession.openedAt),
        getCashMovementSince(ctx.storeId, cashSession.openedAt),
      ])
    : [0, 0];
  const themeStyle = buildThemeStyle({
    presetId: ctx.themePresetId,
    primaryColor: ctx.themePrimaryColor,
    primaryStrongColor: ctx.themePrimaryStrongColor,
    primarySoftColor: ctx.themePrimarySoftColor,
    accentColor: ctx.themeAccentColor,
  });
  const resolvedBillingState = billingState ?? DEFAULT_BILLING_STATE;
  const couponEnabled = canUseFeature(resolvedBillingState, "couponManagement");
  const loyaltyEnabled = canUseFeature(resolvedBillingState, "loyaltyPoints");
  const customerDisplayEnabled = canUseFeature(resolvedBillingState, "customerDisplay");
  // รหัสยืนยันสมาชิก 5 นาที: Enterprise + สวิตช์ของสาขา (ตั้งค่า › สิทธิ์สมาชิก)
  const memberCodeSwitch = await isMemberCodeEnabled(ctx.storeId);
  // O1: หมด Enterprise แต่มีแพ็กค้าง → POS เปิดแผงสมาชิกแบบ "ยืนยันรหัส + ใช้แพ็ก" อย่างเดียว
  const passAccess = memberCodeSwitch
    ? await resolveMemberPassAccess(ctx.organizationId, resolvedBillingState)
    : { privileges: false, grace: false };
  const passGraceMode = passAccess.grace;
  const memberCodeEnabled = memberCodeSwitch && ((loyaltyEnabled && passAccess.privileges) || passGraceMode);
  // แพ็กล่วงหน้า (Enterprise): สินค้าขายแพ็กต้องผูกสมาชิก + แจ้งเงื่อนไขก่อนใส่ตะกร้า
  const passSaleProducts =
    loyaltyEnabled && canUseMemberPrivileges(resolvedBillingState) ? await listPassSaleProducts(ctx.storeId) : [];
  const couponUnavailableMessage = couponEnabled
    ? null
    : explainFeatureLock(resolvedBillingState, "couponManagement") ?? "แพ็กเกจนี้ยังไม่รองรับคูปอง";
  const loyaltyUnavailableMessage = loyaltyEnabled
    ? null
    : explainFeatureLock(resolvedBillingState, "loyaltyPoints") ?? "แพ็กเกจนี้ยังไม่รองรับสะสมแต้ม";
  const customerDisplayUnavailableMessage = customerDisplayEnabled
    ? null
    : explainFeatureLock(resolvedBillingState, "customerDisplay") ?? "แพ็กเกจนี้ยังไม่รองรับจอลูกค้า";
  const byoPaymentGatewayEnabled = canUseFeature(resolvedBillingState, "byoPaymentGateway");
  // ตั๋วออนไลน์ใน POS: เงื่อนไขเดียวกับเมนู "สั่งออนไลน์" (จัดการออเดอร์ได้ + Enterprise + ร้านเปิดสั่งออนไลน์)
  const onlineOrdersEnabled =
    resolved.can("orders.manage_qr") &&
    canUseMemberPrivileges(resolvedBillingState) &&
    byoPaymentGatewayEnabled &&
    (await isOnlineOrderingEnabled(ctx.storeId));
  const trueMoneyConfig = byoPaymentGatewayEnabled
    ? await getEnabledTrueMoneyManualConfig(ctx.storeId)
    : { data: null };
  const trueMoneyEnabled = Boolean(
    byoPaymentGatewayEnabled && trueMoneyConfig.data?.staticEmvPayload,
  );
  const { beamEnabled, hidePromptPayQr } = byoPaymentGatewayEnabled
    ? await getBeamPosOptions(ctx.storeId)
    : { beamEnabled: false, hidePromptPayQr: false };

  // U9 — gate เดียวจาก stores.unified_pos_enabled (default false = พฤติกรรมเดิมทุกอย่าง)
  const surface = resolveUnifiedPosSurface(storeResult.data);
  // ตัวเด้งออเดอร์เดลิเวอรี/QR/แจ้งเตือน — เดิมมีแต่ในแดชบอร์ด ทำให้เครื่องที่เปิดค้างที่ POS
  // (โดยเฉพาะเครื่องที่รัน Launcher ซึ่งเปิด /pos ตายตัว) ไม่รู้เลยว่ามีออเดอร์เข้า
  // Suspense: การโหลดสถานีครัว/เครื่องพิมพ์ของตัวเด้งต้องไม่หน่วงการเปิดหน้าขาย
  // PushTokenRegistrar: มือถือของผู้จัดการ/เจ้าของเปิดเข้า /pos ตรง ๆ (อยู่นอกแดชบอร์ด)
  // เครื่องพวกนี้เลยไม่เคยลงทะเบียน push — ใส่ไว้ที่นี่ด้วย (บนเว็บปกติไม่ทำอะไร)
  const alertNotifiers = (
    <>
      <ClockInGate required={clockInRequired} />
      <Suspense fallback={null}>
        <PushTokenRegistrar />
        <StoreAlertNotifiers
          storeId={ctx.storeId}
          organizationId={ctx.organizationId}
          storeName={ctx.storeName}
          userId={ctx.userId}
          role={ctx.role}
          qrOrderingEnabled={Boolean(storeResult.data?.qrOrderingEnabled)}
          canManageQr={resolved.can("orders.manage_qr")}
          canViewNotifications={resolved.can("reports.view")}
          voiceEnabled={Boolean(storeResult.data?.notificationVoiceEnabled)}
        />
      </Suspense>
    </>
  );
  const deliveryApps = resolved.can("pos.discount") ? await listDeliveryAppsForSale(ctx) : [];
  const terminal = (
    <PosTerminal
      storeId={ctx.storeId}
      deliveryApps={deliveryApps}
      storeName={ctx.storeName}
      categories={categoriesResult.data ?? []}
      products={(productsResult.data ?? []).filter((p) => !p.outOfStock)}
      receiptSettings={receiptSettingsResult.data ?? null}
      exitHref={firstHomeRoute(resolved.can)}
      cashSession={cashSession}
      cashSalesPreview={cashSalesPreview}
      cashMovementPreview={cashMovementPreview}
      currency={storeResult.data?.currencyCode ?? "THB"}
      canDiscount={resolved.can("pos.discount")}
      requireTicketDeleteReason={storeResult.data?.requireTicketDeleteReason ?? false}
      requireDiscountReason={storeResult.data?.requireDiscountReason ?? false}
      canRecordCashflow={resolved.can("cashflow.record")}
      storeTimezone={ctx.storeTimezone}
      printers={printersResult.data ?? []}
      printerLoadError={printersResult.error?.userMessage ?? null}
      stationPrinters={(stationsResult.data ?? [])
        .filter((station) => station.printerId)
        .map((station) => ({ id: station.id, name: station.name, printerId: station.printerId }))}
      couponEnabled={couponEnabled}
      couponUnavailableMessage={couponUnavailableMessage}
      loyaltyEnabled={loyaltyEnabled}
      loyaltyUnavailableMessage={loyaltyUnavailableMessage}
      memberCodeEnabled={memberCodeEnabled}
      passGraceMode={passGraceMode}
      passSaleProducts={passSaleProducts}
      customerDisplayEnabled={customerDisplayEnabled}
      customerDisplayUnavailableMessage={customerDisplayUnavailableMessage}
      trueMoneyEnabled={trueMoneyEnabled}
      beamEnabled={beamEnabled}
      hidePromptPayQr={hidePromptPayQr}
      onlineOrdersEnabled={onlineOrdersEnabled}
    />
  );

  if (surface === "legacy") {
    return (
      // POS กินเต็มจอพอดี — ไม่มีการเลื่อนทั้งหน้า (เลื่อนได้เฉพาะรายการเมนู/ออร์เดอร์ข้างใน)
      <div style={themeStyle} className="h-dvh overflow-hidden">
        {terminal}
        {alertNotifiers}
      </div>
    );
  }

  // โต๊ะ + คิวครัวเป็นข้อมูลเฉพาะของ shell — โหลดเฉพาะเมื่อ flag เปิด (legacy path ไม่เพิ่ม query)
  const tablesResult = await listStoreTables(ctx.storeId);
  // U10 — snapshot คิวครัวตอนโหลดหน้า (หลังจากนี้แท็บครัวอัปเดตเองผ่าน realtime/polling)
  const kitchenQueueResult = await listUnifiedPosKitchenQueue(ctx.storeId);
  // U16 — คำเรียกที่ร้านสร้างเอง โหลดเฉพาะเมื่อเปิดใช้งานเสียง (flag ปิด = ไม่ query เพิ่ม)
  const voiceEnabled = storeResult.data?.voiceCommandEnabled ?? false;
  // ทางสำรอง AI เป็นคันโยกแยก: ต้องเปิดทั้งเสียงและ AI ถึงจะยิงออกไปได้
  const voiceAiFallbackEnabled = voiceEnabled && (storeResult.data?.voiceAiFallbackEnabled ?? false);
  const voiceAliasesResult = voiceEnabled
    ? await listVoiceAliases(ctx.storeId)
    : { data: [], error: null };
  // PR3-Live — ปุ่มเสียงสดโชว์เฉพาะ: kill switch เปิด (AI_ASSISTANT_LIVE_ENABLED) + แพ็กเกจรองรับ
  // + org ใน pilot (เทียบแบบไม่สนตัวพิมพ์เหมือน resolveLiveAccess ที่ route) — รูปแบบเดียวกับ
  // aiAssistantTextEnabled; route ตรวจซ้ำทุก request ปุ่มเป็นแค่ทางเข้า
  const assistantConfig = readAssistantConfig(process.env);
  const aiAssistantLiveEnabled =
    assistantConfig.liveEnabled
    // Live เป็นช่องทางหนึ่งของผู้ช่วย AI — ปิดผู้ช่วยทั้งระบบแล้วต้องไม่มีปุ่ม Live ด้วย
    // (route ก็ตอบ ai_disabled อยู่แล้ว ปุ่มที่กดแล้วไม่ทำงานคือสิ่งที่เราไม่เอา)
    && assistantConfig.enabled
    && canUseFeature(resolvedBillingState, "aiAssistant")
    && assistantConfig.livePilotOrgIds.includes(ctx.organizationId.toLowerCase());
  return (
    <div style={themeStyle} className="h-dvh overflow-hidden">
      <UnifiedPosWorkspace
        storeId={ctx.storeId}
        storeName={ctx.storeName}
        tables={toUnifiedTableSummaries(tablesResult.data ?? [])}
        sell={terminal}
        kitchenInitialItems={kitchenQueueResult.data ?? []}
        voiceEnabled={voiceEnabled}
        voiceAiFallbackEnabled={voiceAiFallbackEnabled}
        voiceAliases={(voiceAliasesResult.data ?? [])
          .filter(
            (alias) =>
              alias.isActive && alias.intentType === "navigate" && typeof alias.slots.query === "string",
          )
          .map((alias) => ({ aliasText: alias.aliasText, query: alias.slots.query as string }))}
        voiceProductAliases={(voiceAliasesResult.data ?? [])
          .filter(
            (alias) =>
              alias.isActive && alias.intentType === "product" && typeof alias.slots.product_id === "string",
          )
          .map((alias) => ({ aliasText: alias.aliasText, productId: alias.slots.product_id as string }))}
        voiceCommands={DASHBOARD_COMMANDS.filter((command) =>
          resolved.can(command.permission as PermissionKey),
        )}
        aiAssistantTextEnabled={assistantConfig.enabled}
        aiAssistantLiveEnabled={aiAssistantLiveEnabled}
        // โหมดวินิจฉัยเปิดตามร้าน (ใช้ตอนทดสอบหน้าร้าน) — ไม่เปิดก็ใช้ AI Live ได้ตามปกติ
        aiAssistantLiveDiagnosticsEnabled={aiAssistantLiveEnabled && assistantConfig.liveDiagnosticsEnabled}
      />
      {alertNotifiers}
    </div>
  );
}
