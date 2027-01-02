import { describe, expect, it } from 'vitest';
import type { NativeBuyItem, NativeBuyList } from '../../../src/modules/native-pos/ops-contracts';
import type { NativeRestock } from '../../../src/modules/native-pos/stock-contracts';
import { boughtText, buyAlert, buyDetail, buyFor, buyNeedsPhoto, buyTitle, buyTotalSatang, buyUnits, newBuyDraft, prepareBuy } from '../src/domain/buy';
import { buyLine, fromField, moveDay, orderLine, restockCount, shortLine, toField } from '../src/domain/restock';

const milk: NativeBuyItem = { itemId: 'i1', name: 'นม', purchaseUnit: 'ลิตร', usageUnit: 'มล.', usagePerPurchase: 1000, kind: 'main', side: 'bar', templateId: 't1', qty: 4000, note: null, waitingDays: 0, returned: false };
const cup: NativeBuyItem = { ...milk, itemId: 'i2', name: 'แก้ว', purchaseUnit: 'แถว', usageUnit: 'ใบ', usagePerPurchase: 50, qty: 100, kind: 'backup', note: 'แปะสติกเกอร์', waitingDays: 3, returned: true, templateId: null };
const list: NativeBuyList = { enabled: true, photoOverSatang: 10_000, items: [milk, cup], bought: [{ ...milk, itemId: 'i3', name: 'ไข่', approved: false, boughtByName: 'มิ้ว', templateId: 'old' }] };

describe('รายการออกไปซื้อในเช็กลิสต์', () => {
  it('บอกของ จำนวน ฝั่ง สิ่งที่ต้องทำ และวันที่ค้าง', () => {
    expect([buyTitle(milk), buyDetail(milk), buyAlert(milk)]).toEqual(['นม 4 ลิตร', 'ฝั่งบาร์', null]);
    expect([buyTitle(cup), buyDetail(cup), buyAlert(cup)]).toEqual(['แก้ว 2 แถว', 'ฝั่งบาร์ · ของที่สั่งไว้มาไม่ทัน · แปะสติกเกอร์', 'ค้าง 3 วัน · บิลก่อนหน้าไม่ผ่าน']);
    expect(buyAlert({ waitingDays: 1, returned: false })).toBe('ค้างจากเมื่อวาน'); expect(boughtText(list.bought[0]!)).toBe('ไข่ 4 ลิตร · ซื้อแล้ว รออนุมัติ · มิ้ว');
  });
  it('อยู่ใต้เช็กลิสต์ของตัวเอง · ชุดที่ไม่มีวันนี้ไม่หาย · ยังไม่โหลดก็ไม่พัง', () => {
    expect(buyFor(list, 't1', ['t1']).items.map(item => item.itemId)).toEqual(['i1']); const loose = buyFor(list, null, ['t1']); expect(loose.items.map(item => item.itemId)).toEqual(['i2']); expect(loose.bought).toHaveLength(1);
    expect(buyFor(list, 't1', []).items).toHaveLength(0); expect(buyFor(list, null, []).items).toHaveLength(2); expect(buyFor(null, null, [])).toEqual({ items: [], bought: [] });
  });
  it('เริ่มด้วยจำนวนที่แนะนำ เลือกหน่วยได้ และต้องใส่เงินจริง', () => {
    expect(newBuyDraft(milk)).toEqual({ qty: '4', unit: 'purchase', amount: '' }); expect(buyUnits(milk).map(unit => unit.label)).toEqual(['ลิตร', 'มล.']); expect(buyUnits({ ...milk, usagePerPurchase: 1 })).toEqual([]);
    const drafts = { i1: newBuyDraft(milk) };
    expect(prepareBuy([milk, cup], {}, 0, false)).toHaveProperty('error'); expect(prepareBuy([milk], drafts, 0, false)).toEqual({ error: 'นม: ใส่เงินที่จ่ายจริง' });
    expect(prepareBuy([milk], { i1: { ...drafts.i1, qty: '0', amount: '5' } }, 0, false)).toEqual({ error: 'นม: ใส่จำนวนที่ซื้อจริง' });
    expect(prepareBuy([milk, cup], { i1: { qty: '830', unit: 'usage', amount: '41.50' }, i2: { qty: '2', unit: 'purchase', amount: '1,300' } }, 0, false)).toEqual({ lines: [{ itemId: 'i1', qty: 830, unit: 'usage', amountSatang: 4150 }, { itemId: 'i2', qty: 2, unit: 'purchase', amountSatang: 130_000 }] });
  });
  it('เกิน 100 บาทหรือบิลเขียนมือต้องมีรูป', () => {
    const total = buyTotalSatang([{ qty: '1', unit: 'purchase', amount: '60' }, { qty: '1', unit: 'purchase', amount: '40' }, { qty: '', unit: 'usage', amount: '' }]); expect(total).toBe(10_000);
    expect([buyNeedsPhoto(list, false, total), buyNeedsPhoto(list, false, total + 1), buyNeedsPhoto(list, true, 500)]).toEqual([false, true, true]);
    expect(prepareBuy([milk], { i1: { qty: '1', unit: 'purchase', amount: '200' } }, 0, true)).toEqual({ error: 'ถ่ายรูปใบเสร็จก่อน' }); expect(prepareBuy([milk], { i1: { qty: '1', unit: 'purchase', amount: '200' } }, 1, true)).toHaveProperty('lines');
  });
});

