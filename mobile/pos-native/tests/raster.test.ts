import { describe, expect, it } from 'vitest';
import { rasterEscPos, validateLanTarget } from '../src/domain/raster';
it('packs pixels MSB-first, pads white, and composites transparent pixels on white', () => {
  const result = rasterEscPos({ width: 3, height: 1, channels: 4, depth: 8, data: [0,0,0,255, 0,0,0,0, 255,255,255,255] });
  expect([...result]).toEqual([27,64,29,118,48,0,1,0,1,0,128,27,74,120]);
});
it('prints short white gaps as pixels (line spacing survives printers that ignore ESC J) and feeds only long runs', () => {
  // 8x4: ink, white, white, ink → one raster block of 4 rows, no ESC J inside the text.
  const ink = [0, 255, 255, 255, 255, 255, 255, 255];
  const white = new Array(8).fill(255);
  expect([...rasterEscPos({ width: 8, height: 4, channels: 1, depth: 8, data: [...ink, ...white, ...white, ...ink] })])
    .toEqual([27,64, 29,118,48,0,1,0,4,0,128,0,0,128, 27,74,120]);
  // A 97-dot gap is long enough to feed instead.
  const gap = new Array(97).fill(white).flat();
  expect([...rasterEscPos({ width: 8, height: 99, channels: 1, depth: 8, data: [...ink, ...gap, ...ink] })])
    .toEqual([27,64, 29,118,48,0,1,0,1,0,128, 27,74,97, 29,118,48,0,1,0,1,0,128, 27,74,120]);
  const tall = rasterEscPos({ width: 8, height: 300, channels: 1, depth: 8, data: new Array(8 * 300).fill(255) });
  expect([...tall]).toEqual([27,64, 27,74,255, 27,74,45, 27,74,120]);
});
it('rejects invalid images and sends only explicitly entered private network destinations', () => {
  expect(() => rasterEscPos({ width: 384, height: 2, channels: 4, depth: 8, data: [] })).toThrow();
  for (const host of ['127.0.0.1', '8.8.8.8', '192.168.1.256', 'localhost', '192.168.01.1']) expect(() => validateLanTarget(host, 9100)).toThrow();
  expect(() => validateLanTarget('192.168.1.20', 9100)).not.toThrow();
  expect(() => validateLanTarget('10.0.0.20', 0)).toThrow();
});

describe('fitToPrinterWidth (iOS captures at 2x/3x screen scale)', () => {
  it('shrinks a 3x RGBA capture to the printer dot width and keeps black ink', async () => {
    const { fitToPrinterWidth, hasInk } = await import('../src/domain/raster');
    const width = 12, height = 6; const data = new Uint8Array(width * height * 4).fill(255);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) data.set([0, 0, 0, 255], (y * width + x) * 4); // black 3x3 block = 1 dot
    const out = fitToPrinterWidth({ width, height, channels: 4, depth: 8, data }, 4);
    expect(out).toMatchObject({ width: 4, height: 2, channels: 1 });
    expect(Array.from(out.data)).toEqual([0, 255, 255, 255, 255, 255, 255, 255]);
    expect(hasInk(out)).toBe(true);
    expect(rasterEscPos(out).length).toBeGreaterThan(0);
  });
  it('returns an exact-width capture unchanged and refuses to upscale', async () => {
    const { fitToPrinterWidth } = await import('../src/domain/raster');
    const exact = { width: 2, height: 1, channels: 1, depth: 8, data: new Uint8Array([0, 255]) };
    expect(fitToPrinterWidth(exact, 2)).toBe(exact);
    expect(() => fitToPrinterWidth(exact, 4)).toThrow();
  });
});
it('feeds past the tear bar without a cutter, and cuts instead when there is one', () => {
  const one = { width: 8, height: 1, channels: 1, depth: 8, data: [0, 255, 255, 255, 255, 255, 255, 255] };
  expect([...rasterEscPos(one, false)].slice(-3)).toEqual([27,74,120]);
  expect([...rasterEscPos(one, true)].slice(-7)).toEqual([29,86,66,24, 29,86,1]);
  // No fixed ESC d feed any more: the cutter command does the feeding.
  expect([...rasterEscPos(one, true)].slice(-10, -7)).not.toEqual([27,100,4]);
});
