import type { RefObject } from 'react';
import type { View } from 'react-native';
import { printStep } from '../domain/print-timing';
import { runPrintJob } from '../domain/printing';
import type { SavedBtPrinter } from '../domain/bt-printer';
import { isSunmiPrinter } from '../domain/sunmi-printer';
import { captureRaster } from './capture';

/**
 * Captures a rendered paper view and sends it once to the saved Bluetooth printer, reconnecting
 * first if the printer went to sleep. Never resends automatically: a partial job may have printed.
 */
export async function printViewToBluetooth(view: RefObject<View | null>, printer: SavedBtPrinter, beforeSend?: () => Promise<void>) {
  if (isSunmiPrinter(printer)) return (await import('./sunmi')).printViewToSunmi(view, printer, beforeSend);
  const { getSharedBlePrinter } = await import('./ble');
  const driver = getSharedBlePrinter();
  // Connect first: fail fast when the printer is off, before rendering the image.
  await printStep('connect', () => driver.ensure(printer.id));
  // Most 58/80 mm Bluetooth printers have no cutter; feed paper instead.
  const bytes = await captureRaster(view, printer.dots, false);
  if (beforeSend) await beforeSend();
  return runPrintJob(() => printStep('print', () => driver.print(bytes, printer.dots)));
}
