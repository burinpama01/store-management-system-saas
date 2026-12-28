import type { RefObject } from 'react';
import type { View } from 'react-native';
import { posDevice } from '../../modules/pos-device';
import { markConverter, printStep } from '../domain/print-timing';
import { fitToPrinterWidth, hasInk, rasterEscPos } from '../domain/raster';
import { installLatin1TextDecoder } from './text-decoder';

/**
 * Captures a rendered paper view as ESC/POS raster bytes. Thai text is sent as an image so the
 * printer's built-in code pages do not matter. Throws before anything is sent to a printer.
 */
const BLANK = 'ภาพใบพิมพ์ว่างเปล่า ยังไม่ได้ส่งไปที่เครื่องพิมพ์ ปิดแล้วเปิดใบเสร็จใหม่ก่อนลองอีกครั้ง';

/** Android: แปลงภาพในโค้ดเครื่อง (ใน JS เครื่อง CPU ช้าใช้หลายวินาทีต่อใบ) · ข้อความ = เหตุที่ต้องใช้ทาง JS เดิม */
async function nativeRaster(view: RefObject<View | null>, dots: number, cut: boolean): Promise<Uint8Array | string> {
  if (!posDevice.raster) return 'ไม่มีตัวแปลงในเครื่อง';
  const failed: string[] = [];
  const { captureRef, releaseCapture } = await import('react-native-view-shot');
  // ไลบรารีถ่ายภาพไม่ย่อให้เมื่อส่งแค่ width: ภาพกว้างตามความหนาแน่นจอ (T2 = 1.5 เท่า) ตัวแปลงในเครื่องย่อเอง
  // raw ไม่ต้องบีบ PNG (ช้าบน CPU ของเครื่อง POS) · อ่าน raw ไม่ได้ค่อยใช้ png
  for (const format of ['raw', 'png'] as const) {
    let file: string | undefined;
    try {
      file = await printStep('capture', () => captureRef(view, { result: 'tmpfile', format }));
      const uri = file; const bytes = await printStep('convert', () => posDevice.raster!(uri, dots, cut));
      markConverter('native'); return bytes;
    } catch (error) { if ((error as { code?: string })?.code === 'ERR_BLANK') throw new Error(BLANK); failed.push(`${format} ${(error as { code?: string })?.code ?? 'ERR'}`); }
    finally { if (file) releaseCapture(file); }
  }
  return failed.join(', ');
}

export async function captureRaster(view: RefObject<View | null>, dots: number, cut: boolean) {
  const fast = await nativeRaster(view, dots, cut);
  if (typeof fast !== 'string') return fast;
  markConverter('js', fast);
  return printStep('convert', () => jsRaster(view, dots, cut));
}

async function jsRaster(view: RefObject<View | null>, dots: number, cut: boolean) {
  // Primary guard is in index.ts; repeated here (before any import) as defense in depth:
  // fast-png creates a Latin-1 TextDecoder when it loads (see text-decoder.ts).
  installLatin1TextDecoder();
  const { captureRef } = await import('react-native-view-shot');
  const { decode } = await import('fast-png');
  const { toByteArray } = await import('base64-js');
  let captured: ReturnType<typeof decode>;
  try { captured = decode(toByteArray(await captureRef(view, { result: 'base64', format: 'png', width: dots }))); }
  catch { throw new Error('เตรียมภาพใบพิมพ์ไม่สำเร็จ ยังไม่ได้ส่งไปที่เครื่องพิมพ์ กรุณาลองใหม่'); }
  if (captured.palette) throw new Error('ภาพใบพิมพ์มีขนาดหรือรูปแบบไม่ตรงกับเครื่องพิมพ์');
  // iOS captures at screen scale (2x/3x): shrink to the printer's dot width.
  const png = fitToPrinterWidth(captured as { width: number; height: number; channels: number; depth: number; data: ArrayLike<number> }, dots);
  // A blank capture (seen with some off-screen/modal views) would feed empty paper; stop before sending.
  if (!hasInk(png)) throw new Error(BLANK);
  return rasterEscPos(png, cut);
}
