// mobile API ของฟีเจอร์เทียบเว็บ v2 (N1–N5): โต๊ะ, ครัว/ตั๋วครัว, ออนไลน์/COD, พร้อมเพย์ร้าน, สมาชิก/แพ็ก
// หลักการ: เรียก server action เดิมของเว็บ (ตรวจสิทธิ์/กติกา/ยอดเงินชุดเดียวกัน) แล้วแปลงเป็น DTO สตางค์ให้แอป
import QRCode from 'qrcode';
import { loadSalesTarget } from '@/modules/hr/advanced/sales-target';
import { nativeBillingNotice } from './billing-notice';
import { nativeAppUpdate } from './ios-version';
import { nativeAndroidAppUpdate } from './android-pos-version';
import { clockOutBlockCode } from '@/modules/attendance/clock-out-block';
import { startsAtAttendance } from '@/modules/auth/attendance-landing';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  addItemsToTableAction,
  closeTableAction,
  listPosMemberPassesAction,
  listTableBillsAction,
  listTablesForOpenAction,
  openTableAction,
  settleWholeTableAction,
  verifyPosMemberCodeAction,
  voidTableQrItemAction,
} from '@/app/pos/actions';
import { rejectQrOrderAction, updatePrepStatusAction } from '@/app/(dashboard)/qr-orders/actions';
import {
  acceptOnlineOrderAction,
  listOnlineOrdersAction,
  listRiderCandidatesAction,
  pendingOnlineOrdersAction,
  settleCodCashAction,
  settleRiderCodCashAction,
  updateOnlineOrderStatusAction,
} from '@/app/(dashboard)/website/orders/actions';
import { POST as directClaimRoute } from '@/app/api/print/direct-claim/route';
import { POST as directResultRoute } from '@/app/api/print/direct-result/route';
import { getReceiptSettings, listStoreTables } from '@/modules/stores/repository';
import { getBeamPosOptions } from '@/modules/payments/beam-service';
import { getOrganizationBillingState } from '@/modules/billing/billing-service';
import { canUseFeature, DEFAULT_BILLING_STATE } from '@/modules/billing/types';
import { canUseMemberPrivileges } from '@/modules/members/access';
import { isMemberCodeEnabled } from '@/modules/members/repository';
import { resolveMemberPassAccess } from '@/modules/prepaid-passes/grace';
import { getPassCoveredOptions } from '@/modules/prepaid-passes/repository';
import { passLineExtraPrice } from '@/modules/prepaid-passes/rules';
import { isOnlineOrderingEnabled } from '@/modules/online-orders/repository';
import {
  checkRiderCodQrAction,
  claimRiderJobAction,
  completeRiderJobAction,
  failRiderJobAction,
  listRiderJobsAction,
  startRiderCodQrAction,
  type RiderJobVM,
  getRiderRouteOrsAction,
} from '@/app/rider/actions';
import { beamQrImage } from './beam';
import { isNativeMusicAllowed, nativeMusic } from './music';
import { clockInAction, clockOutAction, decideBackdateRequestAction, selfBackdatedClockAction } from '@/app/(dashboard)/attendance/actions';
import { decideApprovalAction, getAdvanceCapAction, getLeaveImageAction } from '@/app/(dashboard)/approvals/actions';
import { cancelLeaveAction, requestLeaveAction } from '@/app/(dashboard)/my-leave/actions';
import { FINANCE_IMAGE_OPERATIONS, FINANCE_ROUTES, MAX_FINANCE_IMAGE_BASE64, nativeFinance } from './finance';
import { nativeOps, OPS_IMAGE_OPERATIONS, OPS_ROUTES, MAX_OPS_IMAGE_BASE64, opsAvailable } from './ops';
import { nativeRestock, RESTOCK_ROUTES } from './restock';
import { nativeOwnUse, OWN_USE_ROUTES, ownUseAvailable } from './own-use';
import { canOpenStock, nativeStock, STOCK_ROUTES } from './stock';
import { isInventoryEnabled } from '@/modules/inventory/repository';
import { cancelSalaryAdvanceAction, requestSalaryAdvanceAction } from '@/app/(dashboard)/my-advance/actions';
import { countPendingApprovals, loadApprovals, loadMyRequests } from '@/modules/approvals/load';
import type { ApprovalItem } from '@/modules/approvals/items';
import { getAdvancedPayrollAccess } from '@/modules/hr/advanced/store-payroll';
import { getAdvanceAvailability } from '@/modules/hr/advanced/salary-advance-service';
import { getStoreLocalDate } from '@/modules/attendance/date';
import { getActiveRecordToday } from '@/modules/attendance/repository';
import { loadMyAttendanceView, storeClock } from '@/modules/attendance/my-view';
import { getStore } from '@/modules/stores/repository';
import { registerPushTokenAction } from '@/app/(dashboard)/push-actions';
import { deleteOwnDevicePushToken } from '@/modules/notifications/repository';
import { nextStatuses, type OnlineOrderStatus } from '@/modules/online-orders/core';
import { listDeliveryAppsForSale } from '@/modules/delivery-apps/repository';
import { buildPromptPayPayload } from '@/modules/printing/promptpay-qr';
import { buildStationTicketJobs } from '@/modules/printing/station-routing';
import { getStorePrintMode } from '@/modules/printing/direct-print-repository';
import { filterQrOrdersForStations, listActiveQrOrders } from '@/modules/qr-ordering/repository';
import { listKitchenStations, resolveKitchenStationScope } from '@/modules/qr-ordering/kitchen-stations';
import { listPendingQrOrders } from '@/modules/qr-ordering/pending-qr-orders';
import { getOrder } from '@/modules/pos/order-repository';
import { getCustomerDisplaySettings } from '@/modules/settings/repository';
import { nativeDisplayAds } from '@/modules/customer-display-link/native-ads';
import { approveDisplayPairing, listSenderDisplayLinks, revokeDisplayLink } from '@/modules/customer-display-link/service';
import { withLiveStoreAds } from '@/modules/ad-self-serve/server';
import { listProducts } from '@/modules/catalog/repository';
import { logActionError, logSystemEvent } from '@/modules/system/event-log';
import type { Cart } from '@/modules/pos/types';
import type { QrOrderView } from '@/modules/qr-ordering/types';
import { satang } from './catalog';
import type {
  NativeAdvanceCap,
  NativeApprovalItem,
  NativeApprovals,
  NativeApprovalsCount,
  NativeMyAdvance,
  NativeMyRequests,
  NativeAttendanceView,
  NativeCodHeld,
  NativeKitchenOrder,
  NativeKitchenQueue,
  NativeMemberPass,
  NativeMemberVerification,
  NativeOnlineOrder,
  NativeOnlinePending,
  NativeQrPending,
  NativeOnlineQueue,
  NativeParityConfig,
  NativeReceiptHeader,
  NativePrepStatus,
  NativePromptPayQr,
  NativeCustomerDisplayConfig,
  NativeDisplayLinks,
  NativeRider,
  NativeRiderCodCheck,
  NativeRiderRoute,
  NativeRiderCodQr,
  NativeRiderJob,
  NativeRiderJobs,
  NativeStationTickets,
  NativeTable,
  NativeTableBill,
  NativeTableOpen,
  NativeTableSendResult,
  NativeTableSettleResult,
  NativeSalesTarget,
} from './parity-contracts';
import { tableDisplayName } from "@/shared/utils/table-name";
import { nativeTableQuickPrint } from './table-quick-print';
import { getPublishedFloorPlan } from '@/modules/floor-plan/repository';

const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const money = z.number().int().min(0).max(10000000000);
const reason = z.string().trim().max(200).optional();
const lineSchema = z.object({ productId: id, variantId: id.nullable(), optionIds: z.array(id).max(50), quantity: z.number().int().min(1).max(999), note: z.string().max(500) }).strict();

export interface ParityScope {
  storeId: string;
  organizationId: string;
  userId: string;
  role: string;
  can: (permission: string) => boolean;
}
type Result = { body: unknown; status: number };
const ok = (body: unknown): Result => ({ body, status: 200 });
const fail = (error: string, status = 400): Result => ({ body: { error }, status });

