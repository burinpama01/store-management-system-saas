import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeLatin1, installLatin1TextDecoder } from '../src/printers/text-decoder';

const NodeTextDecoder = globalThis.TextDecoder;

/** Same behaviour as expo/src/winter/TextDecoder: anything but UTF-8 throws RangeError. */
class Utf8OnlyTextDecoder {
  constructor(label = 'utf-8') {
    if (!['utf-8', 'utf8', 'unicode-1-1-utf-8'].includes(String(label).toLowerCase())) throw new RangeError(`Unknown encoding: ${label}`);
  }
  get encoding() { return 'utf-8'; }
  decode(input?: ArrayBuffer | ArrayBufferView) { return new NodeTextDecoder('utf-8').decode(input); }
}

afterEach(() => { globalThis.TextDecoder = NodeTextDecoder; vi.resetModules(); });

describe('Latin-1 TextDecoder for fast-png on Expo (iOS print crash 1.1.0)', () => {
  it('after install, fast-png loads and decodes a PNG with a tEXt chunk', async () => {
    globalThis.TextDecoder = Utf8OnlyTextDecoder as unknown as typeof TextDecoder;
    expect(installLatin1TextDecoder()).toBe(true);
    vi.resetModules();
    const { decode, encode } = await import('fast-png');
    const png = encode({ width: 2, height: 1, channels: 1, depth: 8, data: new Uint8Array([0, 255]), text: { Software: 'StoreOS é' } });
    const image = decode(png);
    expect(image.width).toBe(2);
    expect(image.text).toEqual({ Software: 'StoreOS é' });
  });

  it('keeps UTF-8 decoding on the original decoder and leaves a full decoder alone', () => {
    const target: { TextDecoder?: unknown } = { TextDecoder: Utf8OnlyTextDecoder };
    installLatin1TextDecoder(target);
    const Wrapped = target.TextDecoder as typeof TextDecoder;
    expect(new Wrapped().decode(new Uint8Array([0xe0, 0xb8, 0x81]))).toBe('ก');
    expect(new Wrapped('latin1').decode(new Uint8Array([0x41, 0xe9]))).toBe('Aé');
    expect(() => new Wrapped('shift_jis')).toThrow(RangeError);
    const full: { TextDecoder?: unknown } = { TextDecoder: NodeTextDecoder };
    expect(installLatin1TextDecoder(full)).toBe(false);
    expect(full.TextDecoder).toBe(NodeTextDecoder);
  });

  it('decodes byte-for-byte, including views into a larger buffer and long input', () => {
    const buffer = new Uint8Array([1, 0x48, 0x69, 2]);
    expect(decodeLatin1(buffer.subarray(1, 3))).toBe('Hi');
    expect(decodeLatin1(new Uint8Array(10000).fill(0x41))).toHaveLength(10000);
    expect(decodeLatin1(undefined)).toBe('');
  });

  it('is installed at app start and before fast-png is imported for printing', () => {
    const entry = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
    expect(entry.indexOf('installLatin1TextDecoder()')).toBeLessThan(entry.indexOf('registerRootComponent(Startup)'));
    const capture = readFileSync(new URL('../src/printers/capture.ts', import.meta.url), 'utf8');
    expect(capture.indexOf('installLatin1TextDecoder()')).toBeLessThan(capture.indexOf("import('fast-png')"));
  });
});
