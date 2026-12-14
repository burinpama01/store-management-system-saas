import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { addLine, emptyDraft, restoreDraft } from '../src/domain/cart';
import { checkoutLines, clearPasses, localTotalSatang, nextPrep, onlineActionNeeds, parseBaht, passCreditsUsed, printStationTickets, setLinePass, stationSummaryText } from '../src/domain/parity';
import type { NativeStationTicket } from '../../../src/modules/native-pos/parity-contracts';

const pass = '40000000-0000-4000-8000-000000000004';
const line = { key: 'latte', productId: 'p1', name: 'ลาเต้', quantity: 2, unitSatang: 6500, variantId: null, optionIds: [], note: '', choiceLabel: '' };
const draft = () => addLine(addLine(emptyDraft('s', 'u'), line), { ...line, key: 'cake', productId: 'p2', name: 'เค้ก', quantity: 1, unitSatang: 9000 });

describe('pass lines', () => {
  it('excludes pass lines from the local total and sends passId to the server', () => {
    const next = setLinePass(draft(), 'latte', pass);
    expect(localTotalSatang(next)).toBe(9000);
    expect(checkoutLines(next.lines)[0]).toEqual({ productId: 'p1', variantId: null, optionIds: [], quantity: 2, note: '', passId: pass });
    expect(checkoutLines(next.lines)[1]).not.toHaveProperty('passId');
    expect(passCreditsUsed(next, pass)).toBe(2);
  });
  it('uses a distinct key so a later full-price add does not merge into the pass line', () => {
    const next = addLine(setLinePass(draft(), 'latte', pass), line);
    expect(next.lines.filter(item => item.productId === 'p1').map(item => item.passId ?? null)).toEqual([pass, null]);
    expect(() => setLinePass(next, `pass:${pass}|latte`, null)).toThrow('มีรายการนี้แบบเดียวกันอยู่แล้ว');
  });
  it('round-trips through storage and rejects a malformed pass id', () => {
    const next = setLinePass(draft(), 'latte', pass);
    expect(restoreDraft(JSON.stringify(next), 's', 'u')?.lines[0].passId).toBe(pass);
    expect(restoreDraft(JSON.stringify({ ...next, lines: [{ ...next.lines[0], passId: 'x' }] }), 's', 'u')).toBeNull();
    expect(() => setLinePass(draft(), 'latte', 'x')).toThrow('แพ็กไม่ถูกต้อง');
  });
  it('clears every pass when the member changes', () => {
    const cleared = clearPasses(setLinePass(draft(), 'latte', pass));
    expect(cleared.lines.every(item => !item.passId)).toBe(true);
    expect(cleared.lines[0].key).toBe('latte');
    expect(localTotalSatang(cleared)).toBe(22000);
  });
});

describe('queue rules', () => {
  it('follows the kitchen board order', () => {
    expect(nextPrep('new')?.to).toBe('preparing'); expect(nextPrep('preparing')?.to).toBe('ready'); expect(nextPrep('ready')?.to).toBe('served'); expect(nextPrep('served')).toBeNull();
  });
  it('asks for a rider, COD method or reason only where the web asks', () => {
    expect(onlineActionNeeds({ paymentMethod: 'cod', status: 'ready' }, 'out_for_delivery')).toBe('rider');
    expect(onlineActionNeeds({ paymentMethod: 'cod', status: 'out_for_delivery' }, 'completed')).toBe('cod');
    expect(onlineActionNeeds({ paymentMethod: 'beam', status: 'out_for_delivery' }, 'completed')).toBeNull();
    expect(onlineActionNeeds({ paymentMethod: 'beam', status: 'paid' }, 'refund_pending')).toBe('reason');
  });
  it('parses baht strictly', () => { expect(parseBaht('120.5')).toBe(12050); expect(parseBaht('1e3')).toBeNull(); expect(parseBaht('-1')).toBeNull(); });
});

