import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  listTables: vi.fn(), openTable: vi.fn(), closeTable: vi.fn(), addItems: vi.fn(), listBills: vi.fn(), settle: vi.fn(), voidItem: vi.fn(),
  verify: vi.fn(), passes: vi.fn(), prep: vi.fn(), reject: vi.fn(),
  onlineList: vi.fn(), onlineAccept: vi.fn(), onlineStatus: vi.fn(), onlinePending: vi.fn(), riders: vi.fn(), codSettle: vi.fn(), codRider: vi.fn(),
  claim: vi.fn(), result: vi.fn(),
  riderJobs: vi.fn(), riderClaim: vi.fn(), riderComplete: vi.fn(), riderFail: vi.fn(), riderQr: vi.fn(), riderCheck: vi.fn(), riderRoute: vi.fn(),
  receipt: vi.fn(), storeTables: vi.fn(), beamOptions: vi.fn(), billing: vi.fn(), memberSwitch: vi.fn(), passAccess: vi.fn(), covered: vi.fn(), onlineEnabled: vi.fn(),
  printMode: vi.fn(), activeQr: vi.fn(), stations: vi.fn(), scope: vi.fn(), order: vi.fn(), products: vi.fn(), log: vi.fn(), pushRegister: vi.fn(), pushDelete: vi.fn(),
  clockIn: vi.fn(), clockOut: vi.fn(), backdate: vi.fn(), decideBackdate: vi.fn(), myView: vi.fn(), getStore: vi.fn(), salesTarget: vi.fn(), logError: vi.fn(), qrPending: vi.fn(),
  floorPlan: vi.fn(), getTable: vi.fn(),
  inventoryOn: vi.fn(), displayApprove: vi.fn(), displayList: vi.fn(), displayRevoke: vi.fn(),
  activeToday: vi.fn(), decide: vi.fn(), cap: vi.fn(), leaveImage: vi.fn(), requestLeave: vi.fn(), cancelLeave: vi.fn(), cancelAdvance: vi.fn(), requestAdvance: vi.fn(), availability: vi.fn(), loadApprovals: vi.fn(), loadMine: vi.fn(), countApprovals: vi.fn(), payroll: vi.fn(),
}));
vi.mock('@/app/(dashboard)/approvals/actions', () => ({ decideApprovalAction: m.decide, getAdvanceCapAction: m.cap, getLeaveImageAction: m.leaveImage }));
vi.mock('@/app/(dashboard)/accounting/actions', () => ({ createTransactionAction: vi.fn() }));
vi.mock('@/app/(dashboard)/costing/purchase-actions', () => ({ postPurchaseBillAction: vi.fn(), uploadPurchaseImageAction: vi.fn() }));
vi.mock('@/modules/purchasing/access', () => ({ getPurchaseSubmitAccess: vi.fn() }));
vi.mock('@/app/(dashboard)/my-leave/actions', () => ({ requestLeaveAction: m.requestLeave, cancelLeaveAction: m.cancelLeave }));
vi.mock('@/app/(dashboard)/my-advance/actions', () => ({ cancelSalaryAdvanceAction: m.cancelAdvance, requestSalaryAdvanceAction: m.requestAdvance }));
vi.mock('@/modules/hr/advanced/salary-advance-service', () => ({ getAdvanceAvailability: m.availability }));
vi.mock('@/modules/approvals/load', () => ({ loadApprovals: m.loadApprovals, loadMyRequests: m.loadMine, countPendingApprovals: m.countApprovals }));
vi.mock('@/modules/hr/advanced/store-payroll', () => ({ getAdvancedPayrollAccess: m.payroll }));
vi.mock('@/modules/customer-display-link/service', () => ({ approveDisplayPairing: m.displayApprove, listSenderDisplayLinks: m.displayList, revokeDisplayLink: m.displayRevoke }));
vi.mock('@/app/pos/actions', () => ({ listTablesForOpenAction: m.listTables, openTableAction: m.openTable, closeTableAction: m.closeTable, addItemsToTableAction: m.addItems, listTableBillsAction: m.listBills, settleWholeTableAction: m.settle, voidTableQrItemAction: m.voidItem, verifyPosMemberCodeAction: m.verify, listPosMemberPassesAction: m.passes }));
vi.mock('@/app/(dashboard)/qr-orders/actions', () => ({ updatePrepStatusAction: m.prep, rejectQrOrderAction: m.reject }));
vi.mock('@/app/(dashboard)/website/orders/actions', () => ({ listOnlineOrdersAction: m.onlineList, acceptOnlineOrderAction: m.onlineAccept, updateOnlineOrderStatusAction: m.onlineStatus, pendingOnlineOrdersAction: m.onlinePending, listRiderCandidatesAction: m.riders, settleCodCashAction: m.codSettle, settleRiderCodCashAction: m.codRider }));
vi.mock('@/app/rider/actions', () => ({ listRiderJobsAction: m.riderJobs, claimRiderJobAction: m.riderClaim, completeRiderJobAction: m.riderComplete, failRiderJobAction: m.riderFail, startRiderCodQrAction: m.riderQr, checkRiderCodQrAction: m.riderCheck, getRiderRouteOrsAction: m.riderRoute }));
vi.mock('@/app/(dashboard)/push-actions', () => ({ registerPushTokenAction: m.pushRegister }));
vi.mock('@/modules/notifications/repository', () => ({ deleteOwnDevicePushToken: m.pushDelete }));
vi.mock('@/app/api/print/direct-claim/route', () => ({ POST: m.claim }));
vi.mock('@/app/api/print/direct-result/route', () => ({ POST: m.result }));
vi.mock('@/modules/stores/repository', () => ({ getReceiptSettings: m.receipt, listStoreTables: m.storeTables, getStore: m.getStore, getTable: m.getTable }));
vi.mock('@/app/(dashboard)/attendance/actions', () => ({ clockInAction: m.clockIn, clockOutAction: m.clockOut, selfBackdatedClockAction: m.backdate, decideBackdateRequestAction: m.decideBackdate }));
vi.mock('@/modules/attendance/my-view', async (original) => ({ ...(await original<typeof import('@/modules/attendance/my-view')>()), loadMyAttendanceView: m.myView }));
vi.mock('@/modules/attendance/repository', async (original) => ({ ...(await original<typeof import('@/modules/attendance/repository')>()), getActiveRecordToday: m.activeToday }));
vi.mock('@/modules/payments/beam-service', () => ({ getBeamPosOptions: m.beamOptions }));
vi.mock('@/modules/billing/billing-service', () => ({ getOrganizationBillingState: m.billing }));
vi.mock('@/modules/billing/types', () => ({ DEFAULT_BILLING_STATE: {}, canUseFeature: (_: unknown, feature: string) => feature !== 'nothing', isExpiringState: () => false }));
vi.mock('@/modules/members/access', () => ({ canUseMemberPrivileges: () => true }));
vi.mock('@/modules/members/repository', () => ({ isMemberCodeEnabled: m.memberSwitch }));
vi.mock('@/modules/prepaid-passes/grace', () => ({ resolveMemberPassAccess: m.passAccess }));
vi.mock('@/modules/prepaid-passes/repository', () => ({ getPassCoveredOptions: m.covered }));
vi.mock('@/modules/online-orders/repository', () => ({ isOnlineOrderingEnabled: m.onlineEnabled }));
vi.mock('@/modules/printing/direct-print-repository', () => ({ getStorePrintMode: m.printMode }));
vi.mock('@/modules/qr-ordering/repository', () => ({ listActiveQrOrders: m.activeQr, filterQrOrdersForStations: (orders: Array<{ items: Array<{ kitchenStationId?: string }> }>, ids: string[]) => orders.filter(order => order.items.some(item => item.kitchenStationId && ids.includes(item.kitchenStationId))) }));
vi.mock('@/modules/qr-ordering/pending-qr-orders', () => ({ listPendingQrOrders: m.qrPending }));
vi.mock('@/modules/qr-ordering/kitchen-stations', () => ({ listKitchenStations: m.stations, resolveKitchenStationScope: m.scope }));
vi.mock('@/modules/pos/order-repository', () => ({ getOrder: m.order }));
vi.mock('@/modules/catalog/repository', () => ({ listProducts: m.products }));
vi.mock('@/modules/system/event-log', () => ({ logSystemEvent: m.log, logActionError: m.logError }));
vi.mock('@/modules/floor-plan/repository', () => ({ getPublishedFloorPlan: m.floorPlan }));
vi.mock('@/modules/hr/advanced/sales-target', () => ({ loadSalesTarget: m.salesTarget }));

