import type { RefObject } from 'react';
import { Platform, type View } from 'react-native';
import { pngSize, receiptPdfHtml, receiptPdfPage } from '../domain/receipt-export';
import { runPrintJob } from '../domain/printing';
import { hasInk, fitToPrinterWidth } from '../domain/raster';
import { installLatin1TextDecoder } from './text-decoder';

/** เปิด dialog ระบบพิมพ์ตามผู้ใช้เลือก — ไม่ถือว่ากระดาษออกและไม่ fallback ให้เอง */
export async function printQuickViewToSystem(view: RefObject<View | null>, dots: 384 | 576, beforeSend: () => Promise<void>) {
  if (Platform.OS === 'web') throw new Error('เปิดระบบพิมพ์จากแอปบนอุปกรณ์จริง');
  const { captureRef } = await import('react-native-view-shot');
  const { toByteArray } = await import('base64-js');
  const { printAsync } = await import('expo-print');
  installLatin1TextDecoder();
  const { decode } = await import('fast-png');
  const image = await captureRef(view, { format: 'png', result: 'base64' });
  if (image.length > 3_000_000) throw new Error('เอกสารยาวเกินไปสำหรับระบบพิมพ์ ยังไม่ได้ส่งงาน');
  const size = pngSize(toByteArray(image.slice(0, 32)));
  if (!size || size.width < dots * 0.9) throw new Error('ภาพเอกสารไม่สมบูรณ์ ยังไม่ได้ส่งงาน');
  const png = decode(toByteArray(image));
  if (png.palette || !hasInk(fitToPrinterWidth(png as { width: number; height: number; channels: number; depth: number; data: ArrayLike<number> }, dots))) throw new Error('ภาพเอกสารว่างหรือไม่สมบูรณ์ ยังไม่ได้ส่งงาน');
  const page = receiptPdfPage(size);
  await beforeSend();
  return runPrintJob(async () => {
    await printAsync({ html: receiptPdfHtml(image), width: page.width, height: page.height });
    return { confirmed: false };
  });
}
