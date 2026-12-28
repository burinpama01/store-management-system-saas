import { createHash } from 'node:crypto';
import QRCode from 'qrcode';
import { listTableBillsAction } from '@/app/pos/actions';
import { readBillingStateStrict } from '@/modules/billing/billing-service';
import { canUseFeature } from '@/modules/billing/types';
import { getReceiptSettings, getStore, getTable } from '@/modules/stores/repository';
import { buildTableQrUrl } from '@/modules/qr-ordering/printed-qr';
import { buildReceiptLines } from '@/modules/printing/receipt-lines';
import { buildTableBillReceipt } from '@/modules/printing/table-bill-receipt';
import { buildTableQrReceiptData } from '@/modules/printing/table-qr-slip';
import { buildTableKitchenCopyReceipt } from '@/modules/printing/table-quick-print-kitchen';
import { readQuickPrintPromptPayId } from '@/modules/printing/table-quick-print-policy';
import type { ReceiptData } from '@/modules/printing/types';
import { getReceiptQrMetrics } from '@/modules/printing/receipt-qr';
import { tableDisplayName } from '@/shared/utils/table-name';
import type { NativeQuickPrintLine, NativeTableQuickPrintInput, NativeTableQuickPrintSnapshot } from './parity-contracts';

type Scope = { storeId: string; organizationId: string; userId: string; role: string; can: (permission: string) => boolean };
type Result = { body: unknown; status: number };
const ok = (body: unknown): Result => ({ body, status: 200 });
const fail = (status: number, error: string): Result => ({ body: { error }, status });

