import { describe, expect, it } from 'vitest';
import { copyableTableOrders, quickPrintMessage, quickPrintTitle } from '../src/domain/table-quick-print';

describe('table quick print', () => {
  it('only offers an existing kitchen copy from orders already accepted, never new or void-only', () => {
    const line = { id: '1', name: 'ข้าว', detail: '', quantity: 1, totalSatang: 100, voided: false };
    const order = { id: '1', number: 'Q1', totalSatang: 100, prepStatus: 'preparing', lines: [line] };
    expect(copyableTableOrders([
      order, { ...order, id: '2', prepStatus: 'new' },
      { ...order, id: '3', prepStatus: 'ready', lines: [{ ...line, voided: true }] },
      { ...order, id: '4', prepStatus: 'served' },
    ]).map(o => o.id)).toEqual(['1', '4']);
  });
  it('labels unpaid and kitchen copies accurately; submission or ambiguity never confirmed', () => {
    expect(quickPrintTitle({ kind: 'prebill' })).toContain('ยังไม่ชำระเงิน');
    expect(quickPrintTitle({ kind: 'kitchen-copy', orderId: '1' })).toContain('ไม่ใช่คำสั่งครัวใหม่');
    expect(quickPrintMessage('submitted')).toContain('ยังไม่ยืนยัน');
    expect(quickPrintMessage('unknown', 'offline')).toContain('ระบบไม่ส่งซ้ำอัตโนมัติ');
    expect(quickPrintMessage('confirmed')).toContain('ยืนยันผลพิมพ์');
  });
});
