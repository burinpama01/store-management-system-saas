import type { RefObject } from 'react';
import type { View } from 'react-native';
import { sunmiNative } from '../../modules/sunmi-printer';
import type { SavedBtPrinter } from '../domain/bt-printer';
import { printStep } from '../domain/print-timing';
import { runPrintJob } from '../domain/printing';
import { SUNMI_CUT, sunmiProblem } from '../domain/sunmi-printer';
import { captureRaster } from './capture';

const withCut = (raster: Uint8Array) => { const bytes = new Uint8Array(raster.length + SUNMI_CUT.length); bytes.set(raster); bytes.set(SUNMI_CUT, raster.length); return bytes; };

/** ตรวจกระดาษ/ฝาก่อนส่ง แล้วส่งครั้งเดียว ไม่ส่งซ้ำเอง */
export async function printViewToSunmi(view: RefObject<View | null>, printer: SavedBtPrinter, beforeSend?: () => Promise<void>) {
  const info = await printStep('connect', () => sunmiNative.info());
  if (!info) throw new Error('ไม่พบเครื่องพิมพ์ในตัวของ SUNMI บนเครื่องนี้ ยังไม่ได้ส่งงานพิมพ์');
  const problem = sunmiProblem(info.state);
  if (problem) throw new Error(`${problem} · ยังไม่ได้ส่งงานพิมพ์`);
  const raster = await captureRaster(view, printer.dots, false);
  const bytes = printer.dots === 576 ? withCut(raster) : raster;
  if (beforeSend) await beforeSend();
  return runPrintJob(async () => { await printStep('print', () => sunmiNative.print(bytes)); return { confirmed: false }; });
}
