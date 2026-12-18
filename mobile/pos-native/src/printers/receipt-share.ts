import type { RefObject } from 'react';
import { Image, PixelRatio, Platform, Share, type View } from 'react-native';
import { pngSize, receiptFileName, receiptPdfHtml, receiptPdfPage } from '../domain/receipt-export';

/**
 * Sends the on-screen receipt paper to the share sheet (iOS/Android) as a PNG image or an 80 mm PDF,
 * for customers who want a file (LINE, AirDrop, Save to Files/Photos, email). Captured at the
* screen's pixel density, so the file is sharper than the printed slip. Native modules load lazily.
 */

/**
 * iOS: share sheet takes a file URL (LINE, AirDrop, Files, Photos).
 * Android: Share only carries text, so a file goes through expo-sharing (content:// via its FileProvider).
 */
async function shareFile(uri: string, mimeType: 'image/png' | 'application/pdf') {
  if (Platform.OS !== 'android') return Share.share({ url: uri });
  const Sharing = await import('expo-sharing');
  if (!(await Sharing.isAvailableAsync())) throw new Error('อุปกรณ์นี้ส่งไฟล์ไม่ได้');
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: 'ส่งใบเสร็จ' });
  return { action: Share.sharedAction };
}

/** Refuse files cut short: the capture must be the whole paper width at screen density. */
function checkWidth(width: number, dots: number) {
  if (width < dots * PixelRatio.get() * 0.9) throw new Error('ภาพใบเสร็จไม่ครบ กรุณาปิดแล้วเปิดใบเสร็จใหม่ก่อนลองอีกครั้ง');
}

export async function shareReceiptImage(view: RefObject<View | null>, orderNumber: string, dots: number) {
  const { captureRef } = await import('react-native-view-shot');
  let uri: string;
  try { uri = await captureRef(view, { format: 'png', result: 'tmpfile', fileName: receiptFileName(orderNumber) }); }
  catch { throw new Error('สร้างรูปใบเสร็จไม่สำเร็จ กรุณาลองใหม่'); }
  const width = await new Promise<number>((resolve, reject) => Image.getSize(uri, w => resolve(w), () => reject(new Error('สร้างรูปใบเสร็จไม่สำเร็จ กรุณาลองใหม่'))));
  checkWidth(width, dots);
  return shareFile(uri, 'image/png');
}

export async function shareReceiptPdf(view: RefObject<View | null>, dots: number) {
  const { captureRef } = await import('react-native-view-shot');
  const { toByteArray } = await import('base64-js');
  let base64: string;
  try { base64 = await captureRef(view, { format: 'png', result: 'base64' }); }
  catch { throw new Error('สร้างไฟล์ PDF ไม่สำเร็จ กรุณาลองใหม่'); }
  // ~3 MB of base64 is far beyond a normal receipt; a bigger page risks running iOS out of memory.
  if (base64.length > 3_000_000) throw new Error('ใบเสร็จยาวเกินไปสำหรับ PDF กรุณาส่งเป็นรูปภาพแทน');
  const size = pngSize(toByteArray(base64.slice(0, 32)));
  if (!size) throw new Error('สร้างไฟล์ PDF ไม่สำเร็จ กรุณาลองใหม่');
  checkWidth(size.width, dots);
  const { printToFileAsync } = await import('expo-print');
  const page = receiptPdfPage(size);
  const { uri } = await printToFileAsync({ html: receiptPdfHtml(base64), width: page.width, height: page.height, margins: { left: 0, top: 0, right: 0, bottom: 0 } });
  return shareFile(uri, 'application/pdf');
}
