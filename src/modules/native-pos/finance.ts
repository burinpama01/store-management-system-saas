import { z } from 'zod';
import { createTransactionAction, decideFinanceBackdateAction } from '@/app/(dashboard)/accounting/actions';
import { postPurchaseBillAction, scanPurchaseBillAction, uploadPurchaseImageAction } from '@/app/(dashboard)/costing/purchase-actions';
import { getTransaction, listAccountingCategories, listTransactions } from '@/modules/accounting/repository';
import { isRentExpense, RENT_EXPENSE_DENIED } from '@/modules/accounting/rent';
import { countTransactionImages, getTransactionImageUrls, saveTransactionImage } from '@/modules/accounting/transaction-images';
import { canApproveFinanceBackdate } from '@/modules/accounting/backdate-policy';
import { listFinanceBackdates } from '@/modules/accounting/backdate-requests';
import { isAiEnabled } from '@/modules/ai/gateway';
import { getStoreLocalDate } from '@/modules/attendance/date';
import { getOrganizationBillingState } from '@/modules/billing/billing-service';
import { canUseFeature, DEFAULT_BILLING_STATE } from '@/modules/billing/types';
import { canViewRent } from '@/modules/costing/access-policy';
import { getPurchaseSubmitAccess } from '@/modules/purchasing/access';
import { lineIngredientId, linesFromScan, scanSummary } from '@/modules/purchasing/bill-draft';
import { buildBillMemory, knownSizes } from '@/modules/purchasing/bill-match';
import { listSubmitOptions } from '@/modules/purchasing/repository';
import { INGREDIENT_EXPENSE_CATEGORIES } from '@/modules/purchasing/types';
import { getStore } from '@/modules/stores/repository';
import { logSystemEvent } from '@/modules/system/event-log';
import { satang } from './catalog';
import type { NativeBillScan, NativeFinance, NativeFinanceBillOptions } from './parity-contracts';

/**
 * รายรับรายจ่ายในแอป POS — กติกา สิทธิ์ และการตัดเงินสดใช้ action เดิมของ /accounting และ /purchase-bills
 * - บันทึก: cashflow.record · ดูรายการ: cashflow.view · ค่าเช่าเห็นและบันทึกได้เฉพาะเจ้าของ/แอดมิน
 * - บิลซื้อวัตถุดิบ: เฉพาะสาขาที่เปิดแนบบิลหรือเปิดคลัง (ด่านเดิม getPurchaseSubmitAccess)
 */
export interface NativeFinanceScope { storeId: string; organizationId: string; userId: string; role: string; can: (permission: string) => boolean }
type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (error: string, status = 400): Result => ({ status, body: { error } });

export const FINANCE_ROUTES = {
  finance: 'GET',
  'finance-record': 'POST',
  'finance-backdate-decide': 'POST',
  'finance-photo': 'POST',
  'finance-photos': 'POST',
  'finance-bill-options': 'GET',
  'finance-bill-photo': 'POST',
  'finance-bill-scan': 'POST',
  'finance-bill': 'POST',
} as const;
/** รูปส่งเป็น base64 ใน JSON (ใต้เพดาน 4.5MB ของ Vercel) */
export const MAX_FINANCE_IMAGE_BASE64 = 4_000_000;
export const FINANCE_IMAGE_OPERATIONS = new Set(['finance-photo', 'finance-bill-photo']);

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const image = z.string().min(1).max(MAX_FINANCE_IMAGE_BASE64).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const recordSchema = z.object({
  requestId: z.string().uuid(),
  type: z.enum(['income', 'expense']),
  categoryId: uuid,
  amountSatang: z.number().int().positive().max(1_000_000_000),
  paymentMethod: z.enum(['cash', 'transfer']),
  note: z.string().trim().max(200),
  date: ymd,
  backdateReason: z.string().trim().max(200).optional(),
}).strict();
const photoSchema = z.object({ transactionId: uuid, imageId: z.string().uuid(), imageBase64: image }).strict();
const billSchema = z.object({
  supplierName: z.string().trim().max(120),
  billNo: z.string().trim().max(60),
  billDate: ymd,
  evidenceKind: z.enum(['tax_invoice', 'receipt', 'handwritten']),
  pay: z.enum(['cash', 'transfer', 'unpaid']),
  note: z.string().trim().max(300),
  imageIds: z.array(uuid).max(10),
  lines: z.array(z.object({
    ingredientId: uuid.nullable(),
    categoryId: uuid.nullable(),
    name: z.string().trim().min(1).max(200),
    qty: z.number().positive().max(9_999_999),
    unit: z.string().trim().max(30),
    packSize: z.number().positive().max(999_999),
    amountSatang: z.number().int().min(0).max(1_000_000_000),
  }).strict()).min(1).max(50),
  confirmedWarnings: z.array(z.string().max(500)).max(50),
  // แอปรุ่นเก่าไม่ส่งสามช่องนี้
  discountSatang: z.number().int().min(0).max(1_000_000_000).default(0),
  vatSatang: z.number().int().min(0).max(1_000_000_000).default(0),
  source: z.enum(['manual', 'ai']).default('manual'),
}).strict();

