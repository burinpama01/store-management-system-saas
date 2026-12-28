import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  raster: vi.fn(), tcp: vi.fn(), ble: { ensure: vi.fn(), print: vi.fn() }, sunmiInfo: vi.fn(), sunmiPrint: vi.fn(),
}));
vi.mock('../src/printers/capture', () => ({ captureRaster: m.raster }));
vi.mock('../src/printers/tcp', () => ({ sendTcp: m.tcp }));
vi.mock('../src/printers/ble', () => ({ getSharedBlePrinter: () => m.ble }));
vi.mock('../modules/sunmi-printer', () => ({ sunmiNative: { info: m.sunmiInfo, print: m.sunmiPrint } }));
import { printViewToLan } from '../src/printers/lan-print';
import { printViewToBluetooth } from '../src/printers/bt-print';
import { makeSunmiPrinter } from '../src/domain/sunmi-printer';

const view = { current: null };
const lan = { host: '192.168.1.100', port: 9100, dots: 384 as const, cut: false };
const bt = { id: 'AA:BB', name: 'test', dots: 384 as const };
const bytes = Uint8Array.of(1, 2, 3);
beforeEach(() => {
  vi.clearAllMocks(); m.raster.mockResolvedValue(bytes); m.tcp.mockResolvedValue({ confirmed: false });
  m.ble.ensure.mockResolvedValue(undefined); m.ble.print.mockResolvedValue({ confirmed: false });
  m.sunmiInfo.mockResolvedValue({ state: 1, paper: 2 }); m.sunmiPrint.mockResolvedValue(undefined);
});
describe('table quick print final freshness gate on local routes', () => {
  it('aborts stale LAN snapshot after rendering but before a single byte leaves', async () => {
    const validate = vi.fn(async () => { throw new Error('stale'); });
    await expect(printViewToLan(view, lan, validate)).rejects.toThrow('stale');
    expect(m.raster).toHaveBeenCalledOnce();
    expect(m.raster.mock.invocationCallOrder[0]).toBeLessThan(validate.mock.invocationCallOrder[0]);
    expect(m.tcp).not.toHaveBeenCalled();
  });
  it('aborts stale Bluetooth and SUNMI after rendering but before a printer sends', async () => {
    const validate = vi.fn(async () => { throw new Error('stale'); });
    await expect(printViewToBluetooth(view, bt, validate)).rejects.toThrow('stale');
    await expect(printViewToBluetooth(view, makeSunmiPrinter(576), validate)).rejects.toThrow('stale');
    expect(validate).toHaveBeenCalledTimes(2); expect(m.ble.print).not.toHaveBeenCalled(); expect(m.sunmiPrint).not.toHaveBeenCalled();
  });
  it('validates once, sends only once, and never retries or falls back on ambiguous respond', async () => {
    const validate = vi.fn(async () => {});
    m.tcp.mockRejectedValueOnce(new Error('lost'));
    expect(await printViewToLan(view, lan, validate)).toMatchObject({ state: 'unknown', error: 'lost' });
    expect(m.tcp).toHaveBeenCalledTimes(1); expect(m.ble.print).not.toHaveBeenCalled();
    m.ble.print.mockRejectedValueOnce(new Error('lost'));
    expect(await printViewToBluetooth(view, bt, validate)).toEqual({ state: 'unknown', error: 'lost' });
    expect(m.ble.print).toHaveBeenCalledTimes(1);
    m.sunmiPrint.mockRejectedValueOnce(new Error('lost'));
    expect(await printViewToBluetooth(view, makeSunmiPrinter(384), validate)).toEqual({ state: 'unknown', error: 'lost' });
    expect(m.sunmiPrint).toHaveBeenCalledTimes(1); expect(validate).toHaveBeenCalledTimes(3);
  });
});
