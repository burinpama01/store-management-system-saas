import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs'; import ts from 'typescript'; import vm from 'node:vm';
import * as autoPrint from '../src/domain/auto-print';
import { receiptClaimVisible } from '../src/domain/loyalty';

const memory = () => { const m = new Map<string, string>(); return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); }, raw: m }; };

describe('auto print setting', () => {
  it('is off by default and stores the choice on this device', async () => {
    const s = memory();
    expect(await autoPrint.loadAutoPrint(s)).toBe(false);
    await autoPrint.saveAutoPrint(s, true);
    expect(s.raw.get(autoPrint.AUTO_PRINT_KEY)).toBe('1');
    expect(await autoPrint.loadAutoPrint(s)).toBe(true);
    await autoPrint.saveAutoPrint(s, false);
    expect(await autoPrint.loadAutoPrint(s)).toBe(false);
  });
  it('treats unreadable storage as off', async () => {
    expect(await autoPrint.loadAutoPrint({ getItem: async () => { throw new Error('x'); } })).toBe(false);
  });
  it('prints each paid bill at most once and never marks demo bills', () => {
    autoPrint.markAutoPrint('o1', true);
    expect(autoPrint.takeAutoPrint('o1')).toBe(false);
    autoPrint.markAutoPrint('o1', false);
    expect(autoPrint.takeAutoPrint('o1')).toBe(true);
    expect(autoPrint.takeAutoPrint('o1')).toBe(false);
  });
  it('picks WiFi when both printers are saved, else the one saved', () => {
    expect(autoPrint.autoPrintTarget({}, {})).toBe('lan');
    expect(autoPrint.autoPrintTarget(null, {})).toBe('bt');
    expect(autoPrint.autoPrintTarget(null, null)).toBeNull();
  });
  it('waits until setting, printers, payment and paper are ready', () => {
    const ok = { demo: false, enabled: true, printersLoaded: true, paid: true, busy: false, paperReady: true };
    expect(autoPrint.autoPrintReady(ok)).toBe(true);
    for (const patch of [{ demo: true }, { enabled: false }, { enabled: null }, { printersLoaded: false }, { paid: false }, { busy: true }, { paperReady: false }])
      expect(autoPrint.autoPrintReady({ ...ok, ...patch } as typeof ok)).toBe(false);
  });
  it('counts unknown results and errors as not printed', () => {
    expect(autoPrint.autoPrintFailed('unknown')).toBe(true);
    expect(autoPrint.autoPrintFailed('error')).toBe(true);
    expect(autoPrint.autoPrintFailed('submitted')).toBe(false);
    expect(autoPrint.autoPrintFailed('confirmed')).toBe(false);
  });
});

