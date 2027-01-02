import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { moreSections } from '../src/domain/more-menu';

const all = { approvals: true, attendance: true, leave: true, advance: true, finance: true, stock: true, ops: true, music: true, tables: true, kitchen: true, online: true, rider: true };
const ids = (sections: ReturnType<typeof moreSections>) => sections.flatMap(section => section.items.map(item => item.id));
describe('หน้าเพิ่มเติมแยกหมวด', () => {
  it('เมนูเดิมอยู่ครบ ไม่ซ้ำ และอยู่ถูกหมวด', () => {
    const sections = moreSections(all, { demo: false, ai: true });
    expect(ids(sections).sort()).toEqual(['advance', 'ai', 'approvals', 'attendance', 'cash', 'display', 'finance', 'home', 'kitchen', 'leave', 'music', 'online', 'ops', 'printers', 'rider', 'settings', 'stock', 'tables', 'tickets']);
    expect(Object.fromEntries(sections.map(s => [s.title, s.items.map(i => i.id)]))).toEqual({
      'ขายและออเดอร์': ['tables', 'online', 'kitchen', 'tickets', 'rider', 'ai'], 'เงิน': ['cash', 'finance'],
      'พนักงาน': ['ops', 'approvals', 'attendance', 'leave', 'advance'], 'ร้านและเครื่อง': ['stock', 'music', 'printers', 'display', 'home', 'settings'],
    });
  });
  it('ไม่มีสิทธิ์เห็นแค่เมนูพื้นฐาน และหมวดที่ว่างไม่ขึ้น', () => {
    for (const access of [null, undefined, {}]) {
      const sections = moreSections(access, { demo: false, ai: false });
      expect(ids(sections)).toEqual(['tickets', 'cash', 'printers', 'display', 'home', 'settings']); expect(sections.map(s => s.title)).not.toContain('พนักงาน');
    }
    for (const id of Object.keys(all)) expect(ids(moreSections({ [id]: true }, { demo: false, ai: false }))).toContain(id);
  });
  it('โหมดสาธิตซ่อนเมนูที่ต้องใช้ข้อมูลจริงเหมือนเดิม', () => {
    expect(ids(moreSections(all, { demo: true, ai: false }))).toEqual(['tables', 'online', 'kitchen', 'tickets', 'rider', 'cash', 'printers', 'home', 'settings']);
  });
  it('ระหว่างระบบทำงาน กดได้เฉพาะเมนูเดิมที่กดได้', () => {
    expect(moreSections(all, { demo: false, ai: true }).flatMap(s => s.items).filter(i => i.whileBusy).map(i => i.id)).toEqual(['printers', 'display', 'home', 'settings']);
    expect(readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')).toContain('<MoreMenu sections={moreSections(parity, { demo: isDemo, ai: FEATURES.ai })}');
  });
});
