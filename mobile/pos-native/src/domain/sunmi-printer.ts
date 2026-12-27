import { makeBtPrinter, type SavedBtPrinter } from './bt-printer';
import type { PaperDots } from './lan-printer';

/** บันทึกในช่องเดียวกับเครื่องพิมพ์ Bluetooth ทุกจุดที่พิมพ์ใบเสร็จจึงใช้ได้ทันที */
export const SUNMI_PRINTER_ID = 'sunmi:built-in';
export const isSunmiPrinter = (printer: { id: string } | null | undefined) => printer?.id === SUNMI_PRINTER_ID;
export const makeSunmiPrinter = (dots: number): SavedBtPrinter => makeBtPrinter(SUNMI_PRINTER_ID, 'เครื่องพิมพ์ในตัว SUNMI', dots);
/** บริการของ SUNMI ตอบ 1 = กระดาษ 58 mm นอกนั้น 80 mm (ค่าปกติของเครื่องตั้งโต๊ะ เช่น T2) */
export const sunmiPaperDots = (paper: number | null): PaperDots => paper === 1 ? 384 : 576;
/** SUNMI: ป้อนกระดาษแล้วตัด (GS V B 0) — มีเฉพาะรุ่น 80 mm */
export const SUNMI_CUT = [0x1d, 0x56, 0x42, 0x00] as const;

const problems: Record<number, string> = {
  2: 'เครื่องพิมพ์ในตัวกำลังเริ่มทำงาน รอสักครู่แล้วลองใหม่',
  3: 'ติดต่อเครื่องพิมพ์ในตัวไม่ได้ ปิดแล้วเปิดเครื่องใหม่',
  4: 'กระดาษหมด ใส่กระดาษแล้วลองใหม่',
  5: 'หัวพิมพ์ร้อนเกินไป รอให้เย็นแล้วลองใหม่',
  6: 'ฝาเครื่องพิมพ์เปิดอยู่ ปิดฝาแล้วลองใหม่',
  7: 'ใบมีดตัดกระดาษติดขัด ตรวจเครื่องพิมพ์',
  505: 'ไม่พบเครื่องพิมพ์ในตัวเครื่องนี้',
};
/** ข้อความเมื่อพิมพ์ไม่ได้ · null = พร้อม หรือรุ่นนี้ไม่บอกสถานะ (ลองพิมพ์ได้) */
export const sunmiProblem = (state: number | null): string | null => state === null ? null : problems[state] ?? null;