const ROUTES: Record<string, 'GET' | 'POST'> = {
  'parity-config': 'GET',
  'promptpay-qr': 'POST',
  tables: 'GET',
  'floor-plan': 'GET',
  'table-quick-print': 'POST',
  'table-open': 'POST',
  'table-close': 'POST',
  'table-add': 'POST',
  'table-bills': 'GET',
  'table-settle': 'POST',
  'table-void-item': 'POST',
  'kitchen-orders': 'GET',
  'kitchen-status': 'POST',
  'kitchen-reject': 'POST',
  'kitchen-tickets': 'POST',
  'kitchen-claim': 'POST',
  'kitchen-result': 'POST',
  'online-orders': 'GET',
  'online-pending': 'GET',
  'qr-pending': 'GET',
  'online-riders': 'GET',
  'online-accept': 'POST',
  'online-status': 'POST',
  'cod-settle': 'POST',
  'cod-settle-rider': 'POST',
  'rider-jobs': 'GET',
  'rider-claim': 'POST',
  'rider-complete': 'POST',
  'rider-fail': 'POST',
  'rider-cod-qr': 'POST',
  'rider-cod-check': 'POST',
  'rider-route': 'POST',
  'member-verify': 'POST',
  'member-passes': 'GET',
  'push-register': 'POST',
  'push-unregister': 'POST',
  attendance: 'GET',
  'attendance-clock': 'POST',
  'attendance-backdate': 'POST',
  'attendance-backdate-cancel': 'POST',
  approvals: 'GET',
  'approvals-count': 'GET',
  'approval-decide': 'POST',
  'approval-advance-cap': 'POST',
  'approval-leave-image': 'POST',
  'my-requests': 'GET',
  'my-request-cancel': 'POST',
  'leave-request': 'POST',
  'my-advance': 'GET',
  'advance-request': 'POST',
  'music-open': 'GET',
  'music-state': 'GET',
  'music-history': 'GET',
  'music-search': 'POST',
  'music-control': 'POST',
  'sales-target': 'GET',
  ...FINANCE_ROUTES,
  ...STOCK_ROUTES,
  ...OWN_USE_ROUTES,
  ...RESTOCK_ROUTES,
  ...OPS_ROUTES,
  'customer-display': 'GET',
  'customer-display-event': 'POST',
  'display-pair': 'POST',
  'display-links': 'POST',
  'display-unlink': 'POST',
};
export const parityOperations = new Set(Object.keys(ROUTES));

/** รูปแนบคำขอลาส่งมาเป็น base64 ใน JSON (ใต้เพดาน 4.5MB ของ Vercel) — คำสั่งอื่นยังจำกัด 64KB เท่าเดิม */
const MAX_LEAVE_IMAGE_BASE64 = 4_000_000;
export const parityBodyLimit = (operation: string): number =>
  operation === 'leave-request' ? MAX_LEAVE_IMAGE_BASE64 + 4_000 : FINANCE_IMAGE_OPERATIONS.has(operation) ? MAX_FINANCE_IMAGE_BASE64 + 4_000 : OPS_IMAGE_OPERATIONS.has(operation) ? MAX_OPS_IMAGE_BASE64 + 4_000 : 64_000;

async function qrImage(payload: string): Promise<string> {
  if (payload.length > 2000) throw new Error('ข้อมูล QR ใหญ่เกินขอบเขต');
  return QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', width: 400, margin: 4 });
}

/** เลขพร้อมเพย์ของร้าน (null = ร้านไม่ได้ตั้ง หรือร้านให้ Beam เป็น QR เดียว — เหมือนหน้า POS เว็บ) */
export async function storePromptPayId(storeId: string, organizationId: string): Promise<string | null> {
  const settings = await getReceiptSettings(storeId);
  const promptpayId = settings.data?.promptpayId?.trim();
  if (!promptpayId) return null;
  const billing = (await getOrganizationBillingState(organizationId)) ?? DEFAULT_BILLING_STATE;
  if (canUseFeature(billing, 'byoPaymentGateway')) {
    const { hidePromptPayQr } = await getBeamPosOptions(storeId);
    if (hidePromptPayQr) return null;
  }
  return promptpayId;
}

/** หน้าสต็อกวัตถุดิบ: เปิดคลังแล้วเห็นทุกคนที่ขาย/ลงเวลาได้ · ยังปิดเห็นเฉพาะผู้จัดการขึ้นไปเพื่อจัดรอบนับล่วงหน้า */
async function stockAvailable(scope: ParityScope, hasFeature: boolean): Promise<boolean> {
  if (!hasFeature || !canOpenStock(scope)) return false;
  return ['super_admin', 'owner', 'admin', 'manager'].includes(scope.role) || (await isInventoryEnabled(scope.storeId));
}

async function parityConfig(scope: ParityScope): Promise<NativeParityConfig> {
  const billing = (await getOrganizationBillingState(scope.organizationId)) ?? DEFAULT_BILLING_STATE;
  const [promptpay, tables, settings, stations, memberSwitch, deliveryApps, advance, music, stock, ops, ownUse] = await Promise.all([
    storePromptPayId(scope.storeId, scope.organizationId).catch(() => null),
    listStoreTables(scope.storeId),
    getReceiptSettings(scope.storeId),
    listKitchenStations(scope.storeId),
    isMemberCodeEnabled(scope.storeId).catch(() => false),
    scope.can('pos.discount') ? listDeliveryAppsForSale(scope) : Promise.resolve([]),
    scope.can('attendance.clock') ? advancesEnabled(scope).catch(() => false) : Promise.resolve(false),
    isNativeMusicAllowed(scope, billing).catch(() => false),
    stockAvailable(scope, canUseFeature(billing, 'stockManagement')).catch(() => false),
    opsAvailable(scope).catch(() => false),
    ownUseAvailable(scope, canUseFeature(billing, 'stockManagement')).catch(() => false),
  ]);
  const passAccess = memberSwitch ? await resolveMemberPassAccess(scope.organizationId, billing) : { privileges: false, grace: false };
  const loyalty = canUseFeature(billing, 'loyaltyPoints');
  // ร้านเปิดสั่งออนไลน์ (Enterprise) — หน้าคนส่งใช้แค่ pos.use เหมือน /rider ส่วนคิวออนไลน์ต้องจัดการออเดอร์ QR ได้ด้วย
  const onlineStore =
    canUseMemberPrivileges(billing) &&
    canUseFeature(billing, 'byoPaymentGateway') &&
    (await isOnlineOrderingEnabled(scope.storeId).catch(() => false));
  const online = scope.can('orders.manage_qr') && onlineStore;
  const activeTables = (tables.data ?? []).some((table) => table.isActive);
  return {
    promptpay: !!promptpay,
    tables: activeTables,
    tableQuickPrint: scope.can('pos.use'),
    floorPlan: scope.can('pos.use'),
    kitchen: scope.can('orders.manage_qr'),
    stationTickets: Boolean(settings.data?.autoPrintStationTickets) && (stations.data ?? []).some((station) => station.isActive && station.printerId),
    online,
    qrAlert: scope.can('orders.manage_qr') && canUseFeature(billing, 'qrOrdering') && activeTables,
    memberCode: memberSwitch && ((loyalty && passAccess.privileges) || passAccess.grace),
    rider: scope.can('pos.use') && onlineStore,
    attendance: scope.can('attendance.clock'),
    // พนักงานหน้างาน: เปิดแอปแล้วไปหน้าลงเวลาก่อน (กติกาเดียวกับหน้าแรกของเว็บ)
    attendanceHome: startsAtAttendance(scope.role, scope.can('attendance.clock')),
    leave: scope.can('attendance.clock'),
    advance,
    finance: scope.can('cashflow.record') || scope.can('cashflow.view'),
    music,
    stock,
    ops,
    ownUse,
    approvals: scope.can('attendance.manage'),
    billingNotice: nativeBillingNotice(billing),
    canManageBilling: scope.can('billing.manage'),
    appUpdate: nativeAppUpdate(),
    appUpdateAndroid: nativeAndroidAppUpdate(),
    deliveryApps,
    ...(settings.data ? { receipt: receiptHeader(settings.data) } : {}),
  };
}

/** หัว/ท้ายใบเสร็จชุดเดียวกับ buildReceiptLines ของเว็บ (โลโก้ ชื่อร้าน ที่อยู่ โทร เลขภาษี ข้อความหัว/ท้าย) */
export function receiptHeader(settings: NonNullable<Awaited<ReturnType<typeof getReceiptSettings>>['data']>): NativeReceiptHeader {
  const text = (value?: string | null) => value?.trim() || null;
  const logo = text(settings.logoUrl);
  return {
    storeName: text(settings.storeName) ?? 'StoreOS',
    // https เท่านั้น; โดเมนใดก็ได้ที่ร้านตั้งไว้ (เหมือนเว็บ) — แอปโหลดภาพเอง ไม่มีฝั่งเซิร์ฟเวอร์ดึง
    logoUrl: logo && /^https:\/\//i.test(logo) ? logo : null,
    lines: [
      text(settings.address),
      settings.phone?.trim() ? `โทร: ${settings.phone.trim()}` : null,
      settings.showTaxId && settings.taxId?.trim() ? `เลขผู้เสียภาษี: ${settings.taxId.trim()}` : null,
      text(settings.headerText),
    ].filter((line): line is string => !!line),
    footerText: text(settings.footerText),
  };
}

