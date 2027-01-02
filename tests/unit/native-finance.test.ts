import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  create: vi.fn(), decide: vi.fn(), backdates: vi.fn(), post: vi.fn(), upload: vi.fn(), get: vi.fn(), cats: vi.fn(), list: vi.fn(), count: vi.fn(), urls: vi.fn(), save: vi.fn(), access: vi.fn(), options: vi.fn(), log: vi.fn(), scan: vi.fn(), feature: vi.fn(), ai: vi.fn(),
}));
vi.mock('@/app/(dashboard)/accounting/actions', () => ({ createTransactionAction: m.create, decideFinanceBackdateAction: m.decide }));
vi.mock('@/app/(dashboard)/costing/purchase-actions', () => ({ postPurchaseBillAction: m.post, scanPurchaseBillAction: m.scan, uploadPurchaseImageAction: m.upload }));
vi.mock('@/modules/ai/gateway', () => ({ isAiEnabled: m.ai }));
vi.mock('@/modules/billing/billing-service', () => ({ getOrganizationBillingState: async () => null }));
vi.mock('@/modules/billing/types', () => ({ canUseFeature: m.feature, DEFAULT_BILLING_STATE: {} }));
vi.mock('@/modules/accounting/repository', () => ({ getTransaction: m.get, listAccountingCategories: m.cats, listTransactions: m.list }));
vi.mock('@/modules/accounting/backdate-requests', () => ({listFinanceBackdates:m.backdates}));
vi.mock('@/modules/accounting/transaction-images', () => ({ countTransactionImages: m.count, getTransactionImageUrls: m.urls, saveTransactionImage: m.save }));
vi.mock('@/modules/purchasing/access', () => ({ getPurchaseSubmitAccess: m.access }));
vi.mock('@/modules/purchasing/repository', () => ({ listSubmitOptions: m.options }));
vi.mock('@/modules/stores/repository', () => ({ getStore: async () => ({ data: { timezone: 'Asia/Bangkok' }, error: null }) }));
vi.mock('@/modules/system/event-log', () => ({ logSystemEvent: m.log }));
import { nativeFinance } from '@/modules/native-pos/finance';

const id = (n: number) => `${n}0000000-0000-4000-8000-000000000000`;
const scope = (role = 'cashier', can: string[] = ['cashflow.record', 'cashflow.view']) => ({ storeId: id(1), organizationId: 'org', userId: 'me', role, can: (p: string) => can.includes(p) });
const cats = [{ id: id(2), name: 'ค่าน้ำแข็ง', type: 'expense', costType: null }, { id: id(3), name: 'สถานที่', type: 'expense', costType: 'rent' }, { id: id(4), name: 'วัตถุดิบ', type: 'expense', costType: null }, { id: id(5), name: 'ขายของเก่า', type: 'income', costType: null }];
const record = { requestId: id(9), type: 'expense', categoryId: id(2), amountSatang: 12050, paymentMethod: 'cash', note: 'น้ำแข็ง', date: '2026-12-27' };
const milk = { ingredients: [{ id: id(6), name: 'นม', purchaseUnit: 'ลิตร', usageUnit: 'มล.', usagePerPurchase: 1000, purchasePrice: 987 }], remembered: [{ supplierName: 'แม็คโคร', rawName: 'นมจืด', ingredientId: id(6), categoryId: null, packSize: 2, billUnit: 'ขวด 2 ลิตร' }] };
const billsOn = { decision: { allowed: true, expenseMode: true, stockOn: false } };
beforeEach(() => {
  vi.resetAllMocks(); m.backdates.mockResolvedValue({data:[],error:null}); m.log.mockResolvedValue(undefined); m.cats.mockResolvedValue({ data: cats, error: null }); m.count.mockResolvedValue(new Map([[id(6), 2]]));
  m.feature.mockReturnValue(false); m.ai.mockReturnValue(false);
  m.access.mockResolvedValue({ decision: { allowed: false, message: 'ยังไม่เปิดแนบบิล' } });
  m.list.mockResolvedValue({ data: [{ id: id(6), type: 'expense', categoryName: 'ค่าน้ำแข็ง', amount: 120.5, paymentMethod: 'cash', date: '2026-12-27', createdByUserId: 'me' }, { id: id(7), type: 'cash_adjustment', categoryName: 'ปรับ', amount: 1, paymentMethod: 'cash', date: '2026-12-27', createdByUserId: 'x' }], error: null });
});

