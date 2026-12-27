import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ raster: vi.fn(), capture: vi.fn(), release: vi.fn() }));
vi.mock('../modules/pos-device', () => ({ posDevice: { raster: m.raster } }));
vi.mock('react-native-view-shot', () => ({ captureRef: m.capture, releaseCapture: m.release }));
import { captureRaster } from '../src/printers/capture';
import { CUT_MARGIN_DOTS, INLINE_WHITE_MAX_DOTS, TEAR_FEED_DOTS } from '../src/domain/raster';
import { printTimingText } from '../src/domain/print-timing';

const view = { current: null };
beforeEach(() => { vi.resetAllMocks(); m.capture.mockResolvedValue('file:///a.png'); });

it('Android แปลงภาพใบเสร็จนอก JS และลบไฟล์ชั่วคราว', async () => {
  m.raster.mockResolvedValue(Uint8Array.from([1, 2]));
  expect([...await captureRaster(view, 576, false)]).toEqual([1, 2]);
  expect(m.capture).toHaveBeenCalledTimes(1); expect(m.raster).toHaveBeenCalledWith('file:///a.png', 576, false); expect(m.release).toHaveBeenCalledWith('file:///a.png');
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
it('ค่าคงที่ของตัวแปลงในเครื่องตรงกับฝั่ง JS', () => {
  const kt = readFileSync(new URL('../modules/pos-device/android/src/main/java/expo/modules/posdevice/PosDeviceModule.kt', import.meta.url), 'utf8');
  for (const [name, value] of Object.entries({ INLINE_WHITE_MAX_DOTS, CUT_MARGIN_DOTS, TEAR_FEED_DOTS })) expect(kt).toContain(`const val ${name} = ${value}\n`);
  expect(kt).toContain('INK_BELOW = 160.0');
});
it('บอกเวลาของใบล่าสุดแยกขั้น', () => {
  expect(printTimingText(null)).toBeNull();
  expect(printTimingText({ load: 1200, paper: 400, send: 900 })).toBe('ใบเสร็จล่าสุดใช้ 2.5 วินาที · โหลดบิล 1.2 · จัดหน้า 0.4 · แปลงภาพและส่งพิมพ์ 0.9');
});