const RECENT_DAYS = 7;
const RECENT_LIMIT = 30;
const isIngredientCategory = (name: string) => INGREDIENT_EXPENSE_CATEGORIES.includes(name.trim());
const round4 = (value: number) => Math.round(value * 10_000) / 10_000;
/** ข้อความตัวเลขจาก AI → ข้อความสตางค์ที่ช่องกรอกของแอปใช้ */
const amountText = (value: string) => (value.trim() && Number.isFinite(Number(value)) ? String(Math.round(Number(value) * 100) / 100) : '');
/** ให้ AI อ่านรูปบิลได้ไหม: เงื่อนไขเดียวกับ scanPurchaseBillAction (แอปใช้ซ่อนปุ่ม เซิร์ฟเวอร์ยังตรวจซ้ำตอนอ่าน) */
async function canScanBill(organizationId: string): Promise<boolean> {
  const billing = (await getOrganizationBillingState(organizationId).catch(() => null)) ?? DEFAULT_BILLING_STATE;
  return canUseFeature(billing, 'aiVision') && isAiEnabled();
}
const daysBefore = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

async function log(scope: NativeFinanceScope, action: string, message: string, context: Record<string, unknown>, level: 'info' | 'warn' = 'info') {
  await logSystemEvent({ level, source: 'native-pos.finance', action, message, organizationId: scope.organizationId, storeId: scope.storeId, actorUserId: scope.userId, context }).catch(() => undefined);
}