vi.mock('@/modules/inventory/repository', () => ({ isInventoryEnabled: m.inventoryOn }));
vi.mock('@/modules/accounting/backdate-requests',()=>({listFinanceBackdates:async()=>({data:[],error:null}),requestFinanceBackdate:async()=>({error:null,status:'pending'}),decideFinanceBackdate:async()=>({error:null})}));
import { applyPassLines, nativeParity, parityBodyLimit, receiptHeader } from '@/modules/native-pos/parity';

const storeId = '10000000-0000-4000-8000-000000000001';
const tableId = '20000000-0000-4000-8000-000000000002';
const orderId = '30000000-0000-4000-8000-000000000003';
const passId = '40000000-0000-4000-8000-000000000004';
const productId = '50000000-0000-4000-8000-000000000005';
const optionId = '60000000-0000-4000-8000-000000000006';
const allow = new Set(['pos.use', 'orders.manage_qr']);
const scope = { storeId, organizationId: 'org', userId: 'user', role: 'cashier', can: (p: string) => allow.has(p) };
const call = (operation: string, method = 'GET', body?: unknown, query = '', s = scope) => nativeParity(operation, method, new URL(`https://example.test/${query}`), body, s);
const bill = { tableId, tableNumber: 'A1', qrOrders: [{ id: orderId, orderNumber: 'Q1', prepStatus: 'preparing', total: 120, items: [{ id: 'i1', productName: 'ข้าว', modifiers: [], quantity: 1, totalPrice: 120 }] }], tickets: [], qrTotal: 120, ticketTotal: 0, grandTotal: 120 };

beforeEach(() => {
  vi.clearAllMocks();
  m.log.mockResolvedValue(undefined);
  m.billing.mockResolvedValue({});
  m.receipt.mockResolvedValue({ data: { promptpayId: '0812345678', autoPrintStationTickets: true, paperWidth: '80mm' }, error: null });
  m.beamOptions.mockResolvedValue({ beamEnabled: false, hidePromptPayQr: false });
  m.listBills.mockResolvedValue({ bills: [bill], error: null });
});

