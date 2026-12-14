import type { RefObject } from 'react';
import type { View } from 'react-native';
import { runPrintJob } from '../domain/printing';
import type { SavedLanPrinter } from '../domain/lan-printer';
import { captureRaster } from './capture';

/**
 * Captures a rendered paper view and sends it once to a LAN/WiFi ESC/POS printer.
 * Native bridges are loaded only when printing, so screens open even if a module is missing.
 */
export async function printViewToLan(view: RefObject<View | null>, printer: SavedLanPrinter) {
  const bytes = await captureRaster(view, printer.dots, printer.cut);
  const { sendTcp } = await import('./tcp');
  return runPrintJob(() => sendTcp(printer.host, printer.port, bytes));
}
