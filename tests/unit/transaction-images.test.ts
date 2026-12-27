import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, readError: null as unknown, insertError: null as unknown, uploads: [] as Array<{ path: string; bytes: Buffer }>, removed: [] as string[], inserts: [] as unknown[] }));
const client = () => ({
  from: () => {
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: m.readError ? null : m.rows, error: m.readError }).then(ok) };
    for (const op of ['select', 'eq', 'in', 'limit', 'order']) q[op] = () => q;
    q.insert = async (row: unknown) => { m.inserts.push(row); return { error: m.insertError }; };
    return q;
  },
  storage: { from: () => ({ upload: async (path: string, bytes: Buffer) => { m.uploads.push({ path, bytes }); return { error: null }; }, remove: async (paths: string[]) => { m.removed.push(...paths); return { error: null }; } }) },
});
vi.mock('@/server/integrations/supabase/server', () => ({ createSupabaseServerClient: async () => client(), createSupabaseServiceClient: async () => client() }));
vi.mock('@/modules/purchasing/repository', () => ({ PURCHASE_EVIDENCE_BUCKET: 'purchase-evidence', signEvidenceUrls: async (paths: string[]) => new Map(paths.map(p => [p, `https://signed/${p}`])) }));
import { countTransactionImages, getTransactionImageUrls, saveTransactionImage, transactionImageCleanup } from '@/modules/accounting/transaction-images';

const png = () => sharp({ create: { width: 3000, height: 100, channels: 3, background: '#fff' } }).png().toBuffer();
const input = async () => ({ organizationId: 'o', storeId: 's', transactionId: 't', imageId: 'i', userId: 'u', bytes: await png() });
beforeEach(() => { Object.assign(m, { rows: [], readError: null, insertError: null, uploads: [], removed: [], inserts: [] }); });

describe('รูปใบเสร็จของรายการบัญชี', () => {
  it('ยังไม่มีตาราง = บอกว่ายังใช้ไม่ได้ และไม่อัปโหลดไฟล์ทิ้งไว้', async () => {
    m.readError = { code: 'PGRST205' };
    expect(await countTransactionImages(['t'])).toBeNull(); expect(await getTransactionImageUrls('s', 't')).toBeNull();
    expect((await saveTransactionImage(await input())).ok).toBe(false); expect(m.uploads).toEqual([]);
  });
  it('ย่อเป็น JPEG แล้วเก็บใต้โฟลเดอร์ร้าน', async () => {
    expect((await saveTransactionImage(await input())).ok).toBe(true); expect(m.uploads[0].path).toBe('o/s/transactions/t/i.jpg');
    expect(await sharp(m.uploads[0].bytes).metadata()).toMatchObject({ format: 'jpeg', width: 2000 }); expect(m.inserts).toHaveLength(1);
  });
  it('ส่งซ้ำไม่เพิ่มแถว, เกิน 5 รูปไม่รับ, ไฟล์ไม่ใช่รูปไม่รับ', async () => {
    m.rows = [{ id: 'i' }]; expect((await saveTransactionImage(await input())).ok).toBe(true); expect(m.uploads).toEqual([]);
    m.rows = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id })); expect((await saveTransactionImage(await input())).ok).toBe(false);
    m.rows = []; expect(await saveTransactionImage({ ...(await input()), bytes: Buffer.from('x') })).toEqual({ ok: false, error: 'อ่านไฟล์รูปไม่ได้' }); expect(m.uploads).toEqual([]);
  });
  it('ลงแถวไม่สำเร็จ = ลบไฟล์; ลบรายการ = ลบไฟล์ตาม', async () => {
    m.insertError = { code: 'XX' }; expect((await saveTransactionImage(await input())).ok).toBe(false); expect(m.removed).toEqual(['o/s/transactions/t/i.jpg']);
    m.rows = [{ storage_path: 'p1' }]; expect(await (await transactionImageCleanup('s', 't'))()).toBe(true); expect(m.removed).toContain('p1');
  });
});
