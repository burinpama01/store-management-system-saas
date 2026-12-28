import type { RefObject } from 'react';
import type { View } from 'react-native';
import { printStep } from '../domain/print-timing';
import { runPrintJob } from '../domain/printing';
import type { SavedLanPrinter } from '../domain/lan-printer';
import { captureRaster } from './capture';

/**
 * Captures a rendered paper view and sends it once to a LAN/WiFi ESC/POS printer.
 * Native bridges are loaded only when printing, so screens open even if a module is missing.
 */
export async function printViewToLan(view: RefObject<View | null>, printer: SavedLanPrinter, beforeSend?: () => Promise<void>) {
  const started = Date.now();
  const bytes = await captureRaster(view, printer.dots, printer.cut);
  const prepared = Date.now();
  const { sendTcp } = await import('./tcp');
  if (beforeSend) await beforeSend();
  const result = await runPrintJob(() => printStep('print', () => sendTcp(printer.host, printer.port, bytes)));
  // Timing for the test print screen: image preparation vs. network send.
  return { ...result, timing: { prepareMs: prepared - started, sendMs: Date.now() - prepared, bytes: bytes.length } };
}