describe('รายรับรายจ่ายในแอป POS', () => {
  it('ไม่มีสิทธิ์บันทึก = ทำอะไรไม่ได้; ดูอย่างเดียว = ดูได้แต่บันทึกไม่ได้', async () => {
    for (const op of ['finance', 'finance-record', 'finance-photo', 'finance-photos', 'finance-bill']) expect((await nativeFinance(op, record, scope('cashier', []))).status).toBe(403);
    const viewer = scope('cashier', ['cashflow.view']);
    expect(await nativeFinance('finance', undefined, viewer)).toMatchObject({ status: 200, body: { canRecord: false, bills: false } });
    expect((await nativeFinance('finance-record', record, viewer)).status).toBe(403); expect(m.create).not.toHaveBeenCalled();
  });
  it('บันทึกได้แต่ดูไม่ได้ = ไม่อ่านรายการเลย', async () => {
    expect((await nativeFinance('finance', undefined, scope('cashier', ['cashflow.record']))).body).toMatchObject({ canView: false, entries: [] }); expect(m.list).not.toHaveBeenCalled();
  });
  it.each([['manager', false], ['cashier', false], ['owner', true], ['admin', true]])('หมวดค่าเช่าของ %s: %s', async (role, sees) => {
    const body = (await nativeFinance('finance', undefined, scope(role))).body as { categories: Array<{ id: string }>; entries: unknown[] };
    expect(body.categories.some(c => c.id === id(3))).toBe(sees); expect(m.list.mock.calls[0][1]).toMatchObject({ canViewRent: sees });
    expect(body.entries).toEqual([expect.objectContaining({ id: id(6), amountSatang: 12050, photos: 2, mine: true })]);
  });
  it('เปิดแนบบิลแล้ว หมวดวัตถุดิบหายจากรายจ่ายทั่วไป; ยังไม่มีตารางรูป = แอปซ่อนปุ่มแนบ', async () => {
    m.access.mockResolvedValue(billsOn); m.count.mockResolvedValue(null);
    const body = (await nativeFinance('finance', undefined, scope())).body as { categories: Array<{ id: string }> };
    expect(body).toMatchObject({ photos: false, bills: true, billsRequired: true }); expect(body.categories.map(c => c.id)).toEqual([id(2), id(5)]);
  });
  it('บันทึกผ่าน action ของเว็บพร้อมรหัสกันซ้ำ และ log ไม่มียอด/หมายเหตุ', async () => {
    m.create.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: 'เฉพาะเจ้าของร้านและแอดมิน' });
    expect(await nativeFinance('finance-record', record, scope())).toEqual({ status: 200, body: { transactionId: id(9) } });
    expect(Object.fromEntries(m.create.mock.calls[0][1])).toEqual({ requestId: id(9), type: 'expense', categoryId: id(2), amount: '120.50', paymentMethod: 'cash', note: 'น้ำแข็ง', date: '2026-12-27' });
    expect(JSON.stringify(m.log.mock.calls)).not.toMatch(/120|น้ำแข็ง/);
    expect((await nativeFinance('finance-record', record, scope())).status).toBe(409);
    for (const bad of [{ amountSatang: 0 }, { amountSatang: 1.5 }, { type: 'cash_adjustment' }, { storeId: id(8) }]) expect((await nativeFinance('finance-record', { ...record, ...bad }, scope())).status).toBe(400);
  });
  it('แนบรูปได้เฉพาะรายการที่เห็นและเป็นของตัวเอง (ผู้จัดการแนบให้คนอื่นได้)', async () => {
    const body = { transactionId: id(6), imageId: id(8), imageBase64: 'aGVsbG8=' }; m.save.mockResolvedValue({ ok: true, bytes: 5 });
    m.get.mockResolvedValue({ data: null, error: null }); expect((await nativeFinance('finance-photo', body, scope())).status).toBe(404);
    m.get.mockResolvedValue({ data: { type: 'expense', createdByUserId: 'someone' }, error: null }); expect((await nativeFinance('finance-photo', body, scope())).status).toBe(403);
    expect(m.save).not.toHaveBeenCalled();
    expect((await nativeFinance('finance-photo', body, scope('manager', ['cashflow.record', 'cashflow.manage']))).status).toBe(200);
    expect(m.save).toHaveBeenCalledWith(expect.objectContaining({ storeId: id(1), transactionId: id(6), imageId: id(8), bytes: Buffer.from('hello') }));
    expect((await nativeFinance('finance-photo', { ...body, imageBase64: 'data:image/png;base64,xx' }, scope())).status).toBe(400);
  });
  it('ตัวเลือกบิลไม่ส่งราคาทุน และไม่มีหมวดค่าเช่าให้พนักงาน', async () => {
    expect((await nativeFinance('finance-bill-options', undefined, scope())).status).toBe(403);
    m.access.mockResolvedValue(billsOn); m.options.mockResolvedValue({ data: milk, error: null });
    const res = await nativeFinance('finance-bill-options', undefined, scope());
    expect(res.body).toEqual({ stockOn: false, photoOverSatang: 10000, ingredients: [{ id: id(6), name: 'นม', unit: 'ลิตร', usageUnit: 'มล.', usagePerPurchase: 1000, sizes: [{ billUnit: 'ขวด 2 ลิตร', packSize: 2 }] }], categories: [{ id: id(2), name: 'ค่าน้ำแข็ง' }], canScan: false });
  });
  it('ส่งบิล: แปลงหน่วย ส่งคำเตือนกลับให้ยืนยัน และกันค่าเช่า', async () => {
    const line = { ingredientId: id(6), categoryId: null, name: 'นม', qty: 2, unit: 'ลัง', packSize: 12, amountSatang: 48000 };
    const bill = { supplierName: 'ตลาด', billNo: '', billDate: '2026-12-27', evidenceKind: 'receipt', pay: 'cash', note: '', imageIds: [id(8)], lines: [line], confirmedWarnings: [] };
    m.post.mockResolvedValueOnce({ error: null, warnings: ['บิลซ้ำ?'] }).mockResolvedValueOnce({ error: null, status: 'pending' });
    expect((await nativeFinance('finance-bill', bill, scope())).body).toEqual({ warnings: ['บิลซ้ำ?'] });
    expect(m.post.mock.calls[0][0]).toMatchObject({ total: 480, paymentStatus: 'paid', paymentMethod: 'cash', imageIds: [id(8)], lines: [{ qty: 24, unitPrice: 20, lineTotal: 480, billQty: 2, packSize: 12 }] });
    expect((await nativeFinance('finance-bill', { ...bill, confirmedWarnings: ['บิลซ้ำ?'] }, scope())).body).toEqual({ status: 'pending' }); expect(m.post.mock.calls[1][1]).toEqual(['บิลซ้ำ?']);
    const rent = { ...bill, lines: [{ ...line, ingredientId: null, categoryId: id(3), name: 'x' }] };
    expect((await nativeFinance('finance-bill', rent, scope('manager'))).status).toBe(403); expect(m.post).toHaveBeenCalledTimes(2);
  });
  it('ปุ่มให้ AI อ่านบิลขึ้นเฉพาะแพ็กเกจที่มีและระบบ AI เปิดอยู่', async () => {
    m.access.mockResolvedValue(billsOn); m.options.mockResolvedValue({ data: milk, error: null });
    for (const [feature, ai, shown] of [[true, true, true], [true, false, false], [false, true, false]]) { m.feature.mockReturnValue(feature); m.ai.mockReturnValue(ai); expect((await nativeFinance('finance-bill-options', undefined, scope())).body).toMatchObject({ canScan: shown }); }
    expect(m.feature).toHaveBeenCalledWith({}, 'aiVision');
  });
  it('AI อ่านบิลรวม: แยกบรรทัดให้ตรวจ ใช้ขนาดเดิมของผู้ขาย ยังไม่บันทึกอะไร และไม่บอกหมวดค่าเช่ากับพนักงาน', async () => {
    const row = (over: object) => ({ rawName: 'นมจืด', qty: 3, unit: 'ขวด', unitPrice: 95, lineTotal: 285, match: { kind: 'ingredient', id: id(6), via: 'history' }, issue: false, ...over });
    const draft = { isBill: true, notBillReason: null, supplierLabel: 'แม็คโคร', billNo: 'A1', billDate: '2026-12-27', evidenceKind: 'receipt', paymentHint: 'credit', discount: 10, vatAmount: 0, total: 475,
      lines: [row({}), row({ rawName: 'ค่าเช่า', match: { kind: 'category', id: id(3), via: 'history' } }), row({ rawName: 'หลอด', qty: null, lineTotal: 200, match: { kind: 'none' }, issue: true })], check: { totalMatches: false, lineIssues: [2], warnings: [] } };
    m.scan.mockResolvedValue({ error: null, draft }); m.options.mockResolvedValue({ data: milk, error: null });
    const body = (await nativeFinance('finance-bill-scan', { imageId: id(8) }, scope())).body as { lines: unknown[] };
    expect(m.scan).toHaveBeenCalledWith(id(8)); expect(m.post).not.toHaveBeenCalled();
    expect(body).toMatchObject({ isBill: true, tone: 'warn', supplierName: 'แม็คโคร', unpaid: true, discountSatang: 1000, totalSatang: 47500 });
    expect(body.lines).toEqual([
      { ingredientId: id(6), categoryId: null, name: 'นม', rawName: 'นมจืด', qty: '3', unit: 'ขวด', packSize: '2', size: '2', sizeUnit: 'ลิตร', amount: '285', check: false },
      expect.objectContaining({ ingredientId: null, categoryId: null, name: '', rawName: 'ค่าเช่า' }),
      expect.objectContaining({ ingredientId: null, name: '', rawName: 'หลอด', qty: '', amount: '200', check: true }),
    ]);
    expect((await nativeFinance('finance-bill-scan', { imageId: id(8) }, scope('owner'))).body).toMatchObject({ lines: [{}, { categoryId: id(3), name: 'สถานที่' }, {}] });
    m.scan.mockResolvedValue({ error: 'โควตา AI หมด — กรอกบิลเองได้ตามปกติ' }); expect(await nativeFinance('finance-bill-scan', { imageId: id(8) }, scope())).toEqual({ status: 409, body: { error: 'โควตา AI หมด — กรอกบิลเองได้ตามปกติ' } });
    m.scan.mockResolvedValue({ error: null, draft: { ...draft, isBill: false, notBillReason: 'รูปแมว', lines: [] } }); expect((await nativeFinance('finance-bill-scan', { imageId: id(8) }, scope())).body).toMatchObject({ isBill: false, tone: 'error', lines: [] });
    expect((await nativeFinance('finance-bill-scan', { imageId: '../x' }, scope())).status).toBe(400); expect((await nativeFinance('finance-bill-scan', { imageId: id(8) }, scope('cashier', ['cashflow.view']))).status).toBe(403);
  });
  it('ส่งบิลที่ AI อ่าน: ส่วนลดกับ VAT เข้ายอดสุทธิ ชื่อบนบิลเก็บไว้จำครั้งหน้า ส่วนลดเกินยอดไม่ผ่าน', async () => {
    const line = { ingredientId: id(6), categoryId: null, name: 'นมจืด', qty: 3, unit: 'ขวด 2 ลิตร', packSize: 2, amountSatang: 28500 };
    const bill = { supplierName: 'แม็คโคร', billNo: '', billDate: '2026-12-27', evidenceKind: 'receipt', pay: 'unpaid', note: '', imageIds: [id(8)], lines: [line], confirmedWarnings: [], discountSatang: 1000, vatSatang: 1925, source: 'ai' };
    m.post.mockResolvedValue({ error: null, status: 'pending' });
    expect((await nativeFinance('finance-bill', bill, scope())).status).toBe(200);
    expect(m.post.mock.calls[0][0]).toMatchObject({ source: 'ai', discount: 10, vatAmount: 19.25, total: 294.25, lines: [{ rawName: 'นมจืด', qty: 6, billUnit: 'ขวด 2 ลิตร', packSize: 2 }] });
    expect((await nativeFinance('finance-bill', { ...bill, discountSatang: 99_999 }, scope())).status).toBe(400); expect((await nativeFinance('finance-bill', { ...bill, source: 'x' }, scope())).status).toBe(400);
  });
  it('pending backdate is not a posted transaction or a success log', async()=>{
    m.create.mockResolvedValue({error:null,approvalStatus:'pending'});
    expect(await nativeFinance('finance-record',{...record,backdateReason:'forgot receipt'},scope())).toEqual({status:200,body:{transactionId:id(9),approvalStatus:'pending'}});
    expect(Object.fromEntries(m.create.mock.calls[0][1]).backdateReason).toBe('forgot receipt');
    expect(m.log).not.toHaveBeenCalled();
  });
  it('only owner/admin with management permission can decide',async()=>{
    const body={id:id(9),decision:'approve',cashEffect:'historical'};
    expect((await nativeFinance('finance-backdate-decide',body,scope('manager',['cashflow.record','cashflow.manage']))).status).toBe(403);
    expect((await nativeFinance('finance-backdate-decide',body,scope('owner',['cashflow.record']))).status).toBe(403);
    m.decide.mockResolvedValue({error:null});
    expect((await nativeFinance('finance-backdate-decide',body,scope('owner',['cashflow.record','cashflow.manage']))).status).toBe(200);
    expect(m.decide).toHaveBeenCalledTimes(1);
    expect(m.decide).toHaveBeenCalledWith(id(9),'approve',undefined,'historical');
    expect((await nativeFinance('finance-backdate-decide',{...body,cashEffect:'invalid'},scope('owner',['cashflow.record','cashflow.manage']))).status).toBe(400);
  });
  it('migration เพิ่มตารางอย่างเดียว อ่านตามสิทธิ์รายการ และแอปเขียนตรงไม่ได้', () => {
    const sql = readFileSync('supabase/migrations/20270106120000_transaction_images.sql', 'utf8');
    expect(sql).toContain('enable row level security'); expect(sql).toContain('from public.transactions t where t.id = transaction_id');
    expect(sql).toContain('grant select on public.transaction_images to authenticated'); expect(sql).not.toMatch(/for (insert|update|delete|all)/i);
    expect(sql).not.toMatch(/^\s*(update|insert|delete from|drop table)\b/im);
  });
});
