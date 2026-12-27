import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ info: vi.fn(), print: vi.fn(), raster: vi.fn(), ble: { ensure: vi.fn(), print: vi.fn() } }));
vi.mock('../modules/sunmi-printer', () => ({ sunmiNative: { info: m.info, print: m.print } }));
vi.mock('../src/printers/capture', () => ({ captureRaster: m.raster }));
vi.mock('../src/printers/ble', () => ({ getSharedBlePrinter: () => m.ble }));
import { printViewToBluetooth } from '../src/printers/bt-print';
import { btPrintMessage, btPrinterVia, parseSavedBtPrinter } from '../src/domain/bt-printer';
import { makeSunmiPrinter, SUNMI_PRINTER_ID, sunmiPaperDots, sunmiProblem } from '../src/domain/sunmi-printer';

const view = { current: null };
beforeEach(() => { vi.clearAllMocks(); m.info.mockResolvedValue({ state: 1, paper: 2 }); m.print.mockResolvedValue(undefined); m.raster.mockResolvedValue(Uint8Array.from([1, 2])); m.ble.print.mockResolvedValue({ confirmed: false }); });

it('prints a receipt on the built-in printer once, with a cut, and never touches Bluetooth', async () => {
  expect((await printViewToBluetooth(view, makeSunmiPrinter(576))).state).toBe('submitted');
  expect(m.print).toHaveBeenCalledTimes(1);
  expect([...m.print.mock.calls[0][0]]).toEqual([1, 2, 0x1d, 0x56, 0x42, 0]);
  expect(m.ble.ensure).not.toHaveBeenCalled();
});
it('does not send a cut to 58 mm models (no cutter)', async () => {
  await printViewToBluetooth(view, makeSunmiPrinter(384));
  expect([...m.print.mock.calls[0][0]]).toEqual([1, 2]);
});
it('keeps ordinary Bluetooth printers on the Bluetooth path', async () => {
  await printViewToBluetooth(view, { id: 'AA:BB', name: 'PT-210', dots: 384 });
  expect(m.ble.ensure).toHaveBeenCalledWith('AA:BB'); expect(m.ble.print).toHaveBeenCalledTimes(1);
  expect(m.info).not.toHaveBeenCalled(); expect(m.print).not.toHaveBeenCalled();
});
it('stops before sending when paper is out, the lid is open or there is no printer', async () => {
  for (const [info, text] of [[{ state: 4, paper: 2 }, 'กระดาษหมด'], [{ state: 6, paper: 2 }, 'ฝา'], [null, 'ไม่พบ']] as const) {
    m.info.mockResolvedValueOnce(info);
    await expect(printViewToBluetooth(view, makeSunmiPrinter(576))).rejects.toThrow(text);
  }
  expect(m.print).not.toHaveBeenCalled();
});
it('still prints on models that do not report a state, and never resends after a failure', async () => {
  m.info.mockResolvedValueOnce({ state: null, paper: null }); m.print.mockRejectedValueOnce(new Error('หลุด'));
  expect(await printViewToBluetooth(view, makeSunmiPrinter(576))).toEqual({ state: 'unknown', error: 'หลุด' });
  expect(m.print).toHaveBeenCalledTimes(1);
});
it('labels it as built-in, survives a reload, and maps paper size', () => {
  const p = parseSavedBtPrinter(JSON.stringify(makeSunmiPrinter(576)))!;
  expect(p.id).toBe(SUNMI_PRINTER_ID); expect(btPrinterVia(p)).toBe('เครื่องพิมพ์ในตัว'); expect(btPrinterVia({ id: 'AA' })).toBe('Bluetooth');
  expect(btPrintMessage('submitted', undefined, true)).not.toContain('Bluetooth');
  expect([1, 2, null].map(sunmiPaperDots)).toEqual([384, 576, 576]);
  expect([1, 8, null].map(sunmiProblem)).toEqual([null, null, null]);
});
it('a second call while the printer service is connecting waits instead of dropping that connection', () => {
  const kt = readFileSync(new URL('../modules/sunmi-printer/android/src/main/java/expo/modules/sunmiprinter/SunmiPrinterModule.kt', import.meta.url), 'utf8');
  const body = kt.slice(kt.indexOf('private fun withService'), kt.indexOf('private fun unbind'));
  expect(body.indexOf('val connecting = waiting.isNotEmpty()')).toBeLessThan(body.indexOf('waiting.add(once)'));
  expect(body.indexOf('if (!connecting) {')).toBeLessThan(body.indexOf('unbind(context)'));
});