describe('native parity operations', () => {
  it('rejects unknown method and missing POS permission before any action', async () => {
    expect((await call('tables', 'POST'))?.status).toBe(405);
    expect((await call('tables', 'GET', undefined, '', { ...scope, can: () => false }))?.status).toBe(403);
    expect(m.listTables).not.toHaveBeenCalled();
    expect(await call('not-parity')).toBeNull();
  });

  it('reads only the published floor plan for the active POS scope', async () => {
    expect((await call('floor-plan', 'GET', undefined, '', { ...scope, can: () => false }))?.status).toBe(403);
    expect((await call('floor-plan', 'POST'))?.status).toBe(405);
    expect(m.floorPlan).not.toHaveBeenCalled();
    const snapshot = { storeId, plan: { floors: [] }, revision: 0, publishedAt: null };
    m.floorPlan.mockResolvedValue(snapshot);
    expect(await call('floor-plan')).toEqual({ status: 200, body: snapshot });
    expect(m.floorPlan).toHaveBeenCalledWith(storeId);
  });

  it('validates quick print method, document, selected order, and POS permission without mutations', async () => {
    expect((await call('table-quick-print', 'GET'))?.status).toBe(405);
    expect((await call('table-quick-print', 'POST', { tableId, kind: 'prebill', dots: 384 }, '', { ...scope, can: () => false }))?.status).toBe(403);
    expect((await call('table-quick-print', 'POST', { tableId, kind: 'paid', dots: 384 }))?.status).toBe(400);
    expect((await call('table-quick-print', 'POST', { tableId, kind: 'kitchen-copy', dots: 384 }))?.status).toBe(400);
    expect((await call('table-quick-print', 'POST', { tableId, kind: 'prebill', dots: 384, orderId }))?.status).toBe(400);
    expect(m.getTable).not.toHaveBeenCalled();
    expect(m.openTable).not.toHaveBeenCalled();
    expect(m.settle).not.toHaveBeenCalled();
    expect(m.addItems).not.toHaveBeenCalled();
    expect(m.claim).not.toHaveBeenCalled();
  });

  it('builds a PromptPay QR only when the store has a PromptPay id and Beam does not hide it', async () => {
    const result = await call('promptpay-qr', 'POST', { totalSatang: 15500 });
    expect(result?.status).toBe(200);
    expect((result?.body as { qr: { imageUri: string; totalSatang: number } }).qr).toMatchObject({ totalSatang: 15500 });
    expect((result?.body as { qr: { imageUri: string } }).qr.imageUri.startsWith('data:image/png;base64,')).toBe(true);
    m.beamOptions.mockResolvedValue({ beamEnabled: true, hidePromptPayQr: true });
    expect((await call('promptpay-qr', 'POST', { totalSatang: 15500 }))?.status).toBe(409);
    expect((await call('promptpay-qr', 'POST', { totalSatang: 50 }))?.status).toBe(400);
  });

  it('settles a table only when the total still matches what the cashier saw', async () => {
    expect((await call('table-settle', 'POST', { tableId, method: 'cash', expectedTotalSatang: 10000, receivedSatang: 20000 }))?.status).toBe(409);
    expect(m.settle).not.toHaveBeenCalled();
    expect((await call('table-settle', 'POST', { tableId, method: 'cash', expectedTotalSatang: 12000, receivedSatang: 10000 }))?.status).toBe(400);
    m.settle.mockResolvedValue({ error: null, settledCount: 1, total: 120, closed: true });
    const ok = await call('table-settle', 'POST', { tableId, method: 'qr_promptpay', expectedTotalSatang: 12000 });
    expect(ok).toMatchObject({ status: 200, body: { settledCount: 1, totalSatang: 12000, closed: true } });
    expect(m.settle).toHaveBeenCalledWith(tableId, 'qr_promptpay', { qrPaymentVerified: true });
  });

  it('reports orders the kitchen has not accepted so the app blocks payment', async () => {
    m.listBills.mockResolvedValue({ bills: [{ ...bill, qrOrders: [{ ...bill.qrOrders[0], prepStatus: 'new' }] }], error: null });
    const result = await call('table-bills');
    expect((result?.body as { bills: Array<{ waitingKitchen: number; grandTotalSatang: number }> }).bills[0]).toMatchObject({ waitingKitchen: 1, grandTotalSatang: 12000 });
  });

  it('sends table items with an idempotency key derived from the app operation id', async () => {
    m.addItems.mockResolvedValue({ orderId, orderNumber: 'Q2', error: null });
    const operationId = '70000000-0000-4000-8000-000000000007';
    const result = await call('table-add', 'POST', { tableId, operationId, lines: [{ productId, variantId: null, optionIds: [optionId], quantity: 2, note: ' หวานน้อย ' }] });
    expect(result).toMatchObject({ status: 200, body: { orderId, orderNumber: 'Q2' } });
    expect(m.addItems).toHaveBeenCalledWith(tableId, [{ productId, modifierOptionIds: [optionId], quantity: 2, note: 'หวานน้อย' }], `native-${operationId}`);
  });

  it('hides kitchen queue without permission and filters by assigned station', async () => {
    expect((await call('kitchen-orders', 'GET', undefined, '', { ...scope, can: (p: string) => p === 'pos.use' }))?.status).toBe(403);
    m.activeQr.mockResolvedValue({ data: [
      { id: 'a', orderNumber: '1', prepStatus: 'new', createdAt: 'x', items: [{ id: 'l1', productName: 'ชา', modifiers: [], quantity: 1, kitchenStationId: 'bar' }] },
      { id: 'b', orderNumber: '2', prepStatus: 'new', createdAt: 'x', items: [{ id: 'l2', productName: 'ข้าว', modifiers: [], quantity: 1, kitchenStationId: 'hot' }] },
      { id: 'c', orderNumber: '3', prepStatus: 'new', createdAt: 'x', tableBill: true, items: [] },
    ], error: null });
    m.scope.mockResolvedValue({ canSeeAll: false, stationIds: ['bar'] });
    const result = await call('kitchen-orders');
    expect((result?.body as { orders: Array<{ id: string }>; canChangeWholeOrder: boolean })).toMatchObject({ orders: [{ id: 'a' }], canChangeWholeOrder: false });
  });

  it('splits station tickets with the shared routing and skips non-direct stores', async () => {
    m.printMode.mockResolvedValue('direct');
    m.order.mockResolvedValue({ data: { id: orderId, storeId, organizationId: 'org', orderNumber: 'Q9', tableNumber: 'A1', items: [
      { productId, productName: 'ชา', variantName: 'เย็น', modifiers: [{ option: { name: 'หวานน้อย' } }], quantity: 2, note: '' },
      { productId: 'other', productName: 'ขนม', modifiers: [], quantity: 1 },
    ] }, error: null });
    m.stations.mockResolvedValue({ data: [{ id: '80000000-0000-4000-8000-000000000008', name: 'บาร์', isActive: true, printerId: 'p1' }], error: null });
    m.products.mockResolvedValue({ data: [{ id: productId, kitchenStationId: '80000000-0000-4000-8000-000000000008' }], error: null });
    const result = await call('kitchen-tickets', 'POST', { orderId });
    expect(result?.status).toBe(200);
    expect(result?.body).toMatchObject({ mode: 'direct', dots: 576, unrouted: 1, tickets: [{ stationName: 'บาร์', orderNumber: 'Q9', tableLabel: 'A1', sourceKey: `station_ticket:${orderId}:80000000-0000-4000-8000-000000000008`, items: [{ name: 'ชา', detail: 'เย็น · หวานน้อย', quantity: 2 }] }] });
    m.printMode.mockResolvedValue('hub');
    expect((await call('kitchen-tickets', 'POST', { orderId }))?.body).toMatchObject({ mode: 'hub', tickets: [] });
    m.order.mockResolvedValue({ data: { id: orderId, storeId: 'other', organizationId: 'org', items: [] }, error: null });
    m.printMode.mockResolvedValue('direct');
    expect((await call('kitchen-tickets', 'POST', { orderId }))?.status).toBe(404);
  });

  it('marks accepted-but-unclosed Beam orders so the app retries accept first', async () => {
    m.onlineList.mockResolvedValue({ orders: [
      { id: 'o1', orderCode: 'A', status: 'accepted', statusLabel: '', fulfillment: 'delivery', paymentMethod: 'beam', orderId: 'b', billClosed: false, items: [], total: 100, codCashPending: null },
      { id: 'o2', orderCode: 'B', status: 'out_for_delivery', statusLabel: '', fulfillment: 'delivery', paymentMethod: 'cod', orderId: 'c', billClosed: false, items: [], total: 200, codCashPending: 200 },
      { id: 'o3', orderCode: 'C', status: 'expired', statusLabel: '', fulfillment: 'pickup', paymentMethod: 'beam', orderId: null, billClosed: false, items: [], total: 1, codCashPending: null },
    ], error: null });
    m.onlinePending.mockResolvedValue({ orders: [], cashHeld: [{ id: 'o2', orderCode: 'B', riderUserId: null, riderName: 'ต้น', amount: 200 }], error: null });
    const result = await call('online-orders');
    const body = result?.body as { orders: Array<{ id: string; next: string[]; codCashPendingSatang: number | null }>; cashHeld: Array<{ amountSatang: number }> };
    expect(body.orders.map(order => order.id)).toEqual(['o1', 'o2']);
    expect(body.orders[0].next).toEqual(['accepted']);
    expect(body.orders[1]).toMatchObject({ next: ['completed', 'delivery_failed'], codCashPendingSatang: 20000 });
    expect(body.cashHeld[0].amountSatang).toBe(20000);
  });

  it('requires online-order permission for online and COD operations', async () => {
    const posOnly = { ...scope, can: (p: string) => p === 'pos.use' };
    for (const [operation, method, body] of [['online-orders', 'GET', undefined], ['online-riders', 'GET', undefined], ['online-status', 'POST', { id: orderId, to: 'preparing' }], ['cod-settle', 'POST', { id: orderId }]] as const) expect((await call(operation, method, body, '', posOnly))?.status).toBe(403);
    expect(m.onlineList).not.toHaveBeenCalled(); expect(m.riders).not.toHaveBeenCalled(); expect(m.codSettle).not.toHaveBeenCalled();
  });

  it('rider operations need only pos.use and convert money to satang', async () => {
    const posOnly = { ...scope, can: (p: string) => p === 'pos.use' };
    const job = { id: orderId, orderCode: 'D1', status: 'out_for_delivery', statusLabel: 'กำลังไปส่ง', customerName: 'ก้อย', customerPhone: '0812345678', address: 'บ้าน', addressNote: null, note: null, dest: { lat: 1, lng: 2 }, navUrl: 'https://www.google.com/maps/dir/?api=1&destination=1,2', items: ['1× ข้าว'], total: 125.5, paymentMethod: 'cod', cashHeld: 125.5, riderPayAmount: 12.55, mine: true };
    m.riderJobs.mockResolvedValue({ available: [{ ...job, mine: false, cashHeld: null, riderPayAmount: null }], mine: [job], shop: null, error: null });
    const body = (await call('rider-jobs', 'GET', undefined, '', posOnly))?.body as { available: Array<{ mine: boolean; cashHeldSatang: number | null }>; mine: Array<Record<string, unknown>> };
    expect(body.mine[0]).toMatchObject({ code: 'D1', totalSatang: 12550, cashHeldSatang: 12550, riderPaySatang: 1255, navUrl: job.navUrl, mine: true });
    expect(body.mine[0]).toMatchObject({ dest: { lat: 1, lng: 2 } });
    expect(body.available[0]).toMatchObject({ mine: false, cashHeldSatang: null });
    m.riderClaim.mockResolvedValue({ ok: false, error: 'มีคนรับงานนี้ไปแล้ว' });
    expect(await call('rider-claim', 'POST', { id: orderId }, '', posOnly)).toMatchObject({ status: 409 });
    m.riderComplete.mockResolvedValue({ ok: true, error: null });
    expect((await call('rider-complete', 'POST', { id: orderId, codMethod: 'cash' }, '', posOnly))?.status).toBe(200);
    expect(m.riderComplete).toHaveBeenCalledWith(orderId, 'cash');
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'riderComplete', context: { onlineOrderId: orderId, codMethod: 'cash' } }));
    expect(m.log).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'riderClaim' })); // claim ล้ม = ไม่ log
  });

  it('parity-config turns on the rider screen for pos.use staff without online-order management', async () => {
    m.storeTables.mockResolvedValue({ data: [] }); m.stations.mockResolvedValue({ data: [] }); m.memberSwitch.mockResolvedValue(false); m.onlineEnabled.mockResolvedValue(true);
    const posOnly = { ...scope, can: (p: string) => p === 'pos.use' };
    expect((await call('parity-config', 'GET', undefined, '', posOnly))?.body).toMatchObject({ online: false, rider: true });
    m.onlineEnabled.mockResolvedValue(false);
    expect((await call('parity-config'))?.body).toMatchObject({ online: false, rider: false });
  });

  it('display-pair binds the display code to this store/user/device and logs it; errors come back as 400', async () => {
    m.displayApprove.mockResolvedValue({ ok: true, linkId: 'link-1', label: 'คอมพิวเตอร์ Windows' });
    const result = await call('display-pair', 'POST', { code: 'abc def', deviceId: 'device-123456' });
    expect(result).toEqual({ status: 200, body: { ok: true, id: 'link-1' } });
    expect(m.displayApprove).toHaveBeenCalledWith({ code: 'abc def', senderDeviceId: 'device-123456', userId: 'user', storeId, organizationId: 'org' });
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'display-link.approved', storeId, actorUserId: 'user' }));
    m.displayApprove.mockResolvedValue({ ok: false, error: 'ไม่พบรหัสนี้' });
    expect(await call('display-pair', 'POST', { code: 'ZZZZZZ', deviceId: 'device-123456' })).toEqual({ status: 400, body: { error: 'ไม่พบรหัสนี้' } });
    expect((await call('display-pair', 'GET'))?.status).toBe(405);
    expect((await call('display-pair', 'POST', {}, '', { ...scope, can: () => false }))?.status).toBe(403);
  });

  it('display-links lists only this device links in this store; display-unlink is scoped to the store', async () => {
    m.displayList.mockResolvedValue([{ id: 'link-1', label: null, topic: 'cd-x', status: 'paired', pairedAt: null, lastSeenAt: null }]);
    const listed = await call('display-links', 'POST', { deviceId: 'device-123456' });
    expect(listed?.status).toBe(200);
    expect((listed?.body as { links: unknown[] }).links).toHaveLength(1);
    expect(m.displayList).toHaveBeenCalledWith({ storeId, senderDeviceId: 'device-123456' });
    m.displayList.mockRejectedValue(new Error('db down'));
    expect((await call('display-links', 'POST', { deviceId: 'device-123456' }))?.status).toBe(500);

    m.displayRevoke.mockResolvedValue(true);
    expect((await call('display-unlink', 'POST', { id: 'link-1' }))?.status).toBe(200);
    expect(m.displayRevoke).toHaveBeenCalledWith({ linkId: 'link-1', storeId, userId: 'user' });
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'display-link.revoked' }));
    m.displayRevoke.mockResolvedValue(false);
    expect((await call('display-unlink', 'POST', { id: 'other-store-link' }))?.status).toBe(404);
  });

  it('qr-pending counts non-buffet QR orders for the in-app long alert (kitchen staff without pos.use too)', async () => {
    const order = (n: string, buffet: boolean) => ({ id: n, orderNumber: n, tableNumber: 'A1', createdAt: '', buffet, items: [] });
    m.qrPending.mockResolvedValue([order('Q1', false), order('B1', true), ...['Q2', 'Q3', 'Q4', 'Q5', 'Q6'].map(n => order(n, false))]);
    const kitchenOnly = { ...scope, role: 'kitchen', can: (p: string) => p === 'orders.manage_qr' };
    const result = await call('qr-pending', 'GET', undefined, '', kitchenOnly);
    expect(result).toMatchObject({ status: 200, body: { waiting: 6, codes: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'] } });
    expect(m.qrPending).toHaveBeenCalledWith({ storeId, userId: 'user', role: 'kitchen' });
    expect((await call('qr-pending', 'GET', undefined, '', { ...scope, can: (p: string) => p === 'pos.use' }))?.status).toBe(403);
    expect((await call('qr-pending', 'POST'))?.status).toBe(405);
  });

  it('parity-config เปิดหน้าสต็อก: พนักงานเมื่อสาขาเปิดคลัง ผู้จัดการขึ้นไปเห็นก่อนเพื่อจัดรอบนับ', async () => {
    m.storeTables.mockResolvedValue({ data: [], error: null }); m.stations.mockResolvedValue({ data: [], error: null }); m.onlineEnabled.mockResolvedValue(false); m.memberSwitch.mockResolvedValue(false);
    const stock = async (role: string, can: string[]) => ((await call('parity-config', 'GET', undefined, '', { ...scope, role, can: (p: string) => can.includes(p) }))?.body as { stock: boolean }).stock;
    m.inventoryOn.mockResolvedValue(false);
    expect([await stock('staff', ['pos.use']), await stock('cashier', ['pos.use']), await stock('manager', ['pos.use']), await stock('owner', ['pos.use'])]).toEqual([false, false, true, true]);
    m.inventoryOn.mockResolvedValue(true);
    expect([await stock('staff', ['pos.use']), await stock('cashier', ['pos.use'])]).toEqual([true, true]);
    m.inventoryOn.mockRejectedValue(new Error('down')); expect(await stock('cashier', ['pos.use'])).toBe(false);
  });
  it('คำสั่งสต็อกผ่านด่านของตัวเอง ไม่ต้องมี pos.use และเรียกผิด method ไม่ได้', async () => {
    expect((await call('stock-count', 'GET'))?.status).toBe(405);
    expect((await call('stock', 'GET', undefined, '', { ...scope, can: () => false }))?.body).toEqual({ error: 'ไม่มีสิทธิ์ดูสต็อก' });
  });

  it('parity-config enables the QR alert only for stores with active tables and QR order permission', async () => {
    m.stations.mockResolvedValue({ data: [] }); m.memberSwitch.mockResolvedValue(false); m.onlineEnabled.mockResolvedValue(false);
    m.storeTables.mockResolvedValue({ data: [{ isActive: true }] });
    expect((await call('parity-config'))?.body).toMatchObject({ tables: true, qrAlert: true });
    expect((await call('parity-config', 'GET', undefined, '', { ...scope, can: (p: string) => p === 'pos.use' }))?.body).toMatchObject({ qrAlert: false });
    m.storeTables.mockResolvedValue({ data: [{ isActive: false }] });
    expect((await call('parity-config'))?.body).toMatchObject({ tables: false, qrAlert: false });
  });

  it('rider operations validate bodies before calling actions', async () => {
    expect((await call('rider-complete', 'POST', { id: orderId, codMethod: 'beam' }))?.status).toBe(400);
    expect((await call('rider-fail', 'POST', { id: orderId, reason: '  ' }))?.status).toBe(400);
    expect((await call('rider-cod-check', 'POST', { id: orderId, gatewayPaymentId: 'x' }))?.status).toBe(400);
    expect((await call('rider-claim', 'POST', { id: 'not-uuid' }))?.status).toBe(400);
    expect((await call('rider-jobs', 'GET', undefined, '', { ...scope, can: () => false }))?.status).toBe(403);
    expect(m.riderComplete).not.toHaveBeenCalled(); expect(m.riderFail).not.toHaveBeenCalled(); expect(m.riderCheck).not.toHaveBeenCalled(); expect(m.riderClaim).not.toHaveBeenCalled(); expect(m.riderJobs).not.toHaveBeenCalled();
  });

  it('rider Beam QR returns an image and amount in satang', async () => {
    m.riderQr.mockResolvedValue({ qr: { gatewayPaymentId: passId, amount: 99.5, status: 'PENDING', qrPayload: '000201010212', qrImageBase64: null, expiresAt: null }, error: null });
    const body = (await call('rider-cod-qr', 'POST', { id: orderId }))?.body as { qr: { totalSatang: number; imageUri: string } };
    expect(body.qr.totalSatang).toBe(9950);
    expect(body.qr.imageUri.startsWith('data:image/png;base64,')).toBe(true);
    m.riderCheck.mockResolvedValue({ status: 'PAID', done: true, error: null });
    expect((await call('rider-cod-check', 'POST', { id: orderId, gatewayPaymentId: passId }))?.body).toEqual({ status: 'PAID', done: true, error: null });
  });

  it('validates print claim and result bodies before forwarding', async () => {
    expect((await call('kitchen-claim', 'POST', { sourceKey: 'x', extra: 1 }))?.status).toBe(400);
    expect((await call('kitchen-result', 'POST', { sourceKey: 'x', outcome: 'maybe' }))?.status).toBe(400);
    expect((await call('kitchen-result', 'POST', { sourceKey: 'x', outcome: 'printed', manualRetry: true }))?.status).toBe(400);
    expect(m.claim).not.toHaveBeenCalled(); expect(m.result).not.toHaveBeenCalled();
  });

  it('accepts only a 6 digit member code', async () => {
    for (const code of ['12345', '12a456', '1234567']) expect((await call('member-verify', 'POST', { code }))?.status).toBe(400);
    expect(m.verify).not.toHaveBeenCalled();
  });

  it('refuses Beam as a COD collection method from the app', async () => {
    expect((await call('online-status', 'POST', { id: orderId, to: 'completed', codMethod: 'beam' }))?.status).toBe(400);
    expect(m.onlineStatus).not.toHaveBeenCalled();
  });

  it('masks the member phone and converts tier coupon money to satang', async () => {
    m.verify.mockResolvedValue({ customer: { id: 'c1', name: 'ก้อย', phone: '0812345678' }, verification: { verificationId: passId, expiresAt: 'x', crossBranch: false, tier: { name: 'Gold', color: '#c90', rank: 2 }, tierCoupons: [{ code: 'GOLD', name: 'ลดสมาชิก', remaining: 2, discountType: 'percentage', discountValue: 10, minSubtotal: 100 }] }, error: null });
    const result = await call('member-verify', 'POST', { code: '123456' });
    expect(result?.body).toMatchObject({ customer: { id: 'c1', phoneHint: '••••5678' }, tier: { name: 'Gold' }, tierCoupons: [{ code: 'GOLD', minSubtotalSatang: 10000, label: 'ลด 10%' }] });
    expect(JSON.stringify(result?.body)).not.toContain('0812345678');
  });
});

describe('applyPassLines', () => {
  const cart = { storeId, items: [
    { key: 'k1', productId, productName: 'ลาเต้', categoryId: 'c', variant: { id: 'v-large', name: 'ใหญ่', priceAdjustment: 10 }, modifiers: [{ modifierGroupId: 'g', modifierGroupName: 'g', option: { id: optionId, name: 'เพิ่มช็อต', priceAdjustment: 15 } }], quantity: 2, unitPrice: 85, totalPrice: 170, note: '' },
    { key: 'k2', productId: 'x', productName: 'ขนม', categoryId: 'c', variant: null, modifiers: [], quantity: 1, unitPrice: 40, totalPrice: 40, note: '' },
  ], subtotal: 210, discount: 0, total: 210 };

  it('keeps the cart unchanged when no line uses a pass', async () => {
    expect(await applyPassLines(cart, [{}, {}], storeId)).toBe(cart);
  });

  it('prices pass lines at the uncovered option difference, like the web order core', async () => {
    m.covered.mockResolvedValue({ data: { variantIds: ['v-large'], optionIds: [] }, error: null });
    const result = await applyPassLines(cart, [{ passId }, {}], storeId);
    expect(result.items[0]).toMatchObject({ prepaidPassId: passId, unitPrice: 15, totalPrice: 30 });
    expect(result.items[1]).toBe(cart.items[1]);
    expect(result.total).toBe(70);
  });

  it('fails closed on a malformed pass id or a covered-options error', async () => {
    await expect(applyPassLines(cart, [{ passId: 'bad' }, {}], storeId)).rejects.toThrow('แพ็กไม่ถูกต้อง');
    m.covered.mockResolvedValue({ data: null, error: 'แพ็กหมดอายุ' });
    await expect(applyPassLines(cart, [{ passId }, {}], storeId)).rejects.toThrow('แพ็กหมดอายุ');
  });
});

describe('receiptHeader (หัว/ท้ายใบเสร็จของแอป เหมือนเว็บ)', () => {
  const base = { storeName: 'ร้านชาดี', showTaxId: false } as Parameters<typeof receiptHeader>[0];
  it('ส่งโลโก้ ชื่อร้าน ที่อยู่ โทร ข้อความหัว/ท้าย ตามลำดับเว็บ', () => {
    expect(receiptHeader({ ...base, logoUrl: 'https://x.supabase.co/storage/v1/object/public/a/logo.png', address: ' 12 ถนนสุขุมวิท ', phone: '0812345678', taxId: '0105555', headerText: 'ยินดีต้อนรับ', footerText: 'แล้วพบกันใหม่' }))
      .toEqual({ storeName: 'ร้านชาดี', logoUrl: 'https://x.supabase.co/storage/v1/object/public/a/logo.png', lines: ['12 ถนนสุขุมวิท', 'โทร: 0812345678', 'ยินดีต้อนรับ'], footerText: 'แล้วพบกันใหม่' });
  });
  it('แสดงเลขภาษีเมื่อร้านเปิดเท่านั้น และไม่ส่งโลโก้ที่ไม่ใช่ https', () => {
    const header = receiptHeader({ ...base, showTaxId: true, taxId: '0105555', logoUrl: 'http://insecure/logo.png' });
    expect(header.lines).toEqual(['เลขผู้เสียภาษี: 0105555']);
    expect(header.logoUrl).toBeNull();
    expect(receiptHeader({ ...base, storeName: ' ' }).storeName).toBe('StoreOS');
  });
});

describe('native iOS push token', () => {
  const token = 'fcm_token:' + 'a'.repeat(40);
  it('registers an iOS token for any signed-in staff, even without pos.use', async () => {
    m.pushRegister.mockResolvedValue({ ok: true });
    const kitchenOnly = { ...scope, can: () => false };
    const result = await call('push-register', 'POST', { token, platform: 'ios' }, '', kitchenOnly);
    expect(result?.status).toBe(200);
    expect(m.pushRegister).toHaveBeenCalledWith({ token, platform: 'ios' });
  });
  it('rejects malformed tokens and unknown platforms', async () => {
    expect((await call('push-register', 'POST', { token: 'bad token!', platform: 'ios' }))?.status).toBe(400);
    expect((await call('push-register', 'POST', { token, platform: 'web' }))?.status).toBe(400);
    expect((await call('push-register', 'POST', { token }))?.status).toBe(400);
    expect(m.pushRegister).not.toHaveBeenCalled();
  });
  it('registers an Android token as android (notification block, not the web-shell data-only alert)', async () => {
    m.pushRegister.mockResolvedValue({ ok: true });
    expect((await call('push-register', 'POST', { token, platform: 'android' }))?.status).toBe(200);
    expect(m.pushRegister).toHaveBeenCalledWith({ token, platform: 'android' });
  });
  it('logs an Android logout with its platform', async () => {
    m.pushDelete.mockResolvedValue({ ok: true, deleted: 1, error: null });
    await call('push-unregister', 'POST', { token, platform: 'android' });
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'pushUnregister', context: { platform: 'android' } }));
  });
  it('reports a failed registration', async () => {
    m.pushRegister.mockResolvedValue({ ok: false });
    expect((await call('push-register', 'POST', { token, platform: 'ios' }))?.status).toBe(502);
  });
  it('unregisters the token on logout and logs it', async () => {
    m.pushDelete.mockResolvedValue({ ok: true, deleted: 1, error: null });
    const result = await call('push-unregister', 'POST', { token, platform: 'ios' });
    expect(result?.body).toEqual({ unregistered: true });
    expect(m.pushDelete).toHaveBeenCalledWith(token, 'user');
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'pushUnregister' }));
  });
  it('does not report success for a token that belongs to someone else', async () => {
    m.pushDelete.mockResolvedValue({ ok: true, deleted: 0, error: null });
    expect((await call('push-unregister', 'POST', { token, platform: 'ios' }))?.body).toEqual({ unregistered: false });
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'pushUnregister', level: 'warn' }));
  });
});