/** QR image remains compulsory on paper; a failed image load must not yield a blank QR slip. */
async function nativeLines(data: ReceiptData): Promise<NativeQuickPrintLine[]> {
  const { lines } = buildReceiptLines(data);
  return Promise.all(lines.map(async line => {
    const { qrPayload, imageUrl, imageKind, qrAmount: _qrAmount, ...text } = line;
    if (qrPayload) {
      if (qrPayload.length > 2000) throw new Error('ข้อมูล QR ใหญ่เกินขอบเขต');
      const { drawDots } = getReceiptQrMetrics(qrPayload, data.paperWidth);
      const qrImageUri = await QRCode.toDataURL(qrPayload, { errorCorrectionLevel: 'M', width: drawDots, margin: 4 });
      return { ...text, qrImageUri, qrDots: drawDots };
    }
    // Optional logo only — do not render arbitrary footer/payment QR alongside prebill.
    return { ...text, ...(imageKind === 'logo' && imageUrl && /^https:\/\//i.test(imageUrl) ? { logoUrl: imageUrl } : {}) };
  }));
}

/** Read only: re-read the same authoritative snapshot before any bytes are sent. */
export async function nativeTableQuickPrint(
  input: NativeTableQuickPrintInput,
  scope: Scope,
  origin: string,
): Promise<Result> {
  if (!scope.can('pos.use')) return fail(403, 'ไม่มีสิทธิ์ใช้งาน POS');
  const [storeResult, tableResult] = await Promise.all([getStore(scope.storeId), getTable(input.tableId, scope.storeId)]);
  if (storeResult.error || tableResult.error) return fail(502, 'ตรวจข้อมูลโต๊ะไม่สำเร็จ');
  const store = storeResult.data; const table = tableResult.data;
  if (!store || store.id !== scope.storeId || store.organizationId !== scope.organizationId || !store.isActive ||
      !table || table.id !== input.tableId || table.storeId !== scope.storeId || table.organizationId !== scope.organizationId || !table.isActive) {
    return fail(404, 'ไม่พบโต๊ะในร้านนี้');
  }
  const width = input.dots === 384 ? '58mm' : '80mm';
  const label = tableDisplayName(table);
  const session = { id: table.currentSessionId ?? null, started: table.sessionStartedAt ?? null, expires: table.sessionExpiresAt ?? null };
  let data: ReceiptData;
  let source: unknown = null;
  if (input.kind === 'table-qr') {
    const now = Date.now();
    const billing = await readBillingStateStrict(scope.organizationId);
    if (!billing) return fail(502, 'ตรวจแพ็กเกจ QR สั่งอาหารไม่สำเร็จ');
    if (!store.qrOrderingEnabled || !table.qrEnabled || !canUseFeature(billing, 'qrOrdering')) return fail(409, 'ร้านหรือโต๊ะนี้ไม่ได้เปิด QR สั่งอาหาร');
    if (!session.started || !Number.isFinite(Date.parse(session.started)) || Date.parse(session.started) > now ||
        (session.expires && (!Number.isFinite(Date.parse(session.expires)) || Date.parse(session.expires) <= now)) ||
        (store.qrOrderingMode === 'session_printed' && !session.id)) {
      return fail(409, 'โต๊ะไม่มีรอบที่ยังเปิดอยู่ กรุณาโหลดใหม่ก่อนพิมพ์ QR');
    }
    const qrPayload = buildTableQrUrl({ baseUrl: origin, storeSlug: store.slug, tableId: table.id, qrMode: store.qrOrderingMode, sessionId: session.id });
    // URL สำหรับ QR ของร้านเดิมเท่านั้น; ไม่เปิด/ต่อเวลา/สร้าง session ใหม่
    data = { ...buildTableQrReceiptData({ storeName: store.name, tableLabel: label, qrPayload, validUntil: session.expires, paperWidth: width, logoUrl: store.logoUrl }), isReprint: true };
  } else {
    if (input.kind === 'kitchen-copy' && !scope.can('orders.manage_qr')) return fail(403, 'ไม่มีสิทธิ์พิมพ์สำเนาครัว');
    const result = await listTableBillsAction();
    if (result.error) return fail(502, 'อ่านยอดโต๊ะล่าสุดไม่สำเร็จ');
    const bill = result.bills.find(candidate => candidate.tableId === table.id);
    if (!bill) return fail(404, 'โต๊ะนี้ไม่มีบิลค้าง กรุณาโหลดใหม่');
    if (input.kind === 'prebill') {
      const settings = await getReceiptSettings(scope.storeId);
      if (settings.error) return fail(502, 'โหลดตั้งค่าใบเสร็จไม่สำเร็จ');
      // ไม่เปิด QR พร้อมเพย์ถ้า Beam-only / อ่าน policy ไม่สำเร็จ — ยังพิมพ์ใบตรวจรายการได้
      const promptpay = await readQuickPrintPromptPayId(scope.storeId, scope.organizationId, settings.data?.promptpayId);
      data = {
        ...buildTableBillReceipt(bill, settings.data ?? null, store.name, { status: 'unpaid' }, !promptpay),
        paperWidth: width, printCopies: 1, payments: [], paymentStatus: 'unpaid',
        promptpayId: promptpay ?? undefined, showQrPayment: Boolean(promptpay) && bill.grandTotal > 0,
        footerImageUrl: undefined,
      };
      source = { orders: bill.qrOrders.map(order => ({ id: order.id, items: order.items.map(item => item.id) })), tickets: bill.tickets.map(ticket => ticket.id) };
    } else {
      if (!input.orderId) return fail(400, 'เลือกออเดอร์ก่อนพิมพ์สำเนาครัว');
      const copy = await buildTableKitchenCopyReceipt(scope, bill, input.orderId, store.name, width);
      if (!copy.ok) return fail(copy.status, copy.error);
      data = copy.data;
      source = input.orderId;
    }
  }
  // การเปลี่ยนรายการแม้ยอดเท่าเดิม / การเปิดรอบใหม่ / policy เปลี่ยน → ปฏิเสธสำเนาที่เตรียมไว้
  const { printedAt: _printedAt, ...stableData } = data;
  const fingerprint = createHash('sha256').update(JSON.stringify({ storeId: scope.storeId, tableId: table.id, kind: input.kind, session, source, data: stableData })).digest('hex');
  if (input.expectedFingerprint) {
    return fingerprint === input.expectedFingerprint ? ok({ valid: true }) : fail(409, 'ข้อมูลโต๊ะเปลี่ยนแล้ว กรุณาโหลดเอกสารใหม่ก่อนพิมพ์');
  }
  const snapshot: NativeTableQuickPrintSnapshot = {
    tableId: table.id, tableLabel: label, kind: input.kind, dots: input.dots, fingerprint,
    ...(input.orderId ? { orderId: input.orderId } : {}),
    lines: await nativeLines(data),
  };
  return ok(snapshot);
}
