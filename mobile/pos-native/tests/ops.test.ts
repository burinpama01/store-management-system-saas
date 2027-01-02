import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { answeredText, needsPhoto, opsGroups, parseMeasure, prepareAnswer, rangeText, runProgress, taskLine } from '../src/domain/ops';
import type { NativeOpsItem, NativeOpsTask } from '../../../src/modules/native-pos/ops-contracts';

const item = (over: Partial<NativeOpsItem> = {}): NativeOpsItem => ({
  id: 'i1', label: 'ล้างเครื่องชง', description: null, critical: false, valueType: 'check', unit: null, minValue: null, maxValue: null, photoRule: 'never',
  answer: null, value: null, note: null, hasPhoto: false, photoUrl: null, answeredByName: null, answeredTime: null, ...over,
});
const task = (over: Partial<NativeOpsTask> = {}): NativeOpsTask => ({ templateId: 't', name: 'เปิดบาร์', area: 'บาร์น้ำ', phaseLabel: 'เปิดร้าน', dueTime: null, overdue: false, mine: false, beforeClockOut: false, assignees: [], run: null, ...over });

describe('งานหน้าร้านในแอป', () => {
  it('แยกพื้นที่: ส่งของบาร์น้ำแล้วครัวยังค้าง และพื้นที่ที่มีงานตัวเองขึ้นก่อน', () => {
    const done = { id: 'r', submitted: true, answered: 3, total: 3, failed: 0, submittedByName: 'มายด์', submittedTime: '21:10' };
    const groups = opsGroups({ areas: [{ area: 'บาร์น้ำ', readiness: 'READY', label: 'พร้อม', reasons: [] }], tasks: [task({ run: done }), task({ templateId: 'k', area: 'ครัว', mine: true })] });
    expect(groups.map(group => [group.area, group.state?.label ?? null, group.tasks.map(value => value.run?.submitted ?? false)])).toEqual([['ครัว', null, [false]], ['บาร์น้ำ', 'พร้อม', [true]]]);
  });
  it('บอกสถานะรอบเดียวกันให้ทุกคน', () => {
    expect(taskLine(task())).toBe('ยังไม่เริ่ม');
    expect(taskLine(task({ run: { id: 'r', submitted: false, answered: 2, total: 5, failed: 1, submittedByName: null, submittedTime: null } }))).toBe('ทำแล้ว 2/5 ข้อ · ไม่ผ่าน 1 ข้อ');
    expect(taskLine(task({ run: { id: 'r', submitted: true, answered: 5, total: 5, failed: 0, submittedByName: 'คุณ', submittedTime: '21:10' } }))).toBe('ส่งแล้ว 21:10 น. โดยคุณ');
    expect(answeredText(item({ answeredByName: 'มิ้ว', answeredTime: '09:05' }))).toBe('ตอบโดยมิ้ว 09:05 น.');
  });
  it('ค่าที่วัด: ติดลบได้ ว่างกับตัวอักษรแยกกัน', () => {
    expect([parseMeasure('-18.5'), parseMeasure('−3'), parseMeasure(' '), parseMeasure('4')]).toEqual([-18.5, -3, null, 4]);
    for (const bad of ['เย็น', '1.2.3', '--1', '1e5']) expect(parseMeasure(bad)).toBeNaN();
    expect(rangeText(item({ minValue: 0, maxValue: 5, unit: '°C' }))).toBe('ช่วงที่ร้านกำหนด 0–5 °C'); expect(rangeText(item())).toBeNull();
  });
  it('ขาดเหตุผลหรือค่า บอกก่อนส่ง', () => {
    expect(prepareAnswer(item(), 'pass', '', '')).toEqual({ answer: 'pass', value: null, note: '' });
    expect(prepareAnswer(item(), 'fail', '', ' ท่อตัน ')).toEqual({ answer: 'fail', value: null, note: 'ท่อตัน' });
    expect(prepareAnswer(item(), 'na', '', ' ')).toHaveProperty('error'); expect(prepareAnswer(item({ critical: true }), 'fail', '', '')).toHaveProperty('error');
    const fridge = item({ valueType: 'number', critical: true, minValue: 0, maxValue: 5 });
    expect(prepareAnswer(fridge, 'pass', '', '')).toEqual({ error: 'กรอกค่าที่วัดได้ก่อน' }); expect(prepareAnswer(fridge, 'pass', 'x', '')).toEqual({ error: 'ค่าที่กรอกต้องเป็นตัวเลข' });
    expect(prepareAnswer(fridge, 'pass', '8', '')).toHaveProperty('error'); expect(prepareAnswer(fridge, 'pass', '8', 'ปรับตู้แล้ว')).toEqual({ answer: 'pass', value: 8, note: 'ปรับตู้แล้ว' });
    expect(prepareAnswer(fridge, 'na', '', 'ตู้ส่งซ่อม')).toEqual({ answer: 'na', value: null, note: 'ตู้ส่งซ่อม' });
  });
  it('ส่งได้เมื่อตอบครบและรูปที่บังคับมีครบ', () => {
    expect(needsPhoto(item({ photoRule: 'on_fail', answer: 'pass' }))).toBe(false); expect(needsPhoto(item({ photoRule: 'on_fail', answer: 'fail' }))).toBe(true);
    expect(runProgress([])).toMatchObject({ ready: false });
    expect(runProgress([item({ answer: 'pass' }), item()])).toEqual({ answered: 1, photos: 0, ready: false });
    expect(runProgress([item({ answer: 'pass', photoRule: 'always' })])).toEqual({ answered: 1, photos: 1, ready: false });
    expect(runProgress([item({ answer: 'pass', photoRule: 'always', hasPhoto: true })])).toMatchObject({ ready: true });
  });
  it('ทางเข้า: เมนู จุดแดง และจากหน้าลงเวลาที่ออกงานไม่ได้', () => {
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    expect(app).toContain("{tab === 'ops' && parity?.ops && !isDemo && <Ops"); expect(app).toContain("onOpenOps={parity?.ops ? () => openWork('ops') : undefined}");
    expect(app).toContain("'ops-badge'"); expect(app).toMatch(/MORE_TABS = \[.*'ops'/);
    expect(readFileSync(new URL('../src/Attendance.tsx', import.meta.url), 'utf8')).toContain("text: 'ไปทำเช็กลิสต์', onPress: onOpenOps");
  });
});