describe('native rider drive mode route (ORS)', () => {
  const posOnly = { ...scope, can: (p: string) => p === 'pos.use' };
  const route = { distanceM: 1200, durationS: 300, polyline: '_p~iF~ps|U_ulLnnqC', steps: [{ instruction: 'เลี้ยวซ้ายเข้า ถนนสุขุมวิท', maneuver: 'turn-left', distanceM: 200, end: { lat: 1, lng: 2 } }] };
  it('returns the ORS route for my job with GPS origin', async () => {
    m.riderRoute.mockResolvedValue({ route, error: null });
    const result = await call('rider-route', 'POST', { id: orderId, origin: { lat: 13.7, lng: 100.5 } }, '', posOnly);
    expect(result).toMatchObject({ status: 200, body: { route } });
    expect(m.riderRoute).toHaveBeenCalledWith(orderId, { lat: 13.7, lng: 100.5 });
  });
  it('allows a null origin (no GPS) and rejects out-of-range coordinates', async () => {
    m.riderRoute.mockResolvedValue({ route: null, error: 'ไม่รู้ตำแหน่งเริ่มต้น — เปิด GPS' });
    expect(await call('rider-route', 'POST', { id: orderId, origin: null }, '', posOnly)).toMatchObject({ status: 409, body: { error: 'ไม่รู้ตำแหน่งเริ่มต้น — เปิด GPS' } });
    expect((await call('rider-route', 'POST', { id: orderId, origin: { lat: 91, lng: 0 } }, '', posOnly))?.status).toBe(400);
    expect(m.riderRoute).toHaveBeenCalledTimes(1);
  });
});