describe('แท็บต้องสั่ง', () => {
  const units = { purchaseUnit: 'แถว', usageUnit: 'ใบ', usagePerPurchase: 50 };
  it('กรอกเป็นหน่วยซื้อ ส่งเป็นหน่วยใช้ · วันไม่ย้อนหลังและไม่เกินหนึ่งปี', () => {
    expect(toField(250, units)).toBe('5'); expect(fromField('20', units)).toBe(1000); expect(fromField('0.5', units)).toBe(25); for (const bad of ['', '0', 'ห้า', '-1']) expect(fromField(bad, units)).toBeNull();
    expect(moveDay('2027-01-09', 7, '2027-01-02')).toBe('2027-01-16'); expect(moveDay('2027-01-02', -1, '2027-01-02')).toBe('2027-01-02'); expect(moveDay('2026-12-30', 0, '2027-01-02')).toBe('2027-01-02'); expect(moveDay('2027-12-31', 7, '2027-01-02')).toBe('2028-01-02');
  });
  it('บอกยอด วันรอ ของที่ขาดก่อนของมา และนับเฉพาะเรื่องที่ต้องทำ', () => {
    const buy = { ...units, ingredientId: 'g', name: 'แก้ว', source: 'supplier' as const, supplierName: 'ร้านส่ง', leadDays: 7, level: 150, out: false, minQty: 200, incomingQty: 0, buyQty: 250, expectedOn: '2027-01-09' };
    const order = { ...units, orderId: 'o', name: 'ฝา', from: 'สั่งร้านส่ง', qty: 1000, receivedQty: 400, expectedOn: '2027-01-01', overdueDays: 1, note: null };
    expect(buyLine(buy)).toBe('เหลือ 3 แถว · ขั้นต่ำ 4 แถว · ร้านส่ง · รอ 7 วัน'); expect(buyLine({ ...buy, out: true, supplierName: null, minQty: null, source: 'nearby', incomingQty: 50 })).toBe('หมด · กำลังมา 1 แถว');
    expect(shortLine({ ...units, ingredientId: 'g', name: 'แก้ว', expectedOn: '2027-01-09', days: 3, qty: 100, backup: true, note: 'แปะสติกเกอร์' })).toContain('ซื้อใกล้ร้าน 2 แถว (แปะสติกเกอร์)');
    expect(orderLine(order)).toContain('รับแล้ว 8 แถว');
    const data: NativeRestock = { canEdit: true, today: '2027-01-02', buy: [buy], short: [], count: ['หลอด'], orders: [order, { ...order, orderId: 'p', overdueDays: 0 }] }; expect(restockCount(data)).toBe(2); expect(restockCount(null)).toBe(0);
  });
});
