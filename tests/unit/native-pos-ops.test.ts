import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  enabled: vi.fn(), templates: vi.fn(), runs: vi.fn(), run: vi.fn(), start: vi.fn(), urls: vi.fn(), names: vi.fn(), log: vi.fn(), store: vi.fn(),
  answer: vi.fn(), photo: vi.fn(), submit: vi.fn(),
}));
vi.mock('@/app/(dashboard)/ops/actions', () => ({ answerChecklistItemAction: m.answer, uploadChecklistPhotoAction: m.photo, submitChecklistRunAction: m.submit }));
vi.mock('@/modules/operations/repository', () => ({
  isOperationsEnabled: m.enabled, listChecklistTemplates: m.templates, listChecklistRuns: m.runs, getChecklistRun: m.run, startChecklistRun: m.start, createEvidenceSignedUrls: m.urls,
}));
vi.mock('@/modules/stores/repository', () => ({ getStore: m.store }));
vi.mock('@/modules/system/event-log', () => ({ logSystemEvent: m.log }));
vi.mock('@/server/integrations/supabase/server', () => ({
  createSupabaseServerClient: async () => ({}),
  createSupabaseServiceClient: async () => { const query = { select: () => query, eq: () => query, in: (_: string, ids: string[]) => m.names(ids) }; return { from: () => query }; },
}));
import { MAX_OPS_IMAGE_BASE64, nativeOps, OPS_ROUTES, opsAvailable } from '@/modules/native-pos/ops';
import type { NativeOpsRun, NativeOpsToday } from '@/modules/native-pos/ops-contracts';

