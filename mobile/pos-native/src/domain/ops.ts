import type { NativeOpsAnswer, NativeOpsItem, NativeOpsTask, NativeOpsToday } from '../../../../src/modules/native-pos/ops-contracts';

/** เปิดหน้าค้างไว้: ดึงใหม่ทุก 30 วิ ให้เห็นข้อที่อีกคนในรอบเดียวกันเพิ่งตอบ */
export const OPS_POLL_MS = 30_000;
/** จุดแดงเช็กลิสต์ของตัวเองที่ยังไม่ส่ง */
export const OPS_BADGE_POLL_MS = 5 * 60_000;
export const ANSWER_LABEL: Record<NativeOpsAnswer, string> = { pass: 'ผ่าน', fail: 'ไม่ผ่าน', na: 'ไม่เกี่ยว' };

/** แยกตามพื้นที่ (บาร์น้ำ ครัว …) — แต่ละพื้นที่ส่งของตัวเอง ไม่ปิดงานแทนกัน · พื้นที่ที่มีงานของตัวเองขึ้นก่อน */
export function opsGroups(data: Pick<NativeOpsToday, 'areas' | 'tasks'>) {
  const names = [...new Set(data.tasks.map(task => task.area))];
  const groups = names.map(area => ({ area, state: data.areas.find(value => value.area === area) ?? null, tasks: data.tasks.filter(task => task.area === area) }));
  return [...groups.filter(group => group.tasks.some(task => task.mine)), ...groups.filter(group => !group.tasks.some(task => task.mine))];
}

export function taskLine(task: NativeOpsTask): string {
  const { run } = task;
  if (!run) return 'ยังไม่เริ่ม';
  const state = run.submitted ? `ส่งแล้ว${run.submittedTime ? ` ${run.submittedTime} น.` : ''}${run.submittedByName ? ` โดย${run.submittedByName}` : ''}` : `ทำแล้ว ${run.answered}/${run.total} ข้อ`;
  return run.failed ? `${state} · ไม่ผ่าน ${run.failed} ข้อ` : state;
}

export const rangeText = (item: Pick<NativeOpsItem, 'minValue' | 'maxValue' | 'unit'>) =>
  item.minValue === null && item.maxValue === null ? null : `ช่วงที่ร้านกำหนด ${item.minValue ?? '…'}–${item.maxValue ?? '…'}${item.unit ? ` ${item.unit}` : ''}`;
export const needsPhoto = (item: Pick<NativeOpsItem, 'photoRule' | 'answer'>) => item.photoRule === 'always' || (item.photoRule === 'on_fail' && item.answer === 'fail');

/** ค่าที่วัด: ติดลบได้ (ตู้แช่แข็ง) · ว่าง = null · ไม่ใช่ตัวเลข = NaN */
export function parseMeasure(text: string): number | null {
  const clean = text.replace(/[,\s]/g, '').replace('−', '-');
  if (!clean) return null;
  return /^-?\d{1,7}(\.\d{0,4})?$/.test(clean) ? Number(clean) : NaN;
}

/** ตรวจก่อนส่ง (เซิร์ฟเวอร์ตรวจซ้ำ) — คืนข้อความบอกสิ่งที่ขาด หรือคำตอบที่พร้อมส่ง */
export function prepareAnswer(item: NativeOpsItem, answer: NativeOpsAnswer, valueText: string, note: string): { error: string } | { answer: NativeOpsAnswer; value: number | null; note: string } {
  const text = note.trim();
  const value = item.valueType === 'number' && answer !== 'na' ? parseMeasure(valueText) : null;
  if (item.valueType === 'number' && answer !== 'na') {
    if (value === null) return { error: 'กรอกค่าที่วัดได้ก่อน' };
    if (Number.isNaN(value)) return { error: 'ค่าที่กรอกต้องเป็นตัวเลข' };
  }
  if (answer === 'na' && !text) return { error: 'ใส่เหตุผลที่ไม่เกี่ยวก่อน' };
  const outOfRange = value !== null && ((item.minValue !== null && value < item.minValue) || (item.maxValue !== null && value > item.maxValue));
  if (item.critical && (answer === 'fail' || outOfRange) && !text) {
    return { error: outOfRange ? 'ค่าเกินช่วงที่ร้านกำหนด ใส่หมายเหตุว่าเกิดอะไรขึ้นและทำอะไรไปแล้ว' : 'ข้อสำคัญไม่ผ่าน ใส่หมายเหตุว่าเกิดอะไรขึ้นและทำอะไรไปแล้ว' };
  }
  return { answer, value, note: text };
}

/** พร้อมส่งหรือยัง: ตอบครบและรูปที่บังคับมีครบ */
export function runProgress(items: NativeOpsItem[]) {
  const answered = items.filter(item => item.answer !== null).length;
  const photos = items.filter(item => needsPhoto(item) && !item.hasPhoto).length;
  return { answered, photos, ready: items.length > 0 && answered === items.length && photos === 0 };
}

export const answeredText = (item: NativeOpsItem) => (item.answeredByName ? `ตอบโดย${item.answeredByName}${item.answeredTime ? ` ${item.answeredTime} น.` : ''}` : null);
