import { expect, it, vi } from 'vitest';
import { BT_PRINTER_KEY, btPrinterLabel, clearBtPrinter, loadBtPrinter, makeBtPrinter, parseSavedBtPrinter, saveBtPrinter } from '../src/domain/bt-printer';
import { bleChunkSize, sendBleChunks } from '../src/domain/ble';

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
it('sizes BLE writes from the negotiated MTU, staying small without flow control', () => {
  expect(bleChunkSize(undefined, true)).toBe(20);
  expect(bleChunkSize(23, true)).toBe(20);
  expect(bleChunkSize(185, true)).toBe(180);
  expect(bleChunkSize(185, false)).toBe(100);
  expect(bleChunkSize(512, true)).toBe(180);
  expect(bleChunkSize(Number.NaN, false)).toBe(20);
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