describe('attendance (ลงเวลาในแอป)', () => {
  const clockOnly = { ...scope, can: (p: string) => p === 'attendance.clock' };
  const fdEntries = (fd: FormData) => Object.fromEntries(Array.from(fd.entries()));

  it('ใช้สิทธิ์ attendance.clock แทน pos.use', async () => {
    m.getStore.mockResolvedValue({ data: { timezone: 'Asia/Bangkok' }, error: null });
    m.myView.mockResolvedValue({ today: '2026-12-16' });
    expect((await call('attendance', 'GET', undefined, '', clockOnly))?.status).toBe(200);
    expect(m.myView).toHaveBeenCalledWith({ userId: 'user', organizationId: 'org', storeId, timezone: 'Asia/Bangkok' });
    expect((await call('attendance', 'GET'))?.status).toBe(403);
    expect((await call('attendance-clock', 'POST', { action: 'in', location: null }))?.status).toBe(403);
    expect(m.clockIn).not.toHaveBeenCalled();
  });

  it('ส่งพิกัดให้ clockInAction เหมือนฟอร์มเว็บ และคืน 409 พร้อมข้อความเมื่อ action ปฏิเสธ', async () => {
    m.clockIn.mockResolvedValue({ error: null });
    const res = await call('attendance-clock', 'POST', { action: 'in', location: { lat: 13.7563, lng: 100.5018, accuracy: 12 } }, '', clockOnly);
    expect(res?.status).toBe(200);
    expect(fdEntries(m.clockIn.mock.calls[0][0])).toEqual({ lat: '13.7563', lng: '100.5018', accuracy: '12', locationLabel: '13.75630,100.50180' });
    m.clockOut.mockResolvedValue({ error: 'กรุณาปิดรอบเงินสดก่อนออกงาน' });
    expect(await call('attendance-clock', 'POST', { action: 'out', location: null }, '', clockOnly)).toMatchObject({ status: 409, body: { error: 'กรุณาปิดรอบเงินสดก่อนออกงาน', code: 'cash_session_open' } });
    expect(fdEntries(m.clockOut.mock.calls[0][0])).toEqual({});
    expect((await call('attendance-clock', 'POST', { action: 'in', location: { lat: 91, lng: 0, accuracy: null } }, '', clockOnly))?.status).toBe(400);
  });

  it('ขอลงเวลาย้อนหลัง: ลืมออกส่งแค่เวลาออก, ทั้งวันต้องมีวันที่+เวลาเข้า', async () => {
    m.backdate.mockResolvedValue({ error: null });
    const recordId = '90000000-0000-4000-8000-000000000009';
    expect((await call('attendance-backdate', 'POST', { recordId, date: null, clockInAt: null, clockOutAt: '2026-12-15T18:00', note: '' }, '', clockOnly))?.status).toBe(200);
    expect(fdEntries(m.backdate.mock.calls[0][0])).toEqual({ recordId, clockOutAt: '2026-12-15T18:00' });
    expect((await call('attendance-backdate', 'POST', { recordId: null, date: '2026-12-14', clockInAt: null, clockOutAt: '2026-12-14T18:00', note: '' }, '', clockOnly))?.status).toBe(400);
    expect((await call('attendance-backdate', 'POST', { recordId: null, date: '2026-12-14', clockInAt: '2026-12-14T09:00', clockOutAt: '2026-12-14 18:00', note: '' }, '', clockOnly))?.status).toBe(400);
    expect((await call('attendance-backdate', 'POST', { recordId: null, date: '2026-12-14', clockInAt: '2026-12-14T09:00', clockOutAt: '2026-12-14T18:00', note: 'ลืมมือถือ' }, '', clockOnly))?.status).toBe(200);
    expect(fdEntries(m.backdate.mock.calls[1][0])).toEqual({ date: '2026-12-14', clockInAt: '2026-12-14T09:00', clockOutAt: '2026-12-14T18:00', note: 'ลืมมือถือ' });
    m.decideBackdate.mockResolvedValue({ error: null });
    expect((await call('attendance-backdate-cancel', 'POST', { id: recordId }, '', clockOnly))?.status).toBe(200);
    expect(m.decideBackdate).toHaveBeenCalledWith(recordId, 'cancel');
  });
});

