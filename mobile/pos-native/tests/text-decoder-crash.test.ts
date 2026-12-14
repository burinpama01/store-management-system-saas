import { afterEach, describe, expect, it, vi } from 'vitest';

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

// Separate file: a failed module evaluation stays cached for the rest of a test file.
describe('fast-png on Expo without the Latin-1 decoder', () => {
  it('reproduces the crash: fast-png cannot load with a UTF-8-only TextDecoder', async () => {
    globalThis.TextDecoder = Utf8OnlyTextDecoder as unknown as typeof TextDecoder;
    vi.resetModules();
    await expect(import('fast-png')).rejects.toThrow(/Unknown encoding: latin1/);
  });

});
