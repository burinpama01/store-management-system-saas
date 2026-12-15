import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ settings: vi.fn(), count: vi.fn(), profile: vi.fn(), user: vi.fn() }));
vi.mock('@/modules/stores/repository', () => ({ getReceiptSettings: m.settings }));
vi.mock('@/server/integrations/supabase/server', () => ({
  createSupabaseServerClient: async () => ({ from: () => { const q: Record<string, unknown> = {}; for (const k of ['select', 'eq', 'neq', 'gte']) q[k] = (...a: unknown[]) => { m.count(k, ...a); return q; }; q.lt = async (...a: unknown[]) => { m.count('lt', ...a); return { count: 95, error: null }; }; q.lte = async (...a: unknown[]) => { m.count('lte', ...a); return { count: 1, error: null }; }; return q; } }),
  createSupabaseServiceClient: async () => ({ from: () => { const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: m.profile }; return q; }, auth: { admin: { getUserById: m.user } } }),
}));

import { receiptExtras, storeDayStart, vatBreakdown } from '@/modules/native-pos/receipt-details';
import type { Order } from '@/modules/pos/types';

describe('ข้อมูลเสริมใบเสร็จแอป', () => {
  it('ถอด VAT 7% ที่รวมในราคาเหมือนใบเสร็จเว็บ (60 บาท → VAT 3.93)', () => {
    expect(vatBreakdown(6000, 7)).toEqual({ ratePercent: 7, vatSatang: 393, beforeVatSatang: 5607 });
    expect(vatBreakdown(6000, 0)).toBeUndefined();
  });
  it('เริ่มนับคิวที่เที่ยงคืนตามเวลาร้าน (Bangkok = 17:00Z ของวันก่อน)', () => {
    expect(storeDayStart('2026-12-07T04:43:00Z', 'Asia/Bangkok')).toBe('2026-12-06T17:00:00.000Z');
    expect(storeDayStart('2026-12-06T18:00:00Z', 'Asia/Bangkok')).toBe('2026-12-06T17:00:00.000Z');
  });
  it('รวมเลขคิว ชื่อแคชเชียร์ (ไม่ใช้อีเมล) โต๊ะ และ VAT เมื่อร้านเปิด', async () => {
    m.settings.mockResolvedValue({ data: { showVatBreakdown: true, vatRate: 7 } });
    m.profile.mockResolvedValue({ data: { display_name: ' กัลยารัตน์ ' } });
    const order = { storeId: 's1', cashierId: 'u1', createdAt: '2026-12-07T04:43:00Z', total: 60, tableNumber: '5' } as Order;
    expect(await receiptExtras(order, 'Asia/Bangkok')).toEqual({ queueNumber: 96, cashierName: 'กัลยารัตน์', tableNumber: '5', vat: { ratePercent: 7, vatSatang: 393, beforeVatSatang: 5607 } });
    expect(m.count).toHaveBeenCalledWith('gte', 'created_at', '2026-12-06T17:00:00.000Z');
    expect(m.count).toHaveBeenCalledWith('neq', 'status', 'draft');
    expect(m.count).toHaveBeenCalledWith('lte', 'id', undefined); // tie-break by id for the same created_at
    m.profile.mockResolvedValue({ data: null });
    m.settings.mockResolvedValue({ data: { showVatBreakdown: false, vatRate: 7 } });
    const plain = await receiptExtras({ ...order, tableNumber: undefined }, 'Asia/Bangkok');
    expect(plain).toEqual({ queueNumber: 96 });
    expect(m.user).not.toHaveBeenCalled(); // no Auth Admin call per receipt
  });
  it('บิลที่ไม่มีแคชเชียร์ (QR/ออนไลน์) ไม่ค้นโปรไฟล์', async () => {
    m.settings.mockResolvedValue({ data: null }); m.profile.mockClear();
    const extras = await receiptExtras({ storeId: 's1', cashierId: null, createdAt: '2026-12-07T04:43:00Z', total: 60 } as Order, 'Asia/Bangkok');
    expect(extras).toEqual({ queueNumber: 96 });
    expect(m.profile).not.toHaveBeenCalled();
  });
  it('ดึงข้อมูลเสริมไม่ได้ก็ยังคืนค่าได้ (ใบเสร็จต้องพิมพ์ได้)', async () => {
    m.settings.mockRejectedValue(new Error('down')); m.profile.mockRejectedValue(new Error('down'));
    const order = { storeId: 's1', cashierId: 'u1', createdAt: 'bad', total: 60 } as Order;
    await expect(receiptExtras(order, 'Asia/Bangkok')).resolves.toEqual({});
  });
});