describe('รออนุมัติ + ขอลา (ในแอป)', () => {
  const requestId = '90000000-0000-4000-8000-000000000009';
  const clockOnly = { ...scope, can: (p: string) => p === 'attendance.clock' };
  const manager = { ...scope, can: (p: string) => p === 'attendance.manage' };
  const item = { kind: 'advance', id: requestId, userId: 'secret-user', employeeName: 'น้องเอ', state: 'pending', title: 'เบิกเงิน', highlight: '฿500', subtitle: 'เงินสด', fields: [], decisionNote: null, createdAt: 'x', decidedAt: null, isOwn: false, amount: 500, payMethod: 'cash' };
  beforeEach(() => {
    m.getStore.mockResolvedValue({ data: { timezone: 'Asia/Bangkok' }, error: null });
    m.payroll.mockResolvedValue({ entitled: true, settings: { switches: { salaryAdvance: true } } });
  });

  it('เฉพาะ attendance.manage เห็นและอนุมัติได้ — พนักงาน/แคชเชียร์ได้ 403 ทุกคำสั่ง', async () => {
    for (const s of [clockOnly, scope]) {
      expect((await call('approvals', 'GET', undefined, '', s))?.status).toBe(403);
      expect((await call('approvals-count', 'GET', undefined, '', s))?.status).toBe(403);
      expect((await call('approval-decide', 'POST', { kind: 'leave', id: requestId, decision: 'approve' }, '', s))?.status).toBe(403);
      expect((await call('approval-advance-cap', 'POST', { id: requestId }, '', s))?.status).toBe(403);
      expect((await call('approval-leave-image', 'POST', { id: requestId }, '', s))?.status).toBe(403);
    }
    expect(m.decide).not.toHaveBeenCalled();
    expect(m.leaveImage).not.toHaveBeenCalled();
    expect(m.countApprovals).not.toHaveBeenCalled();
  });

  it('รายการของสาขานี้ในมุมของผู้ใช้คนนี้ แปลงเงินเป็นสตางค์ ไม่ส่งรหัสผู้ใช้ออกไป', async () => {
    m.loadApprovals.mockResolvedValue({ pending: [item], done: [], errors: [] });
    const res = await call('approvals', 'GET', undefined, '', manager);
    expect(m.loadApprovals).toHaveBeenCalledWith({ organizationId: 'org', storeId, timezone: 'Asia/Bangkok', viewerUserId: 'user', advancesEnabled: true });
    expect(res?.body).toMatchObject({ kinds: ['backdate', 'advance', 'leave'], pending: [{ amountSatang: 50000, payMethod: 'cash' }] });
    expect(JSON.stringify(res?.body)).not.toContain('secret-user');
    m.countApprovals.mockResolvedValue(3);
    expect((await call('approvals-count', 'GET', undefined, '', manager))?.body).toEqual({ pending: 3 });
  });

  it('อนุมัติผ่าน action เดิมของเว็บ และส่งข้อความปฏิเสธกลับ (เช่น อนุมัติของตัวเอง)', async () => {
    m.decide.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: 'อนุมัติคำขอเบิกเงินของตัวเองไม่ได้' });
    expect((await call('approval-decide', 'POST', { kind: 'leave', id: requestId, decision: 'reject', note: ' คนไม่พอ ' }, '', manager))?.status).toBe(200);
    expect(m.decide).toHaveBeenCalledWith('leave', requestId, 'reject', 'คนไม่พอ');
    expect(await call('approval-decide', 'POST', { kind: 'advance', id: requestId, decision: 'approve' }, '', manager)).toMatchObject({ status: 409, body: { error: 'อนุมัติคำขอเบิกเงินของตัวเองไม่ได้' } });
    expect((await call('approval-decide', 'POST', { kind: 'leave', id: requestId, decision: 'cancel' }, '', manager))?.status).toBe(400);
  });

  it('ขอลา: ส่งฟอร์มเดียวกับเว็บ รูปเป็น base64 → ไฟล์', async () => {
    m.requestLeave.mockResolvedValue({ error: null });
    const input = { leaveType: 'sick', dateFrom: '2026-12-30', dateTo: '2027-01-02', reason: ' เป็นไข้ ', imageBase64: null as string | null };
    expect((await call('leave-request', 'POST', input, '', clockOnly))?.status).toBe(200);
    expect(Object.fromEntries((m.requestLeave.mock.calls[0][0] as FormData).entries())).toEqual({ leaveType: 'sick', dateFrom: '2026-12-30', dateTo: '2027-01-02', reason: 'เป็นไข้' });
    expect((await call('leave-request', 'POST', { ...input, imageBase64: Buffer.from('jpeg-bytes').toString('base64') }, '', clockOnly))?.status).toBe(200);
    const file = (m.requestLeave.mock.calls[1][0] as FormData).get('image') as File;
    expect(await file.text()).toBe('jpeg-bytes');
    expect((await call('leave-request', 'POST', { ...input, imageBase64: 'not base64!' }, '', clockOnly))?.status).toBe(400);
    expect((await call('leave-request', 'POST', input, '', manager))?.status).toBe(403);
    expect(m.requestLeave).toHaveBeenCalledTimes(2);
  });

  it('ขยายขนาดข้อมูลเฉพาะคำสั่งขอลา', () => {
    expect(parityBodyLimit('leave-request')).toBeGreaterThan(4_000_000);
    expect(parityBodyLimit('leave-request')).toBeLessThan(4_500_000);
    expect(parityBodyLimit('approval-decide')).toBe(64_000);
  });

  it('คำขอของฉัน + ยกเลิกไปที่ตัวยกเลิกของแต่ละเรื่อง', async () => {
    m.loadMine.mockResolvedValue([item]);
    expect((await call('my-requests', 'GET', undefined, '', clockOnly))?.body).toMatchObject({ today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), requests: [{ id: requestId }], workingSince: null });
    // กะที่ยังเปิดอยู่ = ส่งเวลาเข้างานตามเวลาร้านให้แอปเตือน
    m.activeToday.mockResolvedValue({ clockInAt: '2026-12-24T01:58:00.000Z' });
    expect((await call('my-requests', 'GET', undefined, '', clockOnly))?.body).toMatchObject({ workingSince: '08:58' });
    expect(m.activeToday).toHaveBeenLastCalledWith(clockOnly.userId, clockOnly.organizationId, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    for (const fn of [m.cancelLeave, m.cancelAdvance, m.decideBackdate]) fn.mockResolvedValue({ error: null });
    for (const kind of ['leave', 'advance', 'backdate']) expect((await call('my-request-cancel', 'POST', { kind, id: requestId }, '', clockOnly))?.status).toBe(200);
    expect(m.cancelLeave).toHaveBeenCalledWith(requestId);
    expect(m.cancelAdvance).toHaveBeenCalledWith(requestId);
    expect(m.decideBackdate).toHaveBeenCalledWith(requestId, 'cancel');
  });
});

