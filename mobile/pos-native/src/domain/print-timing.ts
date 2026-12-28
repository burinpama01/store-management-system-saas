/** เวลาของใบเสร็จล่าสุดบนเครื่องนี้ (มิลลิวินาที) — ไว้บอกว่าช้าที่ขั้นไหน อยู่ในหน่วยความจำจนปิดแอป */
export interface PrintTiming { load: number; paper: number; send: number; steps?: PrintSteps; converter?: Converter | null; fallbackReason?: string | null }
export type PrintStep = 'order' | 'claim' | 'logo' | 'connect' | 'capture' | 'convert' | 'print';
export type PrintSteps = Partial<Record<PrintStep, number>>;
/** native = แปลงภาพในโค้ดเครื่อง (เร็ว) · js = ทางสำรอง (ช้าบนเครื่อง POS) */
export type Converter = 'native' | 'js';
let last: PrintTiming | null = null; let steps: PrintSteps = {}; let converter: Converter | null = null; let reason: string | null = null;

export const startPrintSteps = () => { steps = {}; converter = null; reason = null; };
export const markConverter = (value: Converter, why: string | null = null) => { converter = value; reason = why; };
/** จับเวลาหนึ่งขั้น รวมเวลาที่พลาดแล้วลองทางถัดไปด้วย */
export async function printStep<T>(step: PrintStep, work: () => Promise<T>): Promise<T> {
  const owner = steps; const begun = Date.now();
  try { return await work(); } finally { owner[step] = (owner[step] ?? 0) + Date.now() - begun; }
}
export const recordPrintTiming = (timing: PrintTiming) => { last = { ...timing, steps: { ...steps }, converter, fallbackReason: reason }; };
export const lastPrintTiming = () => last;
const seconds = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1);
const LABELS: Array<[PrintStep, string]> = [['order', 'ข้อมูลบิล'], ['claim', 'QR แต้ม'], ['logo', 'โลโก้'], ['connect', 'ต่อเครื่องพิมพ์'], ['capture', 'ถ่ายภาพ'], ['convert', 'แปลงภาพ'], ['print', 'เครื่องพิมพ์รับงาน']];
export function printTimingText(timing: PrintTiming | null): string | null {
  if (!timing) return null;
  const detail = LABELS.filter(([step]) => timing.steps?.[step] !== undefined).map(([step, label]) => `${label} ${seconds(timing.steps![step]!)}${step === 'convert' && timing.converter === 'js' ? ` (ทางสำรอง${timing.fallbackReason ? `: ${timing.fallbackReason}` : ''})` : ''}`);
  return `ใบเสร็จล่าสุดใช้ ${seconds(timing.load + timing.paper + timing.send)} วินาที · โหลดบิล ${seconds(timing.load)} · จัดหน้า ${seconds(timing.paper)} · แปลงภาพและส่งพิมพ์ ${seconds(timing.send)}${detail.length ? `\nแยกขั้น: ${detail.join(' · ')}` : ''}`;
}
