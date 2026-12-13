import type { RefObject } from 'react';
import type { View } from 'react-native';
import { hasInk, rasterEscPos } from '../domain/raster';

/**
 * Captures a rendered paper view as ESC/POS raster bytes. Thai text is sent as an image so the
 * printer's built-in code pages do not matter. Throws before anything is sent to a printer.
 */
export async function captureRaster(view: RefObject<View | null>, dots: number, cut: boolean) {
  const { captureRef } = await import('react-native-view-shot');
  const { decode } = await import('fast-png');
  const { toByteArray } = await import('base64-js');
  let png: ReturnType<typeof decode>;
  try { png = decode(toByteArray(await captureRef(view, { result: 'base64', format: 'png', width: dots }))); }
  catch { throw new Error('เตรียมภาพใบพิมพ์ไม่สำเร็จ ยังไม่ได้ส่งไปที่เครื่องพิมพ์ กรุณาลองใหม่'); }
  if (png.width !== dots || png.palette) throw new Error('ภาพใบพิมพ์มีขนาดหรือรูปแบบไม่ตรงกับเครื่องพิมพ์');
  // A blank capture (seen with some off-screen/modal views) would feed empty paper; stop before sending.
  if (!hasInk(png)) throw new Error('ภาพใบพิมพ์ว่างเปล่า ยังไม่ได้ส่งไปที่เครื่องพิมพ์ ปิดแล้วเปิดใบเสร็จใหม่ก่อนลองอีกครั้ง');
  return rasterEscPos(png, cut);
}