function tableDto(table: Awaited<ReturnType<typeof listTablesForOpenAction>>['tables'][number]): NativeTable {
  return {
    id: table.id,
    label: tableDisplayName(table),
    occupied: table.occupied,
    noExpiry: table.noExpiry,
    expiresAt: table.expiresAt,
    unpaidCount: table.unpaidCount,
    unpaidSatang: satang(table.unpaidTotal),
    ...(table.status !== undefined ? { status: table.status } : {}),
    ...(table.seats !== undefined ? { seats: table.seats } : {}),
    ...(table.sessionStartedAt !== undefined ? { sessionStartedAt: table.sessionStartedAt } : {}),
  };
}

const lineDetail = (variantName: string | undefined, modifiers: Array<{ option: { name: string } }>, note?: string) =>
  [variantName, ...modifiers.map((modifier) => modifier.option.name), note].filter(Boolean).join(' · ');

function billDto(bill: Awaited<ReturnType<typeof listTableBillsAction>>['bills'][number]): NativeTableBill {
  return {
    tableId: bill.tableId,
    label: bill.tableNumber,
    orders: bill.qrOrders.map((order) => ({
      id: order.id,
      number: order.orderNumber,
      prepStatus: order.prepStatus,
      totalSatang: satang(order.total),
      lines: order.items.map((item) => ({
        id: item.id,
        name: item.productName,
        detail: lineDetail(item.variantName, item.modifiers, item.note),
        quantity: item.quantity,
        totalSatang: satang(item.totalPrice),
        voided: item.voided === true,
      })),
    })),
    ticketSatang: satang(bill.ticketTotal),
    ticketCount: bill.tickets.length,
    grandTotalSatang: satang(bill.grandTotal),
    waitingKitchen: bill.qrOrders.filter((order) => order.prepStatus === 'new').length,
  };
}

function kitchenDto(order: QrOrderView): NativeKitchenOrder {
  return {
    id: order.id,
    number: order.orderNumber,
    tableLabel: order.tableNumber ?? null,
    prepStatus: order.prepStatus as NativePrepStatus,
    createdAt: order.createdAt,
    note: order.note ?? null,
    lines: order.items.map((item) => ({
      id: item.id,
      name: item.productName,
      detail: lineDetail(item.variantName, item.modifiers, item.note),
      quantity: item.quantity,
      station: item.kitchenStationName ?? null,
      voided: item.voided === true,
    })),
  };
}

const codDto = (item: { id: string; orderCode: string; riderUserId: string | null; riderName: string | null; amount: number }): NativeCodHeld => ({
  id: item.id,
  code: item.orderCode,
  riderUserId: item.riderUserId,
  riderName: item.riderName,
  amountSatang: satang(item.amount),
});

/**
 * ตั๋วครัวตามสถานีของออเดอร์ (ส่งเข้าโต๊ะ/ขายหน้าร้าน) — แบ่งรายการด้วยตัวเดียวกับเว็บ (buildStationTicketJobs)
 * แอปวาดตั๋วเป็นภาพ จองที่ kitchen-claim แล้วพิมพ์เข้าเครื่องของสถานีทาง LAN เอง (ร้านโหมดพิมพ์ตรง)
 */
async function stationTickets(scope: ParityScope, orderId: string): Promise<NativeStationTickets | Result> {
  const settings = await getReceiptSettings(scope.storeId);
  const dots = settings.data?.paperWidth === '80mm' ? 576 : 384;
  if (!settings.data?.autoPrintStationTickets) return { mode: 'off', dots, tickets: [], unrouted: 0 };
  if ((await getStorePrintMode(scope.storeId)) !== 'direct') return { mode: 'hub', dots, tickets: [], unrouted: 0 };
  const order = await getOrder(orderId);
  if (order.error || !order.data) return fail('ไม่พบออเดอร์', 404);
  if (order.data.storeId !== scope.storeId || order.data.organizationId !== scope.organizationId) return fail('ไม่พบออเดอร์ในร้านนี้', 404);
  const [stations, products] = await Promise.all([
    listKitchenStations(scope.storeId),
    listProducts(scope.storeId, { productIds: [...new Set(order.data.items.map((item) => item.productId))] }),
  ]);
  if (stations.error || products.error) return fail('โหลดสถานีครัวไม่สำเร็จ', 502);
  const stationOf = new Map((products.data ?? []).map((product) => [product.id, product.kitchenStationId]));
  const printedAt = new Date().toISOString();
  const { jobs, unroutedItemCount } = buildStationTicketJobs({
    orderId: order.data.id,
    orderNumber: order.data.orderNumber,
    tableNumber: order.data.tableNumber ?? undefined,
    paperWidth: dots === 576 ? '80mm' : '58mm',
    printedAt,
    items: order.data.items.map((item) => ({
      name: item.productName,
      variantName: item.variantName,
      modifierNames: item.modifiers.map((modifier) => modifier.option.name),
      quantity: item.quantity,
      note: item.note,
      kitchenStationId: stationOf.get(item.productId),
    })),
    stations: (stations.data ?? []).filter((station) => station.isActive).map((station) => ({ id: station.id, name: station.name, printerId: station.printerId })),
  });
  return {
    mode: 'direct',
    dots,
    unrouted: unroutedItemCount,
    tickets: jobs.flatMap((job) =>
      job.sourceKey
        ? [{
            sourceKey: job.sourceKey,
            stationName: job.stationName,
            orderNumber: order.data!.orderNumber,
            tableLabel: order.data!.tableNumber ?? null,
            printedAt,
            items: job.receipt.items.map((item) => ({
              name: item.name,
              detail: [item.variantName, ...(item.modifierNames ?? [])].filter(Boolean).join(' · '),
              quantity: item.quantity,
              note: item.note ?? '',
            })),
          }]
        : [],
    ),
  };
}

