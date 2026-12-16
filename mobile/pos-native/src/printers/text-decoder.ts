/**
 * Expo's built-in TextDecoder only knows UTF-8. fast-png creates `new TextDecoder('latin1')`
 * when its module loads, so on iOS/Android the import threw a RangeError, Metro reported it
 * as fatal and the app closed on every test/receipt print. This wraps the global TextDecoder
 * so Latin-1 labels decode byte-for-byte, and leaves every other encoding to the original.
 */
const LATIN1_LABELS = new Set([
  'latin1', 'l1', 'iso-8859-1', 'iso8859-1', 'iso88591', 'iso_8859-1', 'iso_8859-1:1987',
  'iso-ir-100', 'csisolatin1', 'ibm819', 'cp819', 'windows-1252', 'cp1252', 'x-cp1252',
]);

type DecoderInput = ArrayBuffer | ArrayBufferView | undefined;
type DecoderCtor = new (label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean }) => { decode(input?: DecoderInput, options?: { stream?: boolean }): string; readonly encoding: string };

export function decodeLatin1(input?: DecoderInput) {
  if (!input) return '';
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  let out = '';
  for (let i = 0; i < bytes.length; i += 4096) out += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 4096)));
  return out;
}

export function installLatin1TextDecoder(target: { TextDecoder?: unknown } = globalThis as { TextDecoder?: unknown }) {
  const Base = target.TextDecoder as DecoderCtor | undefined;
  if (Base) {
    try { new Base('latin1'); return false; } catch { /* only UTF-8 available: wrap below */ }
  }
  class Latin1AwareTextDecoder {
    private inner?: InstanceType<DecoderCtor>;
    private latin1 = false;
    constructor(label = 'utf-8', options?: { fatal?: boolean; ignoreBOM?: boolean }) {
      if (LATIN1_LABELS.has(String(label).trim().toLowerCase())) this.latin1 = true;
      else if (Base) this.inner = new Base(label, options);
      else throw new RangeError(`Unknown encoding: ${label}`);
    }
    get encoding() { return this.latin1 ? 'windows-1252' : this.inner!.encoding; }
    decode(input?: DecoderInput, options?: { stream?: boolean }) {
      // Latin-1 maps all 256 byte values, so fatal/ignoreBOM/stream change nothing here.
      return this.latin1 ? decodeLatin1(input) : this.inner!.decode(input, options);
    }
  }
  target.TextDecoder = Latin1AwareTextDecoder;
  return true;
}