describe('เบิกเงินของฉัน', () => {
  const clock = { ...scope, can: (p: string) => p === 'attendance.clock' };
  const av = {
    enabled: true, today: '2026-12-27', cycle: { kind: 'monthly', start: '2026-12-01', end: '2026-12-31' }, employeeName: 'น้องเอ', hasProfile: true, workedDays: 20, earned: 9000.5, weeklyPaidInCycle: 0,
    cap: { available: 4000.25, blockedReason: null, overLimit: false }, cashOnHand: 98765.43, cashMax: 1000, cashSessionOpen: true,
    advances: [{ userId: 'secret-user', status: 'pending', requestedAmount: 500, approvedAmount: null, reason: null, decisionNote: null, payMethod: 'cash', paidDate: null, createdAt: '2026-12-26T03:00:00Z', deducted: 0 }],
  };
  const requestId = '99999999-9999-4999-8999-999999999999';

  it('อ่านยอดของผู้ใช้ที่ล็อกอินในสาขานี้เท่านั้น ไม่ส่งเงินสดเต็มในลิ้นชักหรือรหัสผู้ใช้', async () => {
    m.availability.mockResolvedValue({ ...av, advances: [{ ...av.advances[0], id: requestId }] });
    const res = await call('my-advance', 'GET', undefined, '?userId=someone-else', clock);
    expect(m.availability).toHaveBeenCalledWith({ organizationId: clock.organizationId, storeId: clock.storeId, userId: clock.userId });
    expect(res?.body).toMatchObject({ enabled: true, earnedSatang: 900050, availableSatang: 400025, cashMaxSatang: 100000, advances: [{ id: requestId, requestedSatang: 50000, approvedSatang: null, createdDate: '2026-12-26' }] });
    expect(JSON.stringify(res?.body)).not.toMatch(/98765|9876543|secret-user/);
  });
  it('ร้านที่ไม่เปิดให้เบิก: ไม่ส่งยอดใด ๆ และไม่มีเมนูในแอป', async () => {
    m.availability.mockResolvedValue({ ...av, enabled: false });
    expect((await call('my-advance', 'GET', undefined, '', clock))?.body).toEqual({ enabled: false });
    const worker = { ...scope, can: (p: string) => p === 'pos.use' || p === 'attendance.clock' };
    for (const [access, expected] of [[{ entitled: true, settings: { switches: { salaryAdvance: true } } }, true], [{ entitled: false, settings: { switches: { salaryAdvance: true } } }, false], [{ entitled: true, settings: { switches: { salaryAdvance: false } } }, false]] as const) {
      m.payroll.mockResolvedValue(access);
      expect((await call('parity-config', 'GET', undefined, '', worker))?.body).toMatchObject({ advance: expected });
    }
    m.payroll.mockResolvedValue({ entitled: true, settings: { switches: { salaryAdvance: true } } });
    expect((await call('parity-config', 'GET', undefined, '', { ...scope, can: (p: string) => p === 'pos.use' }))?.body).toMatchObject({ advance: false });
    m.payroll.mockRejectedValueOnce(new Error('db'));
    expect(await call('parity-config', 'GET', undefined, '', worker)).toMatchObject({ status: 200, body: { advance: false } });
  });
  it('ส่งคำขอผ่าน action เดิมของเว็บ และส่งเหตุผลที่ถูกปฏิเสธกลับ', async () => {
    m.requestAdvance.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: 'เกินเพดาน' });
    const input = { amountSatang: 50025, payMethod: 'cash', reason: ' ค่ารถ ' };
    expect((await call('advance-request', 'POST', input, '', clock))?.status).toBe(200);
    expect(Object.fromEntries((m.requestAdvance.mock.calls[0][0] as FormData).entries())).toEqual({ amount: '500.25', payMethod: 'cash', reason: 'ค่ารถ' });
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'advanceRequest', storeId: clock.storeId, actorUserId: clock.userId }));
    expect((await call('advance-request', 'GET', undefined, '', clock))?.status).toBe(405);
    expect(await call('advance-request', 'POST', input, '', clock)).toMatchObject({ status: 409, body: { error: 'เกินเพดาน' } });
  });
  it('ปฏิเสธข้อมูลผิดรูปแบบและคนที่ไม่มีสิทธิ์ลงเวลา', async () => {
    m.requestAdvance.mockClear(); m.availability.mockClear();
    const input = { amountSatang: 50000, payMethod: 'transfer', reason: '' };
    for (const bad of [{ ...input, amountSatang: 0 }, { ...input, amountSatang: 1.5 }, { ...input, payMethod: 'beam' }, { ...input, userId: 'someone-else' }]) expect((await call('advance-request', 'POST', bad, '', clock))?.status).toBe(400);
    const noClock = { ...scope, can: (p: string) => p === 'attendance.manage' };
    expect((await call('advance-request', 'POST', input, '', noClock))?.status).toBe(403);
    expect((await call('my-advance', 'GET', undefined, '', noClock))?.status).toBe(403);
    expect(m.requestAdvance).not.toHaveBeenCalled(); expect(m.availability).not.toHaveBeenCalled();
  });
});

