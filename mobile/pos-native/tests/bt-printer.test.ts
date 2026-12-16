import { expect, it, vi } from 'vitest';
import { BT_PRINTER_KEY, btPrinterLabel, clearBtPrinter, loadBtPrinter, makeBtPrinter, parseSavedBtPrinter, saveBtPrinter } from '../src/domain/bt-printer';
import { bleBytesPerSecond, bleChunkSize, blePaceMs, bleWriteWithResponse, escPosPaperCost, sendBleChunks } from '../src/domain/ble';

function memory() {
  const data: Record<string, string> = {};
  return { data, getItem: vi.fn(async (k: string) => data[k] ?? null), setItem: vi.fn(async (k: string, v: string) => { data[k] = v; }), removeItem: vi.fn(async (k: string) => { delete data[k]; }) };
}
it('validates the saved Bluetooth printer and falls back to the id for a blank name', () => {
  expect(makeBtPrinter(' AA:BB:CC ', ' PT-210 ', 384)).toEqual({ id: 'AA:BB:CC', name: 'PT-210', dots: 384 });
  expect(makeBtPrinter('uuid-1', '', 576).name).toBe('uuid-1');
  expect(() => makeBtPrinter('', 'x', 384)).toThrow('Bluetooth');
  expect(() => makeBtPrinter('a\nb', 'x', 384)).toThrow();
  expect(() => makeBtPrinter('id', 'x', 500)).toThrow('กระดาษ');
  expect(btPrinterLabel({ id: 'i', name: 'PT-210', dots: 576 })).toBe('PT-210 · 80 mm');
});
it('saves, reloads and forgets; ignores corrupt values', async () => {
  const store = memory();
  await saveBtPrinter(store, { id: 'AA', name: 'PT', dots: 384 });
  expect(JSON.parse(store.data[BT_PRINTER_KEY])).toEqual({ id: 'AA', name: 'PT', dots: 384 });
  expect(await loadBtPrinter(store)).toEqual({ id: 'AA', name: 'PT', dots: 384 });
  await clearBtPrinter(store); expect(await loadBtPrinter(store)).toBeNull();
  for (const raw of ['{', '{"id":"","dots":384}', '{"id":"A","dots":1}']) expect(parseSavedBtPrinter(raw)).toBeNull();
  expect(await loadBtPrinter({ getItem: async () => { throw new Error('x'); }, setItem: async () => undefined, removeItem: async () => undefined })).toBeNull();
});
it('sizes BLE writes from the negotiated MTU, capped for cheap printer buffers', () => {
  expect(bleChunkSize(undefined)).toBe(20);
  expect(bleChunkSize(23)).toBe(20);
  expect(bleChunkSize(103)).toBe(100);
  expect(bleChunkSize(185)).toBe(180);
  expect(bleChunkSize(512)).toBe(180);
  expect(bleChunkSize(Number.NaN)).toBe(20);
});
it('prefers writes without response and paces them by byte rate', () => {
  expect(bleWriteWithResponse({ isWritableWithResponse: true, isWritableWithoutResponse: true })).toBe(false);
  expect(bleWriteWithResponse({ isWritableWithResponse: true, isWritableWithoutResponse: false })).toBe(true);
  expect(bleWriteWithResponse({ isWritableWithResponse: false, isWritableWithoutResponse: true })).toBe(false);
  expect(bleBytesPerSecond(384)).toBe(12000);
  expect(bleBytesPerSecond(576)).toBe(18000);
  // 12 000 B/s: 1 200 bytes sent may take 100 ms; behind schedule means no wait.
  expect(blePaceMs(1200, 40, 12000)).toBe(60);
  expect(blePaceMs(1200, 150, 12000)).toBe(0);
});
it('costs a paper feed as the raster rows it prints, so feeds are paced too', () => {
  // ESC @ | GS v 0 (1 byte x 1 row) + data | ESC J 255 | ESC d 4
  const job = Uint8Array.from([27,64, 29,118,48,0,1,0,1,0,128, 27,74,255, 27,100,4]);
  const cost = escPosPaperCost(job, 384);
  expect(cost[11]).toBe(11);                 // header + raster block cost their bytes
  expect(cost[14]).toBe(14 + 255 * 48);      // feed of 255 rows on 58 mm = 255 rows of 48 bytes
  expect(cost[job.length]).toBe(17 + 255 * 48);
  // 255 fed rows at 12 000 B/s must take about a second, not 1 ms.
  expect(blePaceMs(cost[14], 0, bleBytesPerSecond(384))).toBeGreaterThanOrEqual(1020);
  // Raster data that happens to contain 27,74 is not read as a feed.
  const tricky = Uint8Array.from([29,118,48,0,3,0,1,0,27,74,200]);
  expect(escPosPaperCost(tricky, 384)[tricky.length]).toBe(11);
});
it('sends in the requested chunk size, in order, clamped to safe bounds', async () => {
  const sizes: number[] = []; const all: number[] = [];
  await sendBleChunks(new Uint8Array(250).map((_, i) => i % 256), async c => { sizes.push(c.length); all.push(...c); }, 100);
  expect(sizes).toEqual([100, 100, 50]);
  expect(all).toEqual(Array.from({ length: 250 }, (_, i) => i % 256));
  const huge: number[] = [];
  await sendBleChunks(new Uint8Array(400), async c => { huge.push(c.length); }, 10000);
  expect(Math.max(...huge)).toBe(180);
});
it('sizes the receipt logo to the paper keeping its aspect ratio', async () => {
  const { receiptLogoSize } = await import('../src/domain/receipt-logo');
  expect(receiptLogoSize(384, { width: 1000, height: 500 })).toEqual({ width: 320, height: 160 }); // tall limit 160
  expect(receiptLogoSize(384, { width: 2000, height: 200 })).toEqual({ width: 360, height: 36 });  // paper width limit
  expect(receiptLogoSize(384, null)).toEqual({ width: 360, height: 160 });
});
