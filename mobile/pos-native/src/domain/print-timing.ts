/** เวลาของใบเสร็จล่าสุดบนเครื่องนี้ (มิลลิวินาที) — ไว้บอกว่าช้าที่ขั้นไหน อยู่ในหน่วยความจำจนปิดแอป */
export interface PrintTiming { load: number; paper: number; send: number }
let last: PrintTiming | null = null;
export const recordPrintTiming = (timing: PrintTiming) => { last = timing; };
export const lastPrintTiming = () => last;
const seconds = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1);
export function printTimingText(timing: PrintTiming | null): string | null {
  return timing && `ใบเสร็จล่าสุดใช้ ${seconds(timing.load + timing.paper + timing.send)} วินาที · โหลดบิล ${seconds(timing.load)} · จัดหน้า ${seconds(timing.paper)} · แปลงภาพและส่งพิมพ์ ${seconds(timing.send)}`;
}