describe('sales-target (แถบยอดขายได้โบนัส)', () => {
  it('ส่งผลเดียวกับเว็บสำหรับร้านนี้', async () => {
    m.salesTarget.mockResolvedValue({ enabled: true, sales: 4200, currentBonus: 50, nextTier: { minSales: 5000, amount: 100 }, remaining: 800 });
    const res = await call('sales-target');
    expect(res?.status).toBe(200);
    expect(res?.body).toMatchObject({ enabled: true, sales: 4200, remaining: 800 });
    expect(m.salesTarget).toHaveBeenCalledWith('org', storeId);
  });
  it('ร้านไม่เปิด = enabled:false', async () => {
    m.salesTarget.mockResolvedValue({ enabled: false });
    expect((await call('sales-target'))?.body).toEqual({ enabled: false });
  });
  it('error = ซ่อนแถบ (enabled:false) และบันทึก log ไม่ทำให้หน้าขายพัง', async () => {
    m.salesTarget.mockRejectedValue(new Error('db down'));
    const res = await call('sales-target');
    expect(res).toMatchObject({ status: 200, body: { enabled: false } });
    expect(m.logError).toHaveBeenCalled();
  });
  it('ต้องมี pos.use และรับแค่ GET', async () => {
    const none = { ...scope, can: () => false };
    expect((await call('sales-target', 'GET', undefined, '', none))?.status).toBe(403);
    expect((await call('sales-target', 'POST'))?.status).not.toBe(200);
  });
  it('parity-config ส่ง attendanceHome สำหรับพนักงานหน้างานที่ลงเวลาได้', async () => {
    m.storeTables.mockResolvedValue({ data: [] }); m.stations.mockResolvedValue({ data: [] }); m.memberSwitch.mockResolvedValue(false); m.onlineEnabled.mockResolvedValue(false);
    const staff = { ...scope, role: 'staff', can: (p: string) => p === 'attendance.clock' || p === 'pos.use' };
    expect((await call('parity-config', 'GET', undefined, '', staff))?.body).toMatchObject({ attendance: true, attendanceHome: true });
    const owner = { ...staff, role: 'owner' };
    expect((await call('parity-config', 'GET', undefined, '', owner))?.body).toMatchObject({ attendance: true, attendanceHome: false });
  });
});

describe('parity-config คำเตือนแพ็กเกจ', () => {
  it('ส่ง billingNotice และ canManageBilling ให้แอปเลือกข้อความ', async () => {
    m.storeTables.mockResolvedValue({ data: [] }); m.stations.mockResolvedValue({ data: [] }); m.memberSwitch.mockResolvedValue(false); m.onlineEnabled.mockResolvedValue(false);
    m.billing.mockResolvedValue({ plan: 'standard', status: 'past_due', currentPeriodEnd: '2027-01-01T00:00:00Z' });
    expect((await call('parity-config'))?.body).toMatchObject({ billingNotice: { kind: 'past_due', daysLeft: null }, canManageBilling: false });
    const owner = { ...scope, role: 'owner', can: (p: string) => p === 'billing.manage' || allow.has(p) };
    m.billing.mockResolvedValue({ plan: 'standard', status: 'active', currentPeriodEnd: '2099-01-01T00:00:00Z' });
    expect((await call('parity-config', 'GET', undefined, '', owner))?.body).toMatchObject({ billingNotice: null, canManageBilling: true });
  });
  it('ส่งรุ่นแอป iOS ล่าสุดให้แอปชวนอัปเดต (ลิงก์ App Store ของแอปนี้)', async () => {
    m.storeTables.mockResolvedValue({ data: [] }); m.stations.mockResolvedValue({ data: [] }); m.memberSwitch.mockResolvedValue(false); m.onlineEnabled.mockResolvedValue(false);
    m.billing.mockResolvedValue({ plan: 'standard', status: 'active', currentPeriodEnd: '2099-01-01T00:00:00Z' });
    const update = ((await call('parity-config'))?.body as { appUpdate: { latestBuild: number; minBuild: number; url: string } }).appUpdate;
    expect(update.url).toBe('https://apps.apple.com/app/id6819038725');
    expect(Number.isInteger(update.latestBuild) && update.latestBuild >= update.minBuild).toBe(true);
  });
  it('ส่งรุ่นแอป Android (APK ผ่านเว็บ) แยกจาก iOS', async () => {
    m.storeTables.mockResolvedValue({ data: [] }); m.stations.mockResolvedValue({ data: [] }); m.memberSwitch.mockResolvedValue(false); m.onlineEnabled.mockResolvedValue(false);
    m.billing.mockResolvedValue({ plan: 'standard', status: 'active', currentPeriodEnd: '2099-01-01T00:00:00Z' });
    const update = ((await call('parity-config'))?.body as { appUpdateAndroid: { latestBuild: number; minBuild: number; url: string } }).appUpdateAndroid;
    expect(update.url).toBe('https://store-os-manage.vercel.app/download/android-pos');
    expect(Number.isInteger(update.latestBuild) && update.latestBuild >= update.minBuild).toBe(true);
  });
});

describe('nativeDisplaySlides (จอลูกค้าในแอป)', () => {
  it('resolves web paths and keeps https only', async () => {
    const { nativeDisplaySlides } = await import('@/modules/native-pos/parity');
    const slides = [
      { id: 'a', mediaType: 'image' as const, url: '/uploads/a.jpg', fit: 'cover' as const },
      { id: 'b', mediaType: 'image' as const, url: 'http://evil/b.jpg', fit: 'cover' as const },
      { id: 'c', mediaType: 'image' as const, url: 'javascript:alert(1)', fit: 'cover' as const },
      { id: 'd', mediaType: 'video' as const, url: 'https://cdn.example/d.mp4', fit: 'contain' as const },
    ];
    expect(nativeDisplaySlides(slides, 'https://storeos.example')).toEqual([
      { id: 'a', mediaType: 'image', url: 'https://storeos.example/uploads/a.jpg', fit: 'cover' },
      { id: 'd', mediaType: 'video', url: 'https://cdn.example/d.mp4', fit: 'contain' },
    ]);
  });
});

describe('รายรับรายจ่าย (ด่านของ parity)', () => {
  it('เมนูขึ้นเฉพาะคนที่มีสิทธิ์บัญชี และขยายขนาดคำขอเฉพาะตอนส่งรูป', async () => {
    m.payroll.mockResolvedValue({ entitled: false, settings: { switches: {} } });
    for (const [permission, expected] of [['cashflow.record', true], ['cashflow.view', true], ['attendance.clock', false]] as const)
      expect((await call('parity-config', 'GET', undefined, '', { ...scope, can: (p: string) => p === 'pos.use' || p === permission }))?.body).toMatchObject({ finance: expected });
    expect(parityBodyLimit('finance-record')).toBe(64_000);
    for (const op of ['finance-photo', 'finance-bill-photo']) { expect(parityBodyLimit(op)).toBeGreaterThan(4_000_000); expect(parityBodyLimit(op)).toBeLessThan(4_500_000); }
    expect((await call('finance-record', 'GET'))?.status).toBe(405);
    expect((await call('finance', 'GET'))?.status).toBe(403);
  });
});