export async function nativeFinance(operation: string, body: unknown, scope: NativeFinanceScope): Promise<Result> {
  const canRecord = scope.can('cashflow.record');
  const canView = scope.can('cashflow.view');
  if (!canRecord && !(canView && (operation === 'finance' || operation === 'finance-photos'))) return fail('ไม่มีสิทธิ์บันทึกรายรับรายจ่าย', 403);
  const showRent = canViewRent(scope.role);

  switch (operation) {
    case 'finance': {
      const store = await getStore(scope.storeId);
      if (store.error || !store.data?.timezone) return fail('โหลดข้อมูลร้านไม่สำเร็จ', 502);
      const today = getStoreLocalDate(store.data.timezone);
      const [categories, bills, listed] = await Promise.all([
        listAccountingCategories(scope.storeId),
        getPurchaseSubmitAccess(),
        canView ? listTransactions(scope.storeId, { canViewRent: showRent, dateFrom: daysBefore(today, RECENT_DAYS - 1), dateTo: today, pageSize: RECENT_LIMIT }) : null,
      ]);
      if (categories.error || listed?.error) return fail('โหลดรายรับรายจ่ายไม่สำเร็จ', 502);
      const rows = (listed?.data ?? []).filter((row) => row.type !== 'cash_adjustment');
      const counts = await countTransactionImages(rows.map((row) => row.id));
      const billsRequired = bills.decision.allowed && bills.decision.expenseMode;
      const financeScope = {...scope,canManage:scope.can('cashflow.manage')};
      const requests = await listFinanceBackdates(financeScope);
      const canApproveBackdates=canApproveFinanceBackdate(scope.role,financeScope.canManage);
      return ok({
        today,
        canApproveBackdates,
        backdateError:requests.error,
        backdateRequests:requests.data.map(r=>({id:r.id,type:r.type,categoryName:r.category_name,amountSatang:satang(r.amount),paymentMethod:r.payment_method,note:r.note,date:r.date,reason:r.reason,status:r.status,decisionNote:r.decision_note,cashEffect:r.cash_effect,requesterName:r.requesterName,mine:r.requested_by===scope.userId})),
        canRecord,
        canView,
        photos: counts !== null,
        bills: canRecord && bills.decision.allowed,
        billsRequired,
        categories: (categories.data ?? [])
          .filter((c) => c.type !== 'cash_adjustment')
          .filter((c) => showRent || !isRentExpense({ type: c.type, categoryName: c.name, costType: c.costType }))
          .filter((c) => !(billsRequired && c.type === 'expense' && isIngredientCategory(c.name)))
          .map((c) => ({ id: c.id, name: c.name, type: c.type as 'income' | 'expense' })),
        entries: rows.map((row) => ({
          id: row.id,
          type: row.type as 'income' | 'expense',
          categoryName: row.categoryName,
          amountSatang: satang(row.amount),
          paymentMethod: row.paymentMethod,
          note: row.note ?? null,
          date: row.date,
          photos: counts?.get(row.id) ?? 0,
          mine: row.createdByUserId === scope.userId,
        })),
      } satisfies NativeFinance);
    }

    case 'finance-record': {
      const parsed = recordSchema.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลรายการไม่ถูกต้อง');
      const input = parsed.data;
      const fd = new FormData();
      fd.append('requestId', input.requestId);
      fd.append('type', input.type);
      fd.append('categoryId', input.categoryId);
      fd.append('amount', (input.amountSatang / 100).toFixed(2));
      fd.append('paymentMethod', input.paymentMethod);
      fd.append('note', input.note);
      fd.append('date', input.date);
      if(input.backdateReason) fd.append('backdateReason',input.backdateReason);
      const result = await createTransactionAction({ error: null }, fd);
      if (result.error) return fail(result.error, 409);
      if(result.approvalStatus) return ok({transactionId:input.requestId, approvalStatus:result.approvalStatus});
      // ไม่เก็บยอด/หมวด/หมายเหตุใน log — อาจเป็นค่าเช่าที่ผู้จัดการห้ามเห็น
      await log(scope, 'recordTransaction', `บันทึก${input.type === 'income' ? 'รายรับ' : 'รายจ่าย'}จากแอป`, { transactionId: input.requestId, paymentMethod: input.paymentMethod });
      return ok({ transactionId: input.requestId });
    }

    case 'finance-backdate-decide': {
      const parsed=z.object({id:uuid,decision:z.enum(['approve','reject']),note:z.string().trim().max(200).optional(),cashEffect:z.enum(['current','historical']).optional()}).strict().safeParse(body);
      if(!parsed.success) return fail('ข้อมูลคำขอไม่ถูกต้อง');
      if(!canApproveFinanceBackdate(scope.role,scope.can('cashflow.manage'))) return fail('อนุมัติได้เฉพาะเจ้าของร้านหรือแอดมิน',403);
      const result=await decideFinanceBackdateAction(parsed.data.id,parsed.data.decision,parsed.data.note,parsed.data.cashEffect);
      return result.error ? fail(result.error,409) : ok({done:true});
    }
    case 'finance-photo': {
      const parsed = photoSchema.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลรูปไม่ถูกต้อง');
      const { transactionId, imageId, imageBase64 } = parsed.data;
      // อ่านด้วยสิทธิ์ผู้ใช้: รายการร้านอื่นหรือค่าเช่าที่ไม่มีสิทธิ์เห็น = ไม่พบ
      const transaction = await getTransaction(transactionId, scope.storeId);
      if (transaction.error || !transaction.data || transaction.data.type === 'cash_adjustment') return fail('ไม่พบรายการนี้', 404);
      if (transaction.data.createdByUserId !== scope.userId && !scope.can('cashflow.manage')) return fail('แนบรูปได้เฉพาะรายการที่คุณบันทึก', 403);
      const saved = await saveTransactionImage({ organizationId: scope.organizationId, storeId: scope.storeId, transactionId, imageId, userId: scope.userId, bytes: Buffer.from(imageBase64, 'base64') });
      await log(scope, 'attachTransactionPhoto', saved.ok ? 'แนบรูปใบเสร็จกับรายการบัญชี' : `แนบรูปใบเสร็จไม่สำเร็จ: ${saved.error}`, { transactionId, imageId, ...(saved.ok ? { bytes: saved.bytes } : {}) }, saved.ok ? 'info' : 'warn');
      return saved.ok ? ok({ attached: true }) : fail(saved.error, 409);
    }

    case 'finance-photos': {
      const parsed = z.object({ transactionId: uuid }).strict().safeParse(body);
      if (!parsed.success) return fail('รหัสรายการไม่ถูกต้อง');
      const urls = await getTransactionImageUrls(scope.storeId, parsed.data.transactionId);
      return urls ? ok({ urls }) : fail('โหลดรูปไม่สำเร็จ ลองใหม่อีกครั้ง', 502);
    }

    case 'finance-bill-options': {
      const { decision } = await getPurchaseSubmitAccess();
      if (!decision.allowed) return fail(decision.message, 403);
      const [options, categories, canScan] = await Promise.all([listSubmitOptions(scope.storeId), listAccountingCategories(scope.storeId), canScanBill(scope.organizationId)]);
      if (options.error !== null || categories.error) return fail('โหลดรายชื่อวัตถุดิบไม่สำเร็จ', 502);
      return ok({
        stockOn: decision.stockOn,
        photoOverSatang: decision.expenseMode ? 10_000 : null,
        // ชื่อกับหน่วยเท่านั้น ไม่ส่งราคาทุนให้พนักงาน
        ingredients: options.data.ingredients.map((i) => ({ id: i.id, name: i.name, unit: i.purchaseUnit, usageUnit: i.usageUnit, usagePerPurchase: i.usagePerPurchase, sizes: knownSizes(options.data.remembered, i.id) })),
        categories: (categories.data ?? [])
          .filter((c) => c.type === 'expense' && !isIngredientCategory(c.name) && (showRent || !isRentExpense({ type: c.type, categoryName: c.name, costType: c.costType })))
          .map((c) => ({ id: c.id, name: c.name })),
        canScan,
      } satisfies NativeFinanceBillOptions);
    }

    case 'finance-bill-scan': {
      const parsed = z.object({ imageId: uuid }).strict().safeParse(body);
      if (!parsed.success) return fail('ข้อมูลรูปไม่ถูกต้อง');
      // ด่านสิทธิ์ แพ็กเกจ โควตา และเจ้าของรูปอยู่ใน action เดียวกับเว็บ
      const result = await scanPurchaseBillAction(parsed.data.imageId);
      if (result.error || !result.draft) return fail(result.error ?? 'AI อ่านบิลไม่สำเร็จ กรอกบิลเองได้ตามปกติ', 409);
      const draft = result.draft;
      const [options, categories] = await Promise.all([listSubmitOptions(scope.storeId), listAccountingCategories(scope.storeId)]);
      if (options.error !== null || categories.error) return fail('โหลดรายชื่อวัตถุดิบไม่สำเร็จ', 502);
      const ingredients = new Map(options.data.ingredients.map((i) => [i.id, i]));
      // ค่าเช่าเป็นเรื่องของเจ้าของ: จับคู่ได้ก็ไม่บอกพนักงาน
      const categoryNames = new Map((categories.data ?? [])
        .filter((c) => c.type === 'expense' && !isIngredientCategory(c.name) && (showRent || !isRentExpense({ type: c.type, categoryName: c.name, costType: c.costType })))
        .map((c) => [c.id, c.name]));
      const summary = scanSummary(draft);
      return ok({
        isBill: draft.isBill,
        tone: draft.isBill ? summary.tone : 'error',
        note: draft.isBill ? summary.text : `รูปนี้ไม่ใช่บิลซื้อ (${draft.notBillReason ?? 'ไม่พบยอดเงิน'}) รูปแนบไว้แล้ว กรอกเองได้`,
        supplierName: draft.supplierLabel ?? '',
        billNo: draft.billNo ?? '',
        billDate: draft.billDate,
        evidenceKind: draft.evidenceKind,
        unpaid: draft.paymentHint === 'credit',
        discountSatang: satang(draft.discount),
        vatSatang: satang(draft.vatAmount),
        totalSatang: draft.total === null ? null : satang(draft.total),
        lines: linesFromScan(draft, ingredients, buildBillMemory(options.data.remembered)).map((line) => {
          const ingredientId = lineIngredientId(line);
          const categoryId = line.target.startsWith('c:') && categoryNames.has(line.target.slice(2)) ? line.target.slice(2) : null;
          const name = ingredientId ? ingredients.get(ingredientId)?.name : categoryId ? categoryNames.get(categoryId) : undefined;
          return {
            ingredientId, categoryId, name: name ?? '', rawName: line.rawName, qty: line.qty, unit: line.billUnit, packSize: line.packSize,
            size: line.size ?? '', sizeUnit: line.sizeUnit ?? '', amount: amountText(line.lineTotal), check: !!(line.issue || line.needsConfirm),
          };
        }),
      } satisfies NativeBillScan);
    }

    case 'finance-bill-photo': {
      const parsed = z.object({ imageBase64: image }).strict().safeParse(body);
      if (!parsed.success) return fail('ข้อมูลรูปไม่ถูกต้อง');
      const fd = new FormData();
      fd.append('file', new File([Buffer.from(parsed.data.imageBase64, 'base64')], 'bill.jpg', { type: 'image/jpeg' }));
      const result = await uploadPurchaseImageAction(fd);
      return result.error || !result.imageId ? fail(result.error ?? 'อัปโหลดรูปไม่สำเร็จ', 409) : ok({ imageId: result.imageId });
    }

    case 'finance-bill': {
      const parsed = billSchema.safeParse(body);
      if (!parsed.success) return fail('ข้อมูลบิลไม่ถูกต้อง');
      const bill = parsed.data;
      if (!showRent) {
        const categories = await listAccountingCategories(scope.storeId);
        if (categories.error) return fail('โหลดหมวดรายจ่ายไม่สำเร็จ', 502);
        const byId = new Map((categories.data ?? []).map((c) => [c.id, c]));
        const rent = bill.lines.some((line) => {
          const category = line.categoryId ? byId.get(line.categoryId) : undefined;
          return category && isRentExpense({ type: 'expense', categoryName: category.name, costType: category.costType, note: line.name });
        });
        if (rent) return fail(RENT_EXPENSE_DENIED, 403);
      }
      const lines = bill.lines.map((line) => {
        const packSize = line.ingredientId ? line.packSize : 1;
        const qty = round4(line.qty * packSize);
        const lineTotal = line.amountSatang / 100;
        return { ingredientId: line.ingredientId, expenseCategoryId: line.categoryId, rawName: line.name, qty, unitLabel: null, unitPrice: qty > 0 ? round4(lineTotal / qty) : 0, lineTotal, billQty: line.qty, billUnit: line.unit || null, packSize };
      });
      const total = (bill.lines.reduce((sum, line) => sum + line.amountSatang, 0) - bill.discountSatang + bill.vatSatang) / 100;
      if (total < 0) return fail('ส่วนลดเกินยอดบิล');
      const result = await postPurchaseBillAction({
        supplierId: null, supplierName: bill.supplierName || null, billNo: bill.billNo || null, billDate: bill.billDate, evidenceKind: bill.evidenceKind,
        discount: bill.discountSatang / 100, vatAmount: bill.vatSatang / 100, total, paymentStatus: bill.pay === 'unpaid' ? 'unpaid' : 'paid', paymentMethod: bill.pay === 'unpaid' ? null : bill.pay,
        dueDate: null, note: bill.note || null, source: bill.source, imageIds: bill.imageIds, lines,
      }, bill.confirmedWarnings);
      if (result.error) return fail(result.error, 409);
      if (result.warnings) return ok({ warnings: result.warnings });
      return ok({ status: result.status ?? 'posted' });
    }
  }
  return fail('ไม่พบรายการที่เรียก', 404);
}