/** ส่งต่อไป route พิมพ์ตรงเดิมของเว็บ (ตรวจออเดอร์/สถานี/เครื่องพิมพ์ และจองกันซ้ำชุดเดียวกัน) */
async function forwardPrintRoute(route: (req: NextRequest) => Promise<Response>, path: string, body: unknown): Promise<Result> {
  const response = await route(new NextRequest(`http://native.local${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  return { body: await response.json().catch(() => ({ error: 'ตอบกลับไม่ถูกต้อง' })), status: response.status };
}

function onlineDto(order: Awaited<ReturnType<typeof listOnlineOrdersAction>>['orders'][number]): NativeOnlineOrder {
  const next = nextStatuses(order.status, order.fulfillment, order.paymentMethod);
  return {
    id: order.id,
    code: order.orderCode,
    status: order.status,
    statusLabel: order.statusLabel,
    fulfillment: order.fulfillment,
    paymentMethod: order.paymentMethod,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    address: order.address,
    addressNote: order.addressNote,
    mapUrl: order.mapUrl,
    pickupAt: order.pickupAt,
    note: order.note,
    items: order.items.map((item) => ({ name: item.name, detail: item.detail, quantity: item.quantity, totalSatang: satang(item.totalPrice) })),
    totalSatang: satang(order.total),
    billClosed: order.billClosed,
    riderName: order.riderName,
    codCashPendingSatang: order.codCashPending === null ? null : satang(order.codCashPending),
    createdAt: order.createdAt,
    // รับแล้วแต่บิลยังไม่ปิด (ขั้นปิดบิลค้าง) — ให้กดรับซ้ำเพื่อทำขั้นที่ค้างต่อ ก่อนเลื่อนสถานะอื่น
    next: order.status === 'accepted' && order.orderId !== null && !order.billClosed && order.paymentMethod === 'beam' ? ['accepted'] : next,
  };
}

/**
 * บรรทัดใช้แพ็ก: ราคา = ส่วนต่างตัวเลือก/ขนาดที่แพ็กไม่ครอบคลุม (สูตรเดียวกับ createPosOrderCore ฝั่งเว็บ)
 * ต้องคิดตรงกันทุกจุด ไม่งั้นยอดที่แอปตรวจไม่ตรงกับยอดที่สร้างบิลจริง
 */
export async function applyPassLines(cart: Cart, lines: Array<{ passId?: string | null }>, storeId: string): Promise<Cart> {
  if (!lines.some((line) => line.passId)) return cart;
  const covered = new Map<string, { optionIds: string[]; variantIds: string[] }>();
  const items = [];
  for (const [index, item] of cart.items.entries()) {
    const passId = lines[index]?.passId;
    if (!passId) { items.push(item); continue; }
    if (!id.safeParse(passId).success) throw new Error('แพ็กไม่ถูกต้อง');
    const coverKey = `${passId}|${item.productId}`;
    let cover = covered.get(coverKey);
    if (!cover) {
      const result = await getPassCoveredOptions(passId, storeId, item.productId);
      if (result.error !== null) throw new Error(result.error);
      cover = result.data;
      covered.set(coverKey, cover);
    }
    const extra = passLineExtraPrice({
      variant: item.variant ? { id: item.variant.id, priceAdjustment: item.variant.priceAdjustment } : null,
      modifierOptions: item.modifiers.map((modifier) => ({ id: modifier.option.id, priceAdjustment: modifier.option.priceAdjustment })),
      coveredVariantIds: cover.variantIds,
      coveredOptionIds: cover.optionIds,
    });
    items.push({
      ...item,
      key: `pass:${passId}:${item.productId}:${item.variant?.id ?? ''}:${item.modifiers.map((modifier) => modifier.option.id).sort().join(',')}:${item.note ?? ''}`,
      unitPrice: extra,
      totalPrice: Math.round(extra * item.quantity * 100) / 100,
      prepaidPassId: passId,
    });
  }
  const subtotal = items.reduce((sum, item) => sum + satang(item.totalPrice), 0) / 100;
  return { ...cart, items, subtotal, total: subtotal };
}

function riderJobDto(job: RiderJobVM): NativeRiderJob {
  return {
    id: job.id,
    code: job.orderCode,
    status: job.status,
    statusLabel: job.statusLabel,
    customerName: job.customerName,
    customerPhone: job.customerPhone,
    address: job.address,
    addressNote: job.addressNote,
    note: job.note,
    navUrl: job.navUrl,
    dest: job.dest,
    items: job.items,
    totalSatang: satang(job.total),
    paymentMethod: job.paymentMethod,
    cashHeldSatang: job.cashHeld === null ? null : satang(job.cashHeld),
    riderPaySatang: job.riderPayAmount === null ? null : satang(job.riderPayAmount),
    mine: job.mine,
  };
}

async function log(scope: ParityScope, action: string, message: string, context: Record<string, unknown>, level: 'info' | 'warn' = 'info') {
  await logSystemEvent({ level, source: 'native-pos.parity', action, message, organizationId: scope.organizationId, storeId: scope.storeId, actorUserId: scope.userId, context }).catch(() => undefined);
}

const pushToken = z.object({ token: z.string().regex(/^[A-Za-z0-9_:\-]{20,512}$/), platform: z.enum(['ios', 'android']) }).strict();

// ลงเวลาเข้า-ออกงาน: ใช้สิทธิ์ attendance.clock แทน pos.use (พนักงานครัว/คนส่งลงเวลาได้) — กติกาทั้งหมดอยู่ใน action ของ /attendance
const ATTENDANCE_OPERATIONS = new Set(['attendance', 'attendance-clock', 'attendance-backdate', 'attendance-backdate-cancel', 'my-requests', 'my-request-cancel', 'leave-request', 'my-advance', 'advance-request']);
// รออนุมัติ: เจ้าของ/ผู้จัดการ (attendance.manage) เหมือน /approvals — action ตรวจสิทธิ์ สาขา และห้ามอนุมัติของตัวเองซ้ำอีกชั้น
const APPROVAL_OPERATIONS = new Set(['approvals', 'approvals-count', 'approval-decide', 'approval-advance-cap', 'approval-leave-image']);
const approvalKind = z.enum(['backdate', 'advance', 'leave']);
const approvalDecide = z.object({ kind: approvalKind, id, decision: z.enum(['approve', 'reject']), note: reason }).strict();
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const leaveRequest = z.object({
  leaveType: z.enum(['sick', 'personal', 'vacation']),
  dateFrom: ymd,
  dateTo: ymd,
  reason: z.string().trim().max(200),
  imageBase64: z.string().min(1).max(MAX_LEAVE_IMAGE_BASE64).regex(/^[A-Za-z0-9+/]+={0,2}$/).nullable(),
}).strict();
const advanceRequest = z.object({
  amountSatang: z.number().int().positive().max(10_000_000_000),
  payMethod: z.enum(['cash', 'transfer']),
  reason: z.string().trim().max(200),
}).strict();

function approvalDto(item: ApprovalItem): NativeApprovalItem {
  return {
    kind: item.kind,
    id: item.id,
    employeeName: item.employeeName,
    state: item.state,
    title: item.title,
    highlight: item.highlight,
    subtitle: item.subtitle,
    fields: item.fields,
    decisionNote: item.decisionNote,
    isOwn: item.isOwn,
    ...(item.amount === undefined ? {} : { amountSatang: satang(item.amount), payMethod: item.payMethod }),
    ...(item.hasImage ? { hasImage: true } : {}),
    ...(item.overlap ? { overlap: item.overlap } : {}),
  };
}

async function advancesEnabled(scope: ParityScope): Promise<boolean> {
  const access = await getAdvancedPayrollAccess(scope.organizationId, scope.storeId);
  return access.entitled && access.settings.switches.salaryAdvance;
}

async function approvalScope(scope: ParityScope) {
  const [store, advances] = await Promise.all([getStore(scope.storeId), advancesEnabled(scope)]);
  if (store.error || !store.data?.timezone) return null;
  return { organizationId: scope.organizationId, storeId: scope.storeId, timezone: store.data.timezone, viewerUserId: scope.userId, advancesEnabled: advances };
}
const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
const attendanceClock = z.object({
  action: z.enum(['in', 'out']),
  location: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
    accuracy: z.number().finite().min(0).max(100000).nullable(),
  }).strict().nullable(),
}).strict();
const attendanceBackdate = z.object({
  recordId: id.nullable(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  clockInAt: localDateTime.nullable(),
  clockOutAt: localDateTime,
  note: z.string().trim().max(200),
}).strict();

const ONLINE_OPERATIONS = new Set(['online-orders', 'online-pending', 'online-riders', 'online-accept', 'online-status', 'cod-settle', 'cod-settle-rider']);

export { nativeDisplaySlides } from '@/modules/customer-display-link/native-ads';

export async function nativeParity(operation: string, method: string, url: URL, body: unknown, scope: ParityScope): Promise<Result | null> {
  if (!parityOperations.has(operation)) return null;
  if (ROUTES[operation] !== method) return fail(`${operation} ต้องเรียกด้วย ${ROUTES[operation]}`, 405);
  if (operation.startsWith('music-')) return nativeMusic(operation, body, scope);
  if (operation in FINANCE_ROUTES) return nativeFinance(operation, body, scope);
  if (operation in STOCK_ROUTES) return nativeStock(operation, body, scope);
  if (operation in OWN_USE_ROUTES) return nativeOwnUse(operation, body, scope);
  if (operation in RESTOCK_ROUTES) return nativeRestock(operation, body, scope);
  if (operation in OPS_ROUTES) return nativeOps(operation, body, scope);
  if (ATTENDANCE_OPERATIONS.has(operation)) {
    if (!scope.can('attendance.clock')) return fail('ไม่มีสิทธิ์ลงเวลา', 403);
  } else if (APPROVAL_OPERATIONS.has(operation)) {
    if (!scope.can('attendance.manage')) return fail('ไม่มีสิทธิ์อนุมัติคำขอ', 403);
  } else if (!scope.can('pos.use') && !['kitchen-orders', 'kitchen-status', 'kitchen-reject', 'qr-pending', 'push-register', 'push-unregister'].includes(operation)) return fail('ไม่มีสิทธิ์ใช้งาน POS', 403);
  // ออเดอร์ออนไลน์/เงินปลายทาง: ตรวจสิทธิ์เดียวกับหน้าเว็บ (queueGuard) ก่อนถึง action อีกชั้น
  if (ONLINE_OPERATIONS.has(operation) && !scope.can('orders.manage_qr')) return fail('ไม่มีสิทธิ์จัดการออเดอร์ออนไลน์', 403);

  switch (operation) {
    case 'parity-config':
      return ok(await parityConfig(scope));

    // จอลูกค้าบนแอป (จอที่สอง/จับคู่): ฟีเจอร์ customerDisplay + โฆษณาชุดเดียวกับ /pos/display
    case 'customer-display': {
      const billing = (await getOrganizationBillingState(scope.organizationId)) ?? DEFAULT_BILLING_STATE;
      if (!canUseFeature(billing, 'customerDisplay')) return ok({ enabled: false } satisfies NativeCustomerDisplayConfig);
      const res = await getCustomerDisplaySettings(scope.storeId, scope.organizationId);
      if (res.error) {
        logActionError({ source: 'native-pos.customer-display', action: 'GET', error: res.error.message, storeId: scope.storeId, organizationId: scope.organizationId });
        return ok({ enabled: true, ads: null } satisfies NativeCustomerDisplayConfig);
      }
      const settings = await withLiveStoreAds(res.data, scope.storeId, scope.organizationId);
      return ok({ enabled: true, ads: nativeDisplayAds(settings, url.origin) } satisfies NativeCustomerDisplayConfig);
    }

    // log จอลูกค้าในแอป: เปิดได้/ถอดจอ/เปิดไม่สำเร็จ — ให้ผู้ดูแลเห็นใน /system/logs ว่าร้านไหนใช้ POS 2 จอ และพังตรงไหน
    case 'customer-display-event': {
      const parsed = z.object({
        event: z.enum(['opened', 'removed', 'failed']),
        display: z.string().max(80).optional(),
        width: z.number().int().min(0).max(10000).optional(),
        height: z.number().int().min(0).max(10000).optional(),
        error: z.string().max(300).optional(),
      }).safeParse(body);
      if (!parsed.success) return fail('ข้อมูลจอลูกค้าไม่ถูกต้อง');
      const { event, error, ...context } = parsed.data;
      await logSystemEvent({
        level: event === 'failed' ? 'warn' : 'info',
        source: 'native-pos.customer-display',
        action: `customer-display.${event}`,
        message: event === 'opened' ? 'เปิดจอลูกค้าบนจอที่สองของแอปแล้ว' : event === 'removed' ? 'จอที่สองของแอปถูกถอด/ปิด' : 'เปิดจอลูกค้าบนจอที่สองไม่สำเร็จ',
        storeId: scope.storeId,
        organizationId: scope.organizationId,
        actorUserId: scope.userId,
        context: { ...context, ...(error ? { error } : {}) },
      });
      return ok({ ok: true });
    }

    // จอลูกค้าผ่านเครือข่าย (E3): แคชเชียร์พิมพ์รหัสที่ขึ้นบนจอ /display → ผูกจอกับร้าน + เครื่องนี้
    case 'display-pair': {
      const billing = (await getOrganizationBillingState(scope.organizationId)) ?? DEFAULT_BILLING_STATE;
      if (!canUseFeature(billing, 'customerDisplay')) return fail('แพ็กเกจของร้านยังไม่เปิดฟีเจอร์จอลูกค้า', 403);
      const input = (body ?? {}) as { code?: unknown; deviceId?: unknown };
      const result = await approveDisplayPairing({ code: input.code, senderDeviceId: input.deviceId, userId: scope.userId, storeId: scope.storeId, organizationId: scope.organizationId });
      if (!result.ok) return fail(result.error);
      await logSystemEvent({
        level: 'info',
        source: 'native-pos.customer-display',
        action: 'display-link.approved',
        message: 'แคชเชียร์จับคู่จอลูกค้าผ่านเครือข่ายกับเครื่องนี้',
        storeId: scope.storeId,
        organizationId: scope.organizationId,
        actorUserId: scope.userId,
        context: { linkId: result.linkId, label: result.label },
      });
      return ok({ ok: true, id: result.linkId });
    }

    case 'display-links': {
      const input = (body ?? {}) as { deviceId?: unknown };
      try {
        return ok({ links: await listSenderDisplayLinks({ storeId: scope.storeId, senderDeviceId: input.deviceId }) } satisfies NativeDisplayLinks);
      } catch (error) {
        logActionError({ source: 'native-pos.customer-display', action: 'display-links', error, storeId: scope.storeId, organizationId: scope.organizationId });
        return fail('โหลดรายการจอลูกค้าไม่สำเร็จ', 500);
      }
    }

    case 'display-unlink': {
      const input = (body ?? {}) as { id?: unknown };
      const revoked = await revokeDisplayLink({ linkId: input.id, storeId: scope.storeId, userId: scope.userId });
      if (!revoked) return fail('ไม่พบจอนี้ หรือยกเลิกไปแล้ว', 404);
      await logSystemEvent({
        level: 'info',
        source: 'native-pos.customer-display',
        action: 'display-link.revoked',
        message: 'ยกเลิกการจับคู่จอลูกค้าผ่านเครือข่าย',
        storeId: scope.storeId,
        organizationId: scope.organizationId,
        actorUserId: scope.userId,
        context: { linkId: input.id },
      });
      return ok({ ok: true });
    }

    // แถบเป้ายอดขาย/โบนัสวันนี้ — ชุดเดียวกับเว็บ; ร้านไม่เปิด = { enabled: false } ไม่ยิง query ยอดขาย
    case 'sales-target': {
      try {
        const target: NativeSalesTarget = await loadSalesTarget(scope.organizationId, scope.storeId);
        return ok(target);
      } catch (error) {
        logActionError({ source: 'native-pos.sales-target', action: 'GET', error, storeId: scope.storeId, organizationId: scope.organizationId });
        return ok({ enabled: false } satisfies NativeSalesTarget);
      }
    }

    // N1 — พร้อมเพย์ QR ของร้าน: แคชเชียร์ตรวจเงินเข้าแล้วกดยืนยัน (checkout method qr_promptpay)
    case 'promptpay-qr': {
      const parsed = z.object({ totalSatang: money.min(100) }).strict().safeParse(body);
      if (!parsed.success) return fail('ยอด QR ไม่ถูกต้อง');
      const promptpayId = await storePromptPayId(scope.storeId, scope.organizationId);
      if (!promptpayId) return fail('ร้านยังไม่ได้ตั้งพร้อมเพย์สำหรับ POS', 409);
      const payload = buildPromptPayPayload({ recipientId: promptpayId, amount: parsed.data.totalSatang / 100 });
      const qr: NativePromptPayQr = { imageUri: await qrImage(payload), totalSatang: parsed.data.totalSatang };
      return ok({ qr });
    }

    // N2 — โต๊ะ
    case 'tables': {
      const result = await listTablesForOpenAction();
      if (result.error) return fail(result.error, 400);
      return ok({ tables: result.tables.map(tableDto), noExpiryDefault: result.noExpiryDefault });
    }
    case 'floor-plan': {
      try {
        return ok(await getPublishedFloorPlan(scope.storeId));
      } catch {
        return fail('โหลดผังโต๊ะไม่สำเร็จ', 502);
      }
    }
    case 'table-quick-print': {
      const parsed = z.object({
        tableId: id, kind: z.enum(['table-qr', 'prebill', 'kitchen-copy']),
        orderId: id.optional(), dots: z.union([z.literal(384), z.literal(576)]),
        expectedFingerprint: z.string().regex(/^[0-9a-f]{64}$/).optional(),
      }).strict().refine(value => (value.kind === 'kitchen-copy') === Boolean(value.orderId)).safeParse(body);
      if (!parsed.success) return fail('ข้อมูลเอกสารโต๊ะไม่ถูกต้อง');
      return nativeTableQuickPrint(parsed.data, scope, url.origin);
    }
    case 'table-open': {
      const parsed = z.object({ tableId: id }).strict().safeParse(body);
      if (!parsed.success) return fail('โต๊ะไม่ถูกต้อง');
      const tables = await listTablesForOpenAction();
      const table = tables.tables.find((candidate) => candidate.id === parsed.data.tableId);
      if (!table) return fail('ไม่พบโต๊ะ', 404);
      const result = await openTableAction(parsed.data.tableId, { noExpiry: tables.noExpiryDefault });
      if (result.error) return fail(result.error, 409);
      const opened: NativeTableOpen = {
        tableId: table.id,
        label: tableDisplayName(table),
        qrUrl: result.qrUrl,
        qrImageUri: result.qrUrl ? await qrImage(result.qrUrl) : null,
        expiresAt: result.expiresAt,
      };
      await log(scope, 'tableOpen', `เปิดโต๊ะ ${opened.label} จากแอป`, { tableId: table.id });
      return ok({ table: opened });
    }
    case 'table-close': {
      const parsed = z.object({ tableId: id }).strict().safeParse(body);
      if (!parsed.success) return fail('โต๊ะไม่ถูกต้อง');
      const result = await closeTableAction(parsed.data.tableId);
      if (result.error) return fail(result.error, 409);
      await log(scope, 'tableClose', 'ปิดโต๊ะจากแอป', { tableId: parsed.data.tableId });
      return ok({ closed: true });
    }
    case 'table-add': {
      const parsed = z.object({ tableId: id, operationId: z.string().uuid(), lines: z.array(lineSchema).min(1).max(100) }).strict().safeParse(body);
      if (!parsed.success) return fail('รายการส่งเข้าโต๊ะไม่ถูกต้อง');
      const result = await addItemsToTableAction(
        parsed.data.tableId,
        parsed.data.lines.map((line) => ({
          productId: line.productId,
          ...(line.variantId ? { variantId: line.variantId } : {}),
          modifierOptionIds: line.optionIds,
          quantity: line.quantity,
          ...(line.note.trim() ? { note: line.note.trim() } : {}),
        })),
        `native-${parsed.data.operationId}`,
      );
      if (result.error || !result.orderId || !result.orderNumber) {
        await log(scope, 'tableAdd', `ส่งรายการเข้าโต๊ะไม่สำเร็จ: ${result.error ?? 'ไม่มีเลขออเดอร์'}`, { tableId: parsed.data.tableId }, 'warn');
        return fail(result.error ?? 'ส่งรายการเข้าโต๊ะไม่สำเร็จ', 409);
      }
      await log(scope, 'tableAdd', `ส่งรายการเข้าโต๊ะจากแอป ออเดอร์ ${result.orderNumber}`, { tableId: parsed.data.tableId, orderId: result.orderId });
      const sent: NativeTableSendResult = { orderId: result.orderId, orderNumber: result.orderNumber };
      return ok(sent);
    }
    case 'table-bills': {
      const result = await listTableBillsAction();
      if (result.error) return fail(result.error, 400);
      return ok({ bills: result.bills.map(billDto) });
    }
    case 'table-settle': {
      const parsed = z.object({ tableId: id, method: z.enum(['cash', 'qr_promptpay']), expectedTotalSatang: money.min(1), receivedSatang: money.optional() }).strict().safeParse(body);
      if (!parsed.success) return fail('ข้อมูลเก็บเงินโต๊ะไม่ถูกต้อง');
      // ยอดโต๊ะเปลี่ยนได้ตลอด (ลูกค้าสั่งเพิ่มทาง QR) — เก็บเงินเฉพาะเมื่อยอดตรงกับที่แคชเชียร์เห็น
      const bills = await listTableBillsAction();
      if (bills.error) return fail(bills.error, 502);
      const bill = bills.bills.find((candidate) => candidate.tableId === parsed.data.tableId);
      if (!bill) return fail('โต๊ะนี้ไม่มีบิลค้าง', 404);
      if (satang(bill.grandTotal) !== parsed.data.expectedTotalSatang) return fail('ยอดโต๊ะเปลี่ยน กรุณาโหลดบิลโต๊ะใหม่ก่อนเก็บเงิน', 409);
      if (parsed.data.method === 'cash' && (parsed.data.receivedSatang ?? 0) < parsed.data.expectedTotalSatang) return fail('เงินรับยังไม่ครบ');
      if (parsed.data.method === 'qr_promptpay' && !(await storePromptPayId(scope.storeId, scope.organizationId))) return fail('ร้านยังไม่ได้ตั้งพร้อมเพย์สำหรับ POS', 409);
      const result = await settleWholeTableAction(parsed.data.tableId, parsed.data.method, { qrPaymentVerified: parsed.data.method === 'qr_promptpay' });
      if (result.error) {
        await log(scope, 'tableSettle', `เก็บเงินโต๊ะไม่สำเร็จ: ${result.error}`, { tableId: parsed.data.tableId, settledCount: result.settledCount }, 'warn');
        return { body: { error: result.error, settledCount: result.settledCount }, status: 409 };
      }
      await log(scope, 'tableSettle', `เก็บเงินโต๊ะ ${bill.tableNumber} จากแอป`, { tableId: parsed.data.tableId, method: parsed.data.method, total: result.total });
      const settled: NativeTableSettleResult = { settledCount: result.settledCount, totalSatang: satang(result.total), closed: result.closed };
      return ok(settled);
    }
    case 'table-void-item': {
      const parsed = z.object({ orderId: id, itemId: id, reason }).strict().safeParse(body);
      if (!parsed.success) return fail('รายการไม่ถูกต้อง');
      const result = await voidTableQrItemAction(parsed.data.orderId, parsed.data.itemId, parsed.data.reason);
      if (result.error) return fail(result.error, 409);
      return ok({ voided: true });
    }

    // N3 — คิวครัว (กติกาเดียวกับหน้า "ออเดอร์ QR": ผูกสถานี = เห็นเฉพาะสถานีตัวเอง)
    case 'kitchen-orders': {
      if (!scope.can('orders.manage_qr')) return fail('ไม่มีสิทธิ์ดูคิวครัว', 403);
      const [orders, stationScope] = await Promise.all([
        listActiveQrOrders(scope.storeId),
        resolveKitchenStationScope(scope.storeId, scope.userId, scope.role),
      ]);
      if (orders.error) return fail(orders.error.userMessage, 502);
      const visible = stationScope.canSeeAll ? orders.data ?? [] : filterQrOrdersForStations(orders.data ?? [], stationScope.stationIds);
      const queue: NativeKitchenQueue = {
        orders: visible.filter((order) => !order.tableBill && ['new', 'preparing', 'ready'].includes(order.prepStatus)).map(kitchenDto),
        canChangeWholeOrder: stationScope.canSeeAll,
      };
      return ok(queue);
    }
    case 'kitchen-status': {
      if (!scope.can('orders.manage_qr')) return fail('ไม่มีสิทธิ์จัดการคิวครัว', 403);
      const parsed = z.object({ orderId: id, prepStatus: z.enum(['preparing', 'ready', 'served']) }).strict().safeParse(body);
      if (!parsed.success) return fail('สถานะไม่ถูกต้อง');
      const result = await updatePrepStatusAction(parsed.data.orderId, parsed.data.prepStatus);
      if (result.error) return fail(result.error, 409);
      return ok({ updated: true });
    }
    case 'kitchen-reject': {
      if (!scope.can('orders.manage_qr')) return fail('ไม่มีสิทธิ์จัดการคิวครัว', 403);
      const parsed = z.object({ orderId: id, reason }).strict().safeParse(body);
      if (!parsed.success) return fail('ออเดอร์ไม่ถูกต้อง');
      const result = await rejectQrOrderAction(parsed.data.orderId, parsed.data.reason);
      if (result.error) return fail(result.error, 409);
      return ok({ rejected: result.rejected });
    }
    case 'kitchen-tickets': {
      const parsed = z.object({ orderId: id }).strict().safeParse(body);
      if (!parsed.success) return fail('ออเดอร์ไม่ถูกต้อง');
      const result = await stationTickets(scope, parsed.data.orderId);
      return 'status' in result ? result : ok(result);
    }
    case 'kitchen-claim': {
      const parsed = z.object({ sourceKey: z.string().max(200) }).strict().safeParse(body);
      if (!parsed.success) return fail('ตั๋วครัวไม่ถูกต้อง');
      return forwardPrintRoute(directClaimRoute, '/api/print/direct-claim', parsed.data);
    }
    case 'kitchen-result': {
      const parsed = z.object({
        sourceKey: z.string().max(200),
        outcome: z.enum(['printed', 'failed', 'unknown']),
        error: z.string().max(300).nullable().optional(),
        failover: z.boolean().optional(),
      }).strict().safeParse(body);
      if (!parsed.success) return fail('ผลการพิมพ์ไม่ถูกต้อง');
      return forwardPrintRoute(directResultRoute, '/api/print/direct-result', parsed.data);
    }

    // N4 — ออเดอร์ออนไลน์ / เดลิเวอรีร้าน / เก็บเงินปลายทาง
    case 'online-orders': {
      const result = await listOnlineOrdersAction();
      if (result.error) return fail(result.error, 403);
      const pending = await pendingOnlineOrdersAction();
      const queue: NativeOnlineQueue = {
        orders: result.orders.filter((order) => !['awaiting_payment', 'expired', 'refunded'].includes(order.status)).map(onlineDto),
        cashHeld: pending.cashHeld.map(codDto),
      };
      return ok(queue);
    }
    case 'online-pending': {
      const result = await pendingOnlineOrdersAction();
      if (result.error) return fail(result.error, 403);
      const pending: NativeOnlinePending = { waiting: result.orders.length, codes: result.orders.slice(0, 5).map((order) => order.orderCode), cashHeld: result.cashHeld.map(codDto) };
      return ok(pending);
    }
    case 'qr-pending': {
      if (!scope.can('orders.manage_qr')) return fail('ไม่มีสิทธิ์จัดการออเดอร์ QR', 403);
      // บุฟเฟต์ใช้เสียงเดิม ไม่เตือนในแอป (เหมือน dialog เว็บ)
      const orders = (await listPendingQrOrders({ storeId: scope.storeId, userId: scope.userId, role: scope.role })).filter((order) => !order.buffet);
      const pending: NativeQrPending = { waiting: orders.length, codes: orders.slice(0, 5).map((order) => order.orderNumber) };
      return ok(pending);
    }
    case 'online-riders': {
      const result = await listRiderCandidatesAction();
      if (result.error) return fail(result.error, 403);
      const riders: NativeRider[] = result.riders.map((rider) => ({ userId: rider.userId, name: rider.name, onShift: rider.onShift }));
      return ok({ riders });
    }
    case 'online-accept': {
      const parsed = z.object({ id }).strict().safeParse(body);
      if (!parsed.success) return fail('ไม่พบออเดอร์');
      const result = await acceptOnlineOrderAction(parsed.data.id);
      if (!result.ok) return fail(result.error ?? 'รับออเดอร์ไม่สำเร็จ', 409);
      return ok({ orderId: result.orderId, orderNumber: result.orderNumber });
    }
    case 'online-status': {
      const parsed = z.object({
        id,
        to: z.enum(['preparing', 'ready', 'out_for_delivery', 'completed', 'refund_pending', 'refunded', 'delivery_failed']),
        reason,
        riderUserId: id.optional(),
        codMethod: z.enum(['cash', 'bank_transfer']).optional(),
      }).strict().safeParse(body);
      if (!parsed.success) return fail('สถานะไม่ถูกต้อง');
      const result = await updateOnlineOrderStatusAction(parsed.data.id, parsed.data.to as OnlineOrderStatus, parsed.data.reason, parsed.data.riderUserId, parsed.data.codMethod);
      if (!result.ok) return fail(result.error ?? 'เปลี่ยนสถานะไม่สำเร็จ', 409);
      return ok({ updated: true });
    }
    case 'cod-settle': {
      const parsed = z.object({ id }).strict().safeParse(body);
      if (!parsed.success) return fail('ไม่พบออเดอร์');
      const result = await settleCodCashAction(parsed.data.id);
      if (!result.ok) return fail(result.error ?? 'รับเงินไม่สำเร็จ', 409);
      return ok({ settled: true });
    }
    case 'cod-settle-rider': {
      const parsed = z.object({ anchorId: id }).strict().safeParse(body);
      if (!parsed.success) return fail('ไม่พบออเดอร์');
      const result = await settleRiderCodCashAction(parsed.data.anchorId);
      if (!result.ok && result.settledCount === 0) return fail(result.error ?? 'รับเงินไม่สำเร็จ', 409);
      return ok({ settledCount: result.settledCount, settledSatang: satang(result.settledAmount), failed: result.failed });
    }

    // N7 — Push แจ้งเตือนแอป iOS/Android (React Native): ตาราง device_push_tokens เดียวกับแอปเปลือกเว็บ (ส่งตาม role/สาขาใน dispatcher)
    // แอปนี้ไม่ส่ง User-Agent `StoreOSApp/x` ⇒ appVersion = null ⇒ Android ได้ notification block เสมอ (ไม่ใช่ data-only ของแอปเปลือกเว็บ)
    case 'push-register': {
      const parsed = pushToken.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลการแจ้งเตือนไม่ถูกต้อง');
      const result = await registerPushTokenAction({ token: parsed.data.token, platform: parsed.data.platform });
      if (!result.ok) return fail('ลงทะเบียนการแจ้งเตือนไม่สำเร็จ', 502);
      return ok({ registered: true });
    }
    case 'push-unregister': {
      const parsed = pushToken.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลการแจ้งเตือนไม่ถูกต้อง');
      const result = await deleteOwnDevicePushToken(parsed.data.token, scope.userId);
      const removed = result.ok && result.deleted > 0;
      await log(scope, 'pushUnregister', removed ? `แอป ${parsed.data.platform === 'android' ? 'Android' : 'iOS'} เลิกรับแจ้งเตือน (ออกจากระบบ)` : result.ok ? 'ไม่พบ token แจ้งเตือนของผู้ใช้นี้' : 'ลบ token แจ้งเตือนไม่สำเร็จ', { platform: parsed.data.platform }, removed ? 'info' : 'warn');
      return ok({ unregistered: removed });
    }

    // N6 — หน้าคนส่ง: ทุกกติกา (งานของฉันเท่านั้น, เงินปลายทาง, รายได้คนส่ง) อยู่ใน action ของ /rider ชุดเดียวกับเว็บ
    case 'rider-jobs': {
      const result = await listRiderJobsAction();
      if (result.error) return fail(result.error, 403);
      const jobs: NativeRiderJobs = { available: result.available.map(riderJobDto), mine: result.mine.map(riderJobDto) };
      return ok(jobs);
    }
    case 'rider-claim': {
      const parsed = z.object({ id }).strict().safeParse(body);
      if (!parsed.success) return fail('ไม่พบงาน');
      const result = await claimRiderJobAction(parsed.data.id);
      if (!result.ok) return fail(result.error ?? 'รับงานไม่สำเร็จ', 409);
      await log(scope, 'riderClaim', 'คนส่งรับงานจากแอป', { onlineOrderId: parsed.data.id });
      return ok({ claimed: true });
    }
    case 'rider-complete': {
      const parsed = z.object({ id, codMethod: z.enum(['cash', 'bank_transfer']).optional() }).strict().safeParse(body);
      if (!parsed.success) return fail('ข้อมูลไม่ถูกต้อง');
      const result = await completeRiderJobAction(parsed.data.id, parsed.data.codMethod);
      if (!result.ok) return fail(result.error ?? 'บันทึกไม่สำเร็จ', 409);
      await log(scope, 'riderComplete', 'คนส่งกดส่งสำเร็จจากแอป', { onlineOrderId: parsed.data.id, codMethod: parsed.data.codMethod ?? null });
      return ok({ completed: true });
    }
    case 'rider-fail': {
      const parsed = z.object({ id, reason: z.string().trim().min(1).max(200) }).strict().safeParse(body);
      if (!parsed.success) return fail('ต้องระบุเหตุผล');
      const result = await failRiderJobAction(parsed.data.id, parsed.data.reason);
      if (!result.ok) return fail(result.error ?? 'บันทึกไม่สำเร็จ', 409);
      await log(scope, 'riderFail', 'คนส่งกดส่งไม่สำเร็จจากแอป', { onlineOrderId: parsed.data.id }, 'warn');
      return ok({ failed: true });
    }
    case 'rider-cod-qr': {
      const parsed = z.object({ id }).strict().safeParse(body);
      if (!parsed.success) return fail('ไม่พบงาน');
      const result = await startRiderCodQrAction(parsed.data.id);
      if (!result.qr) return fail(result.error ?? 'สร้าง QR ไม่สำเร็จ', 409);
      const qr: NativeRiderCodQr = {
        gatewayPaymentId: result.qr.gatewayPaymentId,
        totalSatang: satang(result.qr.amount),
        status: result.qr.status,
        imageUri: await beamQrImage(result.qr.qrPayload, result.qr.qrImageBase64),
        expiresAt: result.qr.expiresAt,
      };
      return ok({ qr });
    }
    case 'rider-cod-check': {
      const parsed = z.object({ id, gatewayPaymentId: id }).strict().safeParse(body);
      if (!parsed.success) return fail('ไม่พบรายการชำระ');
      const check: NativeRiderCodCheck = await checkRiderCodQrAction(parsed.data.id, parsed.data.gatewayPaymentId);
      return ok(check);
    }

    case 'rider-route': {
      const coord = z.number().finite();
      const parsed = z.object({ id, origin: z.object({ lat: coord.min(-90).max(90), lng: coord.min(-180).max(180) }).strict().nullable() }).strict().safeParse(body);
      if (!parsed.success) return fail('ไม่พบงาน');
      const result = await getRiderRouteOrsAction(parsed.data.id, parsed.data.origin);
      if (!result.route) return fail(result.error ?? 'ขอเส้นทางไม่สำเร็จ', 409);
      const route: NativeRiderRoute = result.route;
      return ok({ route });
    }

    // N7 — ลงเวลาเข้า-ออกงาน (ของตัวเอง): เรียก action ของ /attendance ตรง ๆ — ปิดรอบเงินสดก่อนออก, เช็กลิสต์ก่อนออก,
    // geofence, แจ้งเจ้าของ และสรุปยอดคนสุดท้าย ทำงานเหมือนกดบนเว็บทุกข้อ
    case 'attendance': {
      const store = await getStore(scope.storeId);
      if (store.error || !store.data?.timezone) return fail('โหลดข้อมูลร้านไม่สำเร็จ', 502);
      const view: NativeAttendanceView = await loadMyAttendanceView({
        userId: scope.userId,
        organizationId: scope.organizationId,
        storeId: scope.storeId,
        timezone: store.data.timezone,
      });
      return ok(view);
    }
    case 'attendance-clock': {
      const parsed = attendanceClock.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลลงเวลาไม่ถูกต้อง');
      const loc = parsed.data.location;
      const fd = new FormData();
      if (loc) {
        fd.append('lat', String(loc.lat));
        fd.append('lng', String(loc.lng));
        if (loc.accuracy !== null) fd.append('accuracy', String(loc.accuracy));
        fd.append('locationLabel', `${loc.lat.toFixed(5)},${loc.lng.toFixed(5)}`);
      }
      const clockIn = parsed.data.action === 'in';
      const result = clockIn ? await clockInAction(fd) : await clockOutAction(fd);
      // รหัสบอกชนิดการบล็อกออกงาน ให้แอปเปิด dialog ที่ตรงเรื่อง (เช่น ไปปิดกะเงินสด)
      if (result.error) return { body: { error: result.error, code: clockIn ? undefined : clockOutBlockCode(result.error) }, status: 409 };
      await log(scope, clockIn ? 'attendanceClockIn' : 'attendanceClockOut', clockIn ? 'ลงชื่อเข้างานจากแอป' : 'ลงชื่อออกงานจากแอป', {
        withLocation: !!loc,
        accuracy: loc?.accuracy ?? null,
      });
      return ok({ done: true });
    }
    case 'attendance-backdate': {
      const parsed = attendanceBackdate.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลคำขอไม่ถูกต้อง');
      const { recordId, date, clockInAt, clockOutAt, note } = parsed.data;
      const fd = new FormData();
      if (recordId) fd.append('recordId', recordId);
      else {
        if (!date || !clockInAt) return fail('ต้องระบุวันที่และเวลาเข้า');
        fd.append('date', date);
        fd.append('clockInAt', clockInAt);
      }
      fd.append('clockOutAt', clockOutAt);
      if (note) fd.append('note', note);
      const result = await selfBackdatedClockAction(fd);
      if (result.error) return fail(result.error, 409);
      return ok({ requested: true });
    }
    case 'attendance-backdate-cancel': {
      const parsed = z.object({ id }).strict().safeParse(body);
      if (!parsed.success) return fail('ไม่พบคำขอ');
      const result = await decideBackdateRequestAction(parsed.data.id, 'cancel');
      if (result.error) return fail(result.error, 409);
      return ok({ cancelled: true });
    }

    case 'approvals': {
      const target = await approvalScope(scope);
      if (!target) return fail('โหลดข้อมูลร้านไม่สำเร็จ', 502);
      const { pending, done, errors } = await loadApprovals(target);
      return ok({
        pending: pending.map(approvalDto),
        done: done.map(approvalDto),
        errors,
        kinds: target.advancesEnabled ? ['backdate', 'advance', 'leave'] : ['backdate', 'leave'],
      } satisfies NativeApprovals);
    }
    case 'approvals-count':
      return ok({ pending: await countPendingApprovals(scope.storeId, await advancesEnabled(scope)) } satisfies NativeApprovalsCount);
    case 'approval-decide': {
      const parsed = approvalDecide.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลคำขอไม่ถูกต้อง');
      const { kind, id: requestId, decision, note } = parsed.data;
      const result = await decideApprovalAction(kind, requestId, decision, note);
      if (result.error) return fail(result.error, 409);
      await log(scope, 'approvalDecide', decision === 'approve' ? 'อนุมัติคำขอจากแอป' : 'ปฏิเสธคำขอจากแอป', { kind, requestId, decision });
      return ok({ done: true });
    }
    case 'approval-advance-cap': {
      const parsed = z.object({ id }).strict().safeParse(body);
      if (!parsed.success) return fail('คำขอไม่ถูกต้อง');
      const result = await getAdvanceCapAction(parsed.data.id);
      if (result.error) return fail(result.error, 409);
      return ok({ availableSatang: result.available === null ? null : satang(result.available), cashShort: result.cashShort } satisfies NativeAdvanceCap);
    }
    case 'approval-leave-image': {
      const parsed = z.object({ id }).strict().safeParse(body);
      if (!parsed.success) return fail('คำขอไม่ถูกต้อง');
      const result = await getLeaveImageAction(parsed.data.id);
      if (!result.url) return fail(result.error ?? 'เปิดรูปไม่ได้', 409);
      return ok({ url: result.url });
    }
    case 'my-requests': {
      const target = await approvalScope(scope);
      if (!target) return fail('โหลดข้อมูลร้านไม่สำเร็จ', 502);
      const today = getStoreLocalDate(target.timezone);
      const [requests, active] = await Promise.all([loadMyRequests(target), getActiveRecordToday(scope.userId, scope.organizationId, today)]);
      return ok({ today, requests: requests.map(approvalDto), workingSince: active ? storeClock(active.clockInAt, target.timezone) : null } satisfies NativeMyRequests);
    }
    case 'my-request-cancel': {
      const parsed = z.object({ kind: approvalKind, id }).strict().safeParse(body);
      if (!parsed.success) return fail('คำขอไม่ถูกต้อง');
      const { kind, id: requestId } = parsed.data;
      const result = kind === 'leave' ? await cancelLeaveAction(requestId) : kind === 'backdate' ? await decideBackdateRequestAction(requestId, 'cancel') : await cancelSalaryAdvanceAction(requestId);
      if (result.error) return fail(result.error, 409);
      return ok({ cancelled: true });
    }
    case 'leave-request': {
      const parsed = leaveRequest.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลคำขอลาไม่ถูกต้อง');
      const { imageBase64, ...fields } = parsed.data;
      const fd = new FormData();
      for (const [key, value] of Object.entries(fields)) fd.append(key, value);
      if (imageBase64) fd.append('image', new File([Buffer.from(imageBase64, 'base64')], 'leave.jpg', { type: 'image/jpeg' }));
      const result = await requestLeaveAction(fd);
      if (result.error) return fail(result.error, 409);
      return ok({ requested: true });
    }
    // เบิกเงินของฉัน — เพดาน สิทธิ์ กันส่งซ้อน แจ้งผู้จัดการ และ log อยู่ใน action ของ /my-advance
    case 'my-advance': {
      const av = await getAdvanceAvailability({ organizationId: scope.organizationId, storeId: scope.storeId, userId: scope.userId });
      if (!av.enabled) return ok({ enabled: false } satisfies NativeMyAdvance);
      return ok({
        enabled: true,
        cycle: { kind: av.cycle.kind, start: av.cycle.start, end: av.cycle.end },
        hasProfile: av.hasProfile,
        workedDays: av.workedDays,
        earnedSatang: satang(av.earned),
        weeklyPaidSatang: satang(av.weeklyPaidInCycle),
        availableSatang: satang(av.cap.available),
        cashMaxSatang: satang(av.cashMax),
        cashSessionOpen: av.cashSessionOpen,
        blockedReason: av.cap.blockedReason,
        advances: av.advances.map((a) => ({
          id: a.id,
          status: a.status,
          requestedSatang: satang(a.requestedAmount),
          approvedSatang: a.approvedAmount === null ? null : satang(a.approvedAmount),
          deductedSatang: satang(a.deducted),
          reason: a.reason,
          decisionNote: a.decisionNote,
          payMethod: a.payMethod,
          paidDate: a.paidDate,
          createdDate: a.createdAt.slice(0, 10),
        })),
      } satisfies NativeMyAdvance);
    }
    case 'advance-request': {
      const parsed = advanceRequest.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลคำขอเบิกไม่ถูกต้อง');
      const fd = new FormData();
      fd.append('amount', (parsed.data.amountSatang / 100).toFixed(2));
      fd.append('payMethod', parsed.data.payMethod);
      fd.append('reason', parsed.data.reason);
      const result = await requestSalaryAdvanceAction(fd);
      if (result.error) return fail(result.error, 409);
      await log(scope, 'advanceRequest', 'ส่งคำขอเบิกเงินจากแอป', { amountSatang: parsed.data.amountSatang, payMethod: parsed.data.payMethod });
      return ok({ requested: true });
    }

    // N5 — รหัสสมาชิก (ระดับ + คูปองตามระดับ) และแพ็กซื้อล่วงหน้า
    case 'member-verify': {
      const parsed = z.object({ code: z.string().trim().regex(/^\d{6}$/) }).strict().safeParse(body);
      if (!parsed.success) return fail('รหัสสมาชิกต้องเป็นตัวเลข 6 หลัก');
      const result = await verifyPosMemberCodeAction(parsed.data.code);
      if (result.error || !result.customer || !result.verification) return fail(result.error ?? 'ยืนยันรหัสไม่สำเร็จ', 409);
      const phone = result.customer.phone ?? '';
      const verified: NativeMemberVerification = {
        customer: { id: result.customer.id, name: result.customer.name, phoneHint: phone ? `••••${phone.slice(-4)}` : '' },
        verificationId: result.verification.verificationId,
        expiresAt: result.verification.expiresAt,
        tier: result.verification.tier ? { name: result.verification.tier.name, color: result.verification.tier.color } : null,
        tierCoupons: result.verification.tierCoupons.map((coupon) => ({
          code: coupon.code,
          name: coupon.name,
          remaining: coupon.remaining,
          minSubtotalSatang: satang(coupon.minSubtotal),
          label: coupon.discountType === 'percentage' ? `ลด ${coupon.discountValue}%` : `ลด ฿${coupon.discountValue}`,
        })),
      };
      return ok(verified);
    }
    case 'member-passes': {
      const verificationId = url.searchParams.get('verificationId') ?? '';
      if (!id.safeParse(verificationId).success) return fail('รหัสยืนยันสมาชิกไม่ถูกต้อง');
      const result = await listPosMemberPassesAction(verificationId);
      if (result.error) return fail(result.error, 409);
      const passes: NativeMemberPass[] = result.passes.map((pass) => ({
        id: pass.id,
        planName: pass.planName,
        creditsRemaining: pass.creditsRemaining,
        creditsTotal: pass.creditsTotal,
        expiresAt: pass.expiresAt,
        usableHere: pass.usableHere,
        productIds: pass.productIds,
      }));
      return ok({ passes });
    }
  }
  return fail('ไม่พบรายการที่เรียก', 404);
}
