import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emptyDraft, type Draft } from '../src/domain/cart';
import { COUNT_REASONS, ownUseBlocked, ownUseDetail, ownUseDone, ownUseItems, ownUseKey, ownUseTitle, reasonText } from '../src/domain/own-use';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const line = (over = {}) => ({ key: 'k', productId: 'p', variantId: 'v', optionIds: ['o'], name: 'อเมริกาโน่', note: 'หวานน้อย', quantity: 1, unitSatang: 3500, choiceLabel: 'เย็น', ...over });
const bill = (over: Partial<Draft> = {}) => ({ ...emptyDraft('s', 'u'), lines: [line()], ...over }) as Draft;
const free = { pending: false, table: false };

describe('ปุ่มใช้เอง', () => {
  it('ใช้ได้กับบิลหน้าร้านที่ยังไม่มีอะไรผูกไว้เท่านั้น', () => {
    expect(ownUseBlocked(bill(), free)).toBeNull();
    expect(ownUseBlocked(null, free)).not.toBeNull(); expect(ownUseBlocked(bill({ lines: [] }), free)).not.toBeNull();
    expect(ownUseBlocked(bill(), { ...free, table: true })).toContain('โต๊ะ'); expect(ownUseBlocked(bill(), { ...free, pending: true })).toContain('รอตรวจ');
    for (const over of [{ checkoutOperationId: 'x' }, { parking: { id: 'a', label: 'b' } }, { resuming: { id: 'a', updatedAt: 'b', claimId: 'c' } }]) expect(ownUseBlocked(bill(over), free)).toContain('พัก');
    expect(ownUseBlocked(bill({ lines: [line({ passId: 'x' })] as Draft['lines'] }), free)).toContain('แพ็ก'); expect(ownUseBlocked(bill({ lines: [line({ quantity: 101 })] as Draft['lines'] }), free)).toContain('เยอะ');
  });
  it('ส่งแค่เมนู ตัวเลือก จำนวน ไม่ส่งราคาหรือชื่อ · บิลเดิมได้รหัสเดิม แก้บิลได้รหัสใหม่', () => {
    expect(ownUseItems(bill())).toEqual([{ productId: 'p', variantId: 'v', optionIds: ['o'], quantity: 1 }]);
    expect(ownUseKey(bill())).toBe(ownUseKey(bill())); expect(ownUseKey(bill({ revision: 2 }))).not.toBe(ownUseKey(bill())); expect(ownUseKey(bill({ lines: [line({ quantity: 2 })] as Draft['lines'] }))).not.toBe(ownUseKey(bill()));
  });
  it('ข้อความหลังบันทึก: ไม่นับเป็นยอดขาย บอกเมนูที่ไม่มีสูตร และบอกเมื่อบันทึกไปแล้ว', () => {
    expect(ownUseDone({ repeated: false, noRecipe: [] }, 'มิ้ว')).toBe('บันทึกใช้เองของ มิ้ว แล้ว ไม่นับเป็นยอดขาย');
    expect(ownUseDone({ repeated: false, noRecipe: ['โซดา'] }, 'มิ้ว')).toContain('โซดา ยังไม่มีสูตร'); expect(ownUseDone({ repeated: true, noRecipe: [] }, 'มิ้ว')).toContain('ก่อนหน้านี้');
    const entry = { id: 'i', kind: 'menu' as const, name: 'อเมริกาโน่', options: ['เย็น', 'คั่วเข้ม'], quantity: 1, unit: 'ที่', ownCup: true, consumerName: 'มิ้ว', createdAt: '2027-01-02T03:05:00Z', canCancel: true };
    expect(ownUseTitle(entry)).toBe('อเมริกาโน่ เย็น คั่วเข้ม 1 ที่'); expect(ownUseDetail(entry)).toBe('มิ้ว · 10:05 น. · แก้วส่วนตัว');
  });
  it('เหตุที่ของขาดมีสี่แบบตามแผน', () => { expect(COUNT_REASONS.map(reason => reason.id)).toEqual(['own_use', 'waste', 'bill', 'unknown']); expect(reasonText('waste')).toBe('หก เสีย หรือทิ้ง'); expect(reasonText(null)).toBe(''); });
});

describe('หน้าจอ', () => {
  const app = read('../App.tsx'); const screen = read('../src/OwnUse.tsx'); const stock = read('../src/Stock.tsx');
  it('ปุ่มอยู่ในหน้าเลือกวิธีจ่าย ขึ้นตามสวิตช์จากเซิร์ฟเวอร์ และไม่เรียกปิดบิล', () => {
    const pay = app.slice(app.indexOf("{sheet === 'payment' && <>"), app.indexOf('</ScrollView>', app.indexOf("{sheet === 'payment' && <>")));
    expect(pay).toContain('parity?.ownUse&&!isDemo&&!ownUseBlocked('); expect(pay).toContain('label="ใช้เอง"');
    expect(screen).not.toMatch(/checkout|'quote'|receivedSatang/); expect(app).toContain('ownUse={!!parity?.ownUse}');
  });
  it('ต้องแตะชื่อคนกินเอง ไม่เลือกให้ล่วงหน้า และยังไม่เลือก = กดบันทึกไม่ได้', () => {
    expect(screen.match(/useState<string \| null>\(null\)/g)!.length).toBeGreaterThanOrEqual(3); expect(screen).not.toMatch(/setPerson\([^)]*\.me/);
    expect(screen).toContain('disabled={busy || !name} onPress={save}'); expect(screen).toContain('disabled={busy || !name || !qty} onPress={save}');
  });
  it('บิลถูกล้างหลังเซิร์ฟเวอร์รับแล้วเท่านั้น', () => {
    expect(screen.indexOf("'own-use-save'")).toBeLessThan(screen.indexOf('await onSaved(')); expect(app).toContain('onSaved={finishOwnUse}');
  });
  it('ถามเหตุเมื่อนับได้น้อยกว่าในระบบเท่านั้น', () => { expect(stock).toContain('qty < item.onHand && <>'); expect(stock).toContain('short ? draft?.reason : undefined'); });
});