const id = (n: number) => `${n}0000000-0000-4000-8000-000000000000`;
const scope = (can: string[] = ['attendance.clock'], userId = 'me') => ({ storeId: id(1), organizationId: 'org', userId, can: (p: string) => can.includes(p) });
const template = (over = {}) => ({ id: id(2), storeId: id(1), name: 'เปิดบาร์น้ำ', area: 'บาร์น้ำ', phase: 'open', dueTime: '08:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], requireBeforeClockOut: true, assigneeUserIds: ['me', 'mew'], version: 1, isActive: true, sortOrder: 0, updatedAt: '', items: [], ...over });
const runItem = (over = {}) => ({ id: id(6), sortOrder: 0, label: 'ล้างเครื่องชง', description: null, critical: false, valueType: 'check', unit: null, minValue: null, maxValue: null, photoRule: 'never', answer: 'pass', value: null, note: null, photoPath: null, answeredBy: 'mew', answeredAt: '2027-01-02T02:05:00Z', ...over });
const run = (over = {}) => ({ id: id(5), storeId: id(1), organizationId: 'org', templateId: id(2), templateVersion: 1, templateName: 'เปิดบาร์น้ำ', area: 'บาร์น้ำ', phase: 'open', shiftDate: '2027-01-02', status: 'in_progress', startedBy: 'mew', startedAt: '2027-01-02T02:00:00Z', submittedBy: null, submittedAt: null, items: [runItem()], ...over });
const okData = (data: unknown) => ({ data, error: null });
beforeEach(() => {
  vi.resetAllMocks(); vi.useFakeTimers({ now: new Date('2027-01-02T03:00:00Z') }); // 10:00 เวลาไทย
  m.enabled.mockResolvedValue(true); m.store.mockResolvedValue(okData({ timezone: 'Asia/Bangkok' })); m.log.mockResolvedValue(undefined); m.urls.mockResolvedValue(new Map());
  m.names.mockResolvedValue({ data: [{ user_id: 'mew', display_name: 'มิ้ว' }, { user_id: 'mind', display_name: 'มายด์' }] });
  m.templates.mockResolvedValue(okData([template({ id: id(3), name: 'ปิดครัว', area: 'ครัว', phase: 'close', dueTime: null, assigneeUserIds: ['mew'], sortOrder: 0 }), template({ sortOrder: 1 })]));
  m.runs.mockResolvedValue(okData([run()])); m.run.mockResolvedValue(okData(run()));
});

describe('งานหน้าร้านในแอป POS', () => {
  it('ไม่มีสิทธิ์ขายหรือลงเวลา = ไม่แตะข้อมูล · สาขายังไม่เปิดระบบ = ไม่มีเมนูและไม่มีรายการ', async () => {
    for (const op of Object.keys(OPS_ROUTES)) expect((await nativeOps(op, {}, scope([]))).status).toBe(403);
    expect(m.enabled).not.toHaveBeenCalled(); expect(await opsAvailable(scope([]))).toBe(false); expect(await opsAvailable(scope())).toBe(true);
    m.enabled.mockResolvedValue(false);
    expect(await opsAvailable(scope())).toBe(false); expect((await nativeOps('ops', undefined, scope())).body).toEqual({ enabled: false, dateLabel: '', areas: [], tasks: [] });
    expect(m.templates).not.toHaveBeenCalled();
  });

  it('สองคนในสาขาเห็นรอบเดียวกัน งานของตัวเองขึ้นก่อน และสถานะแยกพื้นที่', async () => {
    const mine = (await nativeOps('ops', undefined, scope())).body as NativeOpsToday; const mews = (await nativeOps('ops', undefined, scope(['pos.use'], 'mew'))).body as NativeOpsToday;
    expect(m.runs).toHaveBeenCalledWith(id(1), { from: '2027-01-02', to: '2027-01-02' });
    expect(mine.tasks.map((task) => [task.name, task.mine, task.beforeClockOut, task.run?.id ?? null])).toEqual([['เปิดบาร์น้ำ', true, true, id(5)], ['ปิดครัว', false, false, null]]);
    expect(mews.tasks.map((task) => task.run?.id ?? null).sort()).toEqual(mine.tasks.map((task) => task.run?.id ?? null).sort());
    expect(mine.tasks[0]).toMatchObject({ overdue: true, assignees: ['คุณ', 'มิ้ว'], run: { submitted: false, answered: 1, total: 1 } });
    expect(mine.areas.map((area) => [area.area, area.readiness])).toEqual(expect.arrayContaining([['บาร์น้ำ', 'UNKNOWN'], ['ครัว', 'UNKNOWN']]));
    m.runs.mockResolvedValue(okData([run({ status: 'submitted', submittedBy: 'mind', submittedAt: '2027-01-02T02:30:00Z' })]));
    const after = (await nativeOps('ops', undefined, scope())).body as NativeOpsToday;
    expect(after.tasks[0]).toMatchObject({ overdue: false, run: { submitted: true, submittedTime: '09:30' } });
    expect(after.areas.find((area) => area.area === 'บาร์น้ำ')?.readiness).toBe('READY'); expect(after.areas.find((area) => area.area === 'ครัว')?.readiness).toBe('UNKNOWN');
  });

  it('จุดแดง = เช็กลิสต์ของตัวเองที่ยังไม่ส่งเท่านั้น', async () => {
    expect((await nativeOps('ops-badge', undefined, scope())).body).toEqual({ due: 1 }); expect((await nativeOps('ops-badge', undefined, scope(['pos.use'], 'mew'))).body).toEqual({ due: 2 });
    expect((await nativeOps('ops-badge', undefined, scope(['pos.use'], 'owner'))).body).toEqual({ due: 0 });
    m.runs.mockResolvedValue({ data: null, error: 'boom' }); expect((await nativeOps('ops-badge', undefined, scope())).status).toBe(502);
  });

  it('เปิดรอบ: บอกผู้ตอบแต่ละข้อ รูปเป็นลิงก์ชั่วคราว ไม่ส่ง path หรือรหัสผู้ใช้ออกไป', async () => {
    m.run.mockResolvedValue(okData(run({ items: [runItem({ photoPath: 'org/store/ops/a.jpg' }), runItem({ id: id(7), answeredBy: 'me', photoPath: 'org/store/ops/b.jpg' }), runItem({ id: id(8), answer: null, answeredBy: null, answeredAt: null })] })));
    m.urls.mockResolvedValue(new Map([['org/store/ops/a.jpg', 'https://signed/a']]));
    const body = (await nativeOps('ops-run', { runId: id(5) }, scope())).body as NativeOpsRun;
    expect(body.items.map((entry) => [entry.answeredByName, entry.answeredTime, entry.hasPhoto, entry.photoUrl])).toEqual([['มิ้ว', '09:05', true, 'https://signed/a'], ['คุณ', '09:05', true, null], [null, null, false, null]]);
    expect(JSON.stringify(body)).not.toMatch(/org\/store|"mew"/);
    m.urls.mockRejectedValue(new Error('storage down')); m.names.mockRejectedValue(new Error('down')); expect((await nativeOps('ops-run', { runId: id(5) }, scope())).status).toBe(200);
  });

  it('รอบของสาขาอื่นเปิด ตอบ หรือส่งไม่ได้', async () => {
    m.run.mockResolvedValue(okData(null));
    for (const [op, body] of [['ops-run', { runId: id(5) }], ['ops-answer', { runId: id(5), itemId: id(6), answer: 'pass', value: null, note: '' }], ['ops-submit', { runId: id(5) }]] as const) expect((await nativeOps(op, body, scope())).status).toBe(404);
    expect(m.run).toHaveBeenCalledWith(id(1), id(5)); expect(m.answer).not.toHaveBeenCalled(); expect(m.submit).not.toHaveBeenCalled();
    expect((await nativeOps('ops-start', { templateId: id(9) }, scope())).status).toBe(404); expect(m.start).not.toHaveBeenCalled();
  });

  it('เริ่มซ้ำได้รอบเดิม และใช้วันที่ตามเวลาสาขา', async () => {
    vi.setSystemTime(new Date('2027-01-01T18:00:00Z')); m.start.mockResolvedValue(okData(id(5)));
    const first = await nativeOps('ops-start', { templateId: id(2) }, scope()); const again = await nativeOps('ops-start', { templateId: id(2) }, scope(['pos.use'], 'mew'));
    expect(m.start).toHaveBeenCalledWith(id(2), '2027-01-02'); expect((first.body as NativeOpsRun).id).toBe((again.body as NativeOpsRun).id);
    m.start.mockResolvedValue({ data: null, error: 'เช็กลิสต์นี้ถูกปิดใช้งานแล้ว' }); expect(await nativeOps('ops-start', { templateId: id(2) }, scope())).toEqual({ status: 409, body: { error: 'เช็กลิสต์นี้ถูกปิดใช้งานแล้ว' } });
  });

  it('ตอบผ่าน action ของเว็บ และไม่รับข้อมูลแปลก', async () => {
    m.answer.mockResolvedValue({ ok: true, error: null, answer: 'fail', outOfRange: true });
    const body = { runId: id(5), itemId: id(6), answer: 'pass', value: -18.5, note: ' ปรับตู้แล้ว ' };
    expect(await nativeOps('ops-answer', body, scope())).toEqual({ status: 200, body: { answer: 'fail', outOfRange: true } });
    expect(m.answer).toHaveBeenCalledWith({ runId: id(5), runItemId: id(6), answer: 'pass', value: -18.5, note: 'ปรับตู้แล้ว' });
    m.answer.mockClear();
    for (const bad of [{ answer: 'ok' }, { value: '5' }, { value: 1e9 }, { itemId: 'x' }, { note: 'ก'.repeat(1001) }, { storeId: id(9) }]) expect((await nativeOps('ops-answer', { ...body, ...bad }, scope())).status).toBe(400);
    expect((await nativeOps('ops-answer', { ...body, itemId: id(9) }, scope())).status).toBe(404); expect(m.answer).not.toHaveBeenCalled();
    m.answer.mockResolvedValue({ ok: false, error: 'เช็กลิสต์นี้ส่งแล้ว' }); expect(await nativeOps('ops-answer', body, scope())).toEqual({ status: 409, body: { error: 'เช็กลิสต์นี้ส่งแล้ว' } });
  });

  it('แนบรูปส่งไฟล์จริงเข้า action เดิม · รูปใหญ่เกินหรือไม่ใช่ base64 ไม่รับ', async () => {
    m.photo.mockResolvedValue({ ok: true, error: null });
    expect((await nativeOps('ops-photo', { runId: id(5), itemId: id(6), imageBase64: Buffer.from('jpeg').toString('base64') }, scope())).status).toBe(200);
    const form = m.photo.mock.calls[0][0] as FormData; expect([form.get('runId'), form.get('runItemId'), await (form.get('file') as File).text()]).toEqual([id(5), id(6), 'jpeg']);
    for (const imageBase64 of ['', 'data:image/png;base64,AA', 'A'.repeat(MAX_OPS_IMAGE_BASE64 + 4)]) expect((await nativeOps('ops-photo', { runId: id(5), itemId: id(6), imageBase64 }, scope())).status).toBe(400);
    expect(m.photo).toHaveBeenCalledTimes(1);
  });

  it('ส่งซ้ำหลังเน็ตหลุด: บอกว่าส่งแล้ว ไม่สร้างรอบใหม่', async () => {
    m.submit.mockResolvedValueOnce({ ok: true, error: null }).mockResolvedValueOnce({ ok: false, error: 'เช็กลิสต์นี้ส่งแล้ว' });
    expect((await nativeOps('ops-submit', { runId: id(5) }, scope())).status).toBe(200); expect(await nativeOps('ops-submit', { runId: id(5) }, scope())).toEqual({ status: 409, body: { error: 'เช็กลิสต์นี้ส่งแล้ว' } });
    expect(m.start).not.toHaveBeenCalled();
  });
  it('ไม่รู้จักคำสั่ง = 404', async () => { expect((await nativeOps('ops-x', {}, scope())).status).toBe(404); });
});
