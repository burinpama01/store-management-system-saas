import type { RefObject } from 'react';
import type { View } from 'react-native';
import { fitToPrinterWidth, hasInk, rasterEscPos } from '../domain/raster';
import { installLatin1TextDecoder } from './text-decoder';

/**
 * Captures a rendered paper view as ESC/POS raster bytes. Thai text is sent as an image so the
 * printer's built-in code pages do not matter. Throws before anything is sent to a printer.
 */
export async function captureRaster(view: RefObject<View | null>, dots: number, cut: boolean) {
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
  if (!hasInk(png)) throw new Error('ภาพใบพิมพ์ว่างเปล่า ยังไม่ได้ส่งไปที่เครื่องพิมพ์ ปิดแล้วเปิดใบเสร็จใหม่ก่อนลองอีกครั้ง');
  return rasterEscPos(png, cut);
}
