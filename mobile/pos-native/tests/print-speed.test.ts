import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ raster: vi.fn(), capture: vi.fn(), release: vi.fn() }));
vi.mock('../modules/pos-device', () => ({ posDevice: { raster: m.raster } }));
vi.mock('react-native-view-shot', () => ({ captureRef: m.capture, releaseCapture: m.release }));
import { captureRaster } from '../src/printers/capture';
import { CUT_MARGIN_DOTS, INLINE_WHITE_MAX_DOTS, TEAR_FEED_DOTS } from '../src/domain/raster';
import { lastPrintTiming, printStep, printTimingText, recordPrintTiming, startPrintSteps } from '../src/domain/print-timing';

it('ยอดเงินบนใบเหมือนรูปแบบเดิมทุกค่า', () => {
  const source = readFileSync(new URL('../src/printers/ReceiptPaper.tsx', import.meta.url), 'utf8');
  const money = new Function('n', source.slice(source.indexOf('paperMoney = (n: number) => {') + 'paperMoney = (n: number) => {'.length, source.indexOf('};\nconst money'))) as (n: number) => string;
  for (const n of [0, 5, 99, 100, 4000, 99999, 100000, 12345678, 123456789012]) expect(money(n)).toBe(`฿${(n / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
});
const view = { current: null };
beforeEach(() => { vi.resetAllMocks(); m.capture.mockResolvedValue('file:///a.png'); });

it('Android แปลงภาพใบเสร็จนอก JS และลบไฟล์ชั่วคราว', async () => {
  m.raster.mockResolvedValue(Uint8Array.from([1, 2]));
  expect([...await captureRaster(view, 576, false)]).toEqual([1, 2]);
  expect(m.capture).toHaveBeenCalledTimes(1); expect(m.capture).toHaveBeenCalledWith(view, { result: 'tmpfile', format: 'raw' }); expect(m.raster).toHaveBeenCalledWith('file:///a.png', 576, false); expect(m.release).toHaveBeenCalledWith('file:///a.png');
});
it('ภาพว่าง = หยุดก่อนส่ง ไม่ลองทางเดิมซ้ำ', async () => {
  m.raster.mockRejectedValue(Object.assign(new Error('x'), { code: 'ERR_BLANK' }));
  await expect(captureRaster(view, 576, false)).rejects.toThrow('ว่างเปล่า'); expect(m.capture).toHaveBeenCalledTimes(1);
});
it('โมดูลเครื่องพลาดด้วยเหตุอื่น = ใช้ทาง JS เดิม', async () => {
  m.raster.mockRejectedValue(new Error('ขนาดไม่ตรง'));
  await expect(captureRaster(view, 576, false)).rejects.toThrow('เตรียมภาพใบพิมพ์ไม่สำเร็จ');
  expect(m.capture).toHaveBeenLastCalledWith(view, { result: 'base64', format: 'png', width: 576 });
});
it('อ่าน raw ไม่ได้ลอง png ในเครื่องก่อนถอยไป JS', async () => {
  m.raster.mockRejectedValueOnce(new Error('raw')).mockResolvedValue(Uint8Array.from([3]));
  expect([...await captureRaster(view, 576, false)]).toEqual([3]);
  expect(m.capture.mock.calls.map(call => call[1].format)).toEqual(['raw', 'png']); expect(m.release).toHaveBeenCalledTimes(2);
});
it('จอความหนาแน่น 1.5 (T2) ตัวแปลงในเครื่องย่อภาพเอง ไม่ปฏิเสธภาพที่กว้างกว่ากระดาษ', () => {
  const kt = readFileSync(new URL('../modules/pos-device/android/src/main/java/expo/modules/posdevice/PosDeviceModule.kt', import.meta.url), 'utf8');
  expect(kt).toContain('source.width < dots'); expect(kt).not.toContain('source.width != dots'); expect(kt).toContain('val fitted = fit(source, dots)');
});
it('ค่าคงที่ของตัวแปลงในเครื่องตรงกับฝั่ง JS', () => {
  const kt = readFileSync(new URL('../modules/pos-device/android/src/main/java/expo/modules/posdevice/PosDeviceModule.kt', import.meta.url), 'utf8');
  for (const [name, value] of Object.entries({ INLINE_WHITE_MAX_DOTS, CUT_MARGIN_DOTS, TEAR_FEED_DOTS })) expect(kt).toContain(`const val ${name} = ${value}\n`);
  expect(kt).toContain('INK_BELOW = 160.0');
});
it('บอกเวลาของใบล่าสุดแยกขั้น', () => {
  expect(printTimingText(null)).toBeNull();
  expect(printTimingText({ load: 1200, paper: 400, send: 900 })).toBe('ใบเสร็จล่าสุดใช้ 2.5 วินาที · โหลดบิล 1.2 · จัดหน้า 0.4 · แปลงภาพและส่งพิมพ์ 0.9');
  expect(printTimingText({ load: 1200, paper: 400, send: 900, steps: { order: 1100, capture: 200, convert: 100, print: 500 }, converter: 'js' })).toContain('\nแยกขั้น: ข้อมูลบิล 1.1 · ถ่ายภาพ 0.2 · แปลงภาพ 0.1 (ทางสำรอง) · เครื่องพิมพ์รับงาน 0.5');
  expect(printTimingText({ load: 0, paper: 0, send: 900, steps: { convert: 900 }, converter: 'js', fallbackReason: 'raw ERR_RASTER, png ERR_RASTER' })).toContain('แปลงภาพ 0.9 (ทางสำรอง: raw ERR_RASTER, png ERR_RASTER)');
});
it('จับเวลาแต่ละขั้นแม้ขั้นนั้นพลาด และเริ่มใหม่ทุกใบ', async () => {
  startPrintSteps(); await expect(printStep('claim', async () => { throw new Error('x'); })).rejects.toThrow('x'); await printStep('print', async () => 1);
  recordPrintTiming({ load: 0, paper: 0, send: 0 }); expect(Object.keys(lastPrintTiming()!.steps!)).toEqual(['claim', 'print']);
  startPrintSteps(); recordPrintTiming({ load: 0, paper: 0, send: 0 }); expect(lastPrintTiming()!.steps).toEqual({});
});