// Renders Receipt with a fake React (same harness as receipt-ui.test.ts) and runs its effects.
const order = { id: 'a', number: 'B001', status: 'paid', createdAt: '2026-10-08', subtotalSatang: 4500, discountSatang: 0, totalSatang: 4500, lines: [], payments: [] };
const lan = { host: '192.168.1.20', port: 9100, dots: 384, cut: true };
const bt = { id: 'AA:BB', name: 'PT-210', dots: 384 };
function mount(opts: { demo?: boolean; autoOn?: boolean | null; printer?: unknown; btPrinter?: unknown; autoFailed?: string | null; lanResult?: unknown }) {
  const exports: any = {}; const effects: Array<() => unknown> = []; const setters: any[] = [];
  // order, receipt, error, loading, now, printer, printing, printMessage, qrReady, btPrinter, logoReady, btLogoReady, boxWidth, exporting, autoOn, printersLoaded, autoFailed
  const states = [order, null, '', false, Date.now(), opts.printer ?? null, false, '', true, opts.btPrinter ?? null, false, false, 300, false, opts.autoOn ?? true, true, opts.autoFailed ?? null];
  let index = 0;
  const printViewToLan = vi.fn(async () => opts.lanResult ?? { state: 'submitted' });
  const printViewToBluetooth = vi.fn(async () => ({ state: 'submitted' }));
  const source = fs.readFileSync(new URL('../src/Receipt.tsx', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText, { exports, Promise, setTimeout, clearTimeout, require: (name: string) => {
    if (name === 'react') return { createElement: (type: any, props: any, ...children: any[]) => ({ type, props, children }), useState: () => { const set = vi.fn(); setters.push(set); return [states[index++], set]; }, useRef: (v: any) => ({ current: v }), useEffect: (fn: () => unknown) => { effects.push(fn); } };
    if (name === 'react-native') return { Text: 'Text', View: 'View', Image: 'Image', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator' };
    if (name === '@react-native-async-storage/async-storage') return { default: {} };
    if (name === './domain/lan-printer') return { loadLanPrinter: async () => null, lanPrinterLabel: () => 'lan', lanPrintMessage: () => '' };
    if (name === './domain/bt-printer') return { loadBtPrinter: async () => null,btPrinterVia:()=>'Bluetooth', btPrinterLabel: () => 'bt', btPrintMessage: () => '' };
    if (name === './printers/ReceiptPaper') return { ReceiptPaper: 'ReceiptPaper' };
    if (name === './printers/lan-print') return { printViewToLan };
    if (name === './printers/bt-print') return { printViewToBluetooth };
    if (name === './domain/auto-print') return autoPrint;
    if (name === './domain/loyalty') return { receiptClaimVisible };
    if (name === './domain/receipt-export') return { paperScale: () => 1 };
    if (name === './theme') return { theme: {} };
    throw Error(name);
  } });
  const tree = exports.Receipt({ orderId: 'a', request: vi.fn(), demo: !!opts.demo, storeName: 'ร้าน' });
  // The auto print effect is the last effect Receipt declares.
  const runAuto = () => effects[effects.length - 1]();
  return { tree, runAuto, printViewToLan, printViewToBluetooth, setAutoFailed: setters[16], setPrintMessage: setters[7] };
}
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const flatten = (n: any): any[] => !n ? [] : [n, ...(n.children ?? []).flat(Infinity).flatMap(flatten)];

describe('Receipt auto print', () => {
  beforeEach(() => { vi.useFakeTimers(); autoPrint.takeAutoPrint('a'); });
  afterEach(() => { vi.useRealTimers(); });

  it('prints once to the saved WiFi printer right after payment', async () => {
    autoPrint.markAutoPrint('a', false);
    const r = mount({ printer: lan, btPrinter: bt });
    r.runAuto(); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(r.printViewToLan).toHaveBeenCalledTimes(1);
    expect(r.printViewToBluetooth).not.toHaveBeenCalled();
    const again = mount({ printer: lan });
    again.runAuto(); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(again.printViewToLan).not.toHaveBeenCalled();
  });
  it('uses Bluetooth when only a Bluetooth printer is saved', async () => {
    autoPrint.markAutoPrint('a', false);
    const r = mount({ btPrinter: bt });
    r.runAuto(); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(r.printViewToBluetooth).toHaveBeenCalledTimes(1);
  });
  it('does not print when the switch is off, for bills not just paid, or in demo mode', async () => {
    autoPrint.markAutoPrint('a', false);
    const off = mount({ printer: lan, autoOn: false });
    off.runAuto(); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(off.printViewToLan).not.toHaveBeenCalled();
    // Turning it off drops the pending bill, so turning it on later does not print an old bill.
    expect(autoPrint.takeAutoPrint('a')).toBe(false);
    const notFresh = mount({ printer: lan });
    notFresh.runAuto(); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(notFresh.printViewToLan).not.toHaveBeenCalled();
    autoPrint.markAutoPrint('a', false);
    const demo = mount({ printer: lan, demo: true });
    demo.runAuto(); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(demo.printViewToLan).not.toHaveBeenCalled();
  });
  it('does not print again after the cashier already pressed print', async () => {
    autoPrint.markAutoPrint('a', false);
    const r = mount({ printer: lan });
    const button = flatten(r.tree).find(n => n.props?.accessibilityLabel === 'พิมพ์ใบเสร็จผ่าน WiFi');
    button.props.onPress(); await flush();
    expect(r.printViewToLan).toHaveBeenCalledTimes(1);
    r.runAuto(); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(r.printViewToLan).toHaveBeenCalledTimes(1);
  });
  it('tells the cashier when no printer is saved instead of failing silently', async () => {
    autoPrint.markAutoPrint('a', false);
    const r = mount({});
    r.runAuto(); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(r.setPrintMessage).toHaveBeenCalledWith(expect.stringContaining('ยังไม่ได้บันทึกเครื่องพิมพ์'));
    expect(r.setAutoFailed).not.toHaveBeenCalledWith(expect.anything());
  });
  it('flags a failed auto print so the retry banner shows', async () => {
    autoPrint.markAutoPrint('a', false);
    const r = mount({ printer: lan, lanResult: { state: 'unknown', error: 'timeout' } });
    r.runAuto(); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(r.setAutoFailed).toHaveBeenCalledWith('lan');
  });
  it('shows the failure notice with a reprint button', () => {
    const nodes = flatten(mount({ printer: lan, autoFailed: 'lan' }).tree);
    const retry = nodes.find(n => n.props?.accessibilityLabel === 'พิมพ์ใบเสร็จใหม่');
    expect(retry).toBeTruthy();
    expect(retry.props.disabled).toBe(false);
    const text = nodes.filter(n => n.type === 'Text').map(n => n.children.flat(Infinity).join('')).join(' ');
    expect(text).toContain('พิมพ์ใบเสร็จอัตโนมัติไม่ออก');
    expect(flatten(mount({ printer: lan }).tree).some(n => n.props?.accessibilityLabel === 'พิมพ์ใบเสร็จใหม่')).toBe(false);
  });
});