const ticket = (station: string): NativeStationTicket => ({ sourceKey: `station_ticket:o:${station}`, stationName: station, orderNumber: '1', tableLabel: null, printedAt: '2026-12-14T00:00:00Z', items: [] });
const printer = { id: 'p', host: '192.168.1.20', port: 9100 };
describe('station ticket printing', () => {
  it('skips tickets another screen already claimed and reports each printed ticket', async () => {
    const report = vi.fn().mockResolvedValue(undefined);
    const print = vi.fn().mockResolvedValue({ outcome: 'printed', error: null });
    const claim = vi.fn().mockResolvedValueOnce({ mode: 'direct', claim: 'mine', printer }).mockResolvedValueOnce({ mode: 'direct', claim: 'taken', status: 'printed' });
    const summary = await printStationTickets([ticket('บาร์'), ticket('ครัว')], { claim, print, report });
    expect(summary).toMatchObject({ printed: 1, skipped: 1 });
    expect(print).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith('station_ticket:o:บาร์', 'printed', null, false);
  });
  it('fails over to the front printer only when nothing reached the station printer', async () => {
    const report = vi.fn().mockResolvedValue(undefined);
    const print = vi.fn().mockResolvedValueOnce({ outcome: 'failed', error: 'ต่อไม่ติด' }).mockResolvedValueOnce({ outcome: 'printed', error: null });
    const claim = vi.fn().mockResolvedValue({ mode: 'direct', claim: 'mine', printer, fallbackPrinter: { id: 'f', host: '192.168.1.30', port: 9100 } });
    const summary = await printStationTickets([ticket('บาร์')], { claim, print, report });
    expect(print.mock.calls[1][2]).toBe(true);
    expect(summary.failover).toEqual(['บาร์']);
    expect(report).toHaveBeenCalledWith('station_ticket:o:บาร์', 'printed', null, true);
  });
  it('never resends an uncertain ticket to the backup printer', async () => {
    const report = vi.fn().mockResolvedValue(undefined);
    const print = vi.fn().mockResolvedValue({ outcome: 'unknown', error: 'ไม่ทราบผลการพิมพ์' });
    const summary = await printStationTickets([ticket('บาร์')], { claim: vi.fn().mockResolvedValue({ mode: 'direct', claim: 'mine', printer, fallbackPrinter: printer }), print, report });
    expect(print).toHaveBeenCalledTimes(1);
    expect(summary.uncertain).toEqual(['บาร์']);
    expect(report).toHaveBeenCalledWith('station_ticket:o:บาร์', 'unknown', 'ไม่ทราบผลการพิมพ์', false);
    expect(stationSummaryText(summary)).toContain('ตรวจที่ครัวก่อนพิมพ์ซ้ำ');
  });
  it('reports USB printers as failed without sending anything', async () => {
    const report = vi.fn().mockResolvedValue(undefined); const print = vi.fn();
    const summary = await printStationTickets([ticket('บาร์')], { claim: vi.fn().mockResolvedValue({ mode: 'direct', claim: 'mine', printer: { id: 'usb', usb: {} } }), print, report });
    expect(print).not.toHaveBeenCalled();
    expect(summary.failed[0].error).toContain('USB');
    expect(report).toHaveBeenCalledWith('station_ticket:o:บาร์', 'failed', expect.stringContaining('USB'), false);
  });
});

describe('app wiring', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  it('shows new screens only when the server enables them for this store', () => {
    expect(app).toContain("(id === 'tables' && !!parity?.tables)");
    expect(app).toContain("(id === 'online' && !!parity?.online)");
    expect(app).toContain("{tab === 'kitchen' && parity?.kitchen && <KitchenQueue");
    expect(app).toContain('{parity?.promptpay&&total>0&&<Button label="QR พร้อมเพย์"');
  });
  it('requires a QR matching the bill before confirming PromptPay', () => {
    expect(app).toContain("method === 'qr_promptpay' && (!ppQr || ppQr.totalSatang !== total)");
  });
});
