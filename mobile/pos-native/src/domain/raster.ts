export function validateLanTarget(host: string, port: number) {
  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every(p => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255)) throw new Error('กรุณาระบุ IPv4 ของเครื่องพิมพ์ในร้าน');
  const [a, b] = parts.map(Number);
  if (!(a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168))) throw new Error('รองรับ IP ภายในเครือข่ายร้านเท่านั้น');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port ไม่ถูกต้อง');
}
/** True when at least one pixel would print black; a blank capture must never waste paper. */
export function hasInk(input: { width: number; height: number; channels: number; data: ArrayLike<number> }) {
  const { width, height, channels, data } = input;
  for (let i = 0; i < width * height; i++) {
    const o = i * channels;
    const alpha = channels === 2 || channels === 4 ? data[o + channels - 1] / 255 : 1;
    const gray = channels < 3 ? data[o] : .299 * data[o] + .587 * data[o + 1] + .114 * data[o + 2];
    if (gray * alpha + 255 * (1 - alpha) < 160) return true;
  }
  return false;
}
export function rasterEscPos(input: { width: number; height: number; channels: number; depth: number; data: ArrayLike<number> }, cut = false): Uint8Array {
  const { width, height, channels, depth, data } = input;
  if (depth !== 8 || ![1, 2, 3, 4].includes(channels) || !Number.isInteger(width) || width < 1 || width > 832 || !Number.isInteger(height) || height < 1 || height > 10000 || data.length !== width * height * channels) throw new Error('ภาพใบพิมพ์ไม่ถูกต้อง');
  const stride = Math.ceil(width / 8); const chunks: number[] = [27, 64];
  for (let start = 0; start < height; start += 128) {
    const rows = Math.min(128, height - start);
    chunks.push(29, 118, 48, 0, stride & 255, stride >> 8, rows & 255, rows >> 8);
    for (let y = start; y < start + rows; y++) for (let byte = 0; byte < stride; byte++) {
      let bits = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = byte * 8 + bit; if (x >= width) continue;
        const offset = (y * width + x) * channels;
        const alpha = channels === 2 || channels === 4 ? data[offset + channels - 1] / 255 : 1;
        const gray = channels < 3 ? data[offset] : .299 * data[offset] + .587 * data[offset + 1] + .114 * data[offset + 2];
        if (gray * alpha + 255 * (1 - alpha) < 160) bits |= 128 >> bit;
      }
      chunks.push(bits);
    }
  }
  chunks.push(27, 100, 4); if (cut) chunks.push(29, 86, 1);
  return Uint8Array.from(chunks);
}
/**
 * iOS view-shot renders at the screen scale (2x/3x), so a 384-dot paper view comes back 768/1152
 * pixels wide. Area-average it down to the printer width as 8-bit gray on white; a capture that is
 * already `dots` wide is returned unchanged. Never upscales a narrower image.
 */
export function fitToPrinterWidth<T extends { width: number; height: number; channels: number; depth: number; data: ArrayLike<number> }>(input: T, dots: number): T | { width: number; height: number; channels: 1; depth: 8; data: Uint8Array } {
  const { width, height, channels, depth, data } = input;
  if (width === dots) return input;
  if (depth !== 8 || ![1, 2, 3, 4].includes(channels) || width < dots || height < 1 || data.length !== width * height * channels) throw new Error('ภาพใบพิมพ์มีขนาดหรือรูปแบบไม่ตรงกับเครื่องพิมพ์');
  const ratio = width / dots; const outHeight = Math.max(1, Math.round(height / ratio));
  if (outHeight > 10000) throw new Error('ใบพิมพ์ยาวเกินไป');
  const gray = (o: number) => {
    const alpha = channels === 2 || channels === 4 ? data[o + channels - 1] / 255 : 1;
    const g = channels < 3 ? data[o] : .299 * data[o] + .587 * data[o + 1] + .114 * data[o + 2];
    return g * alpha + 255 * (1 - alpha);
  };
  const out = new Uint8Array(dots * outHeight);
  const yRatio = height / outHeight;
  for (let oy = 0; oy < outHeight; oy++) {
    const y0 = Math.floor(oy * yRatio); const y1 = Math.max(y0 + 1, Math.min(height, Math.floor((oy + 1) * yRatio)));
    for (let ox = 0; ox < dots; ox++) {
      const x0 = Math.floor(ox * ratio); const x1 = Math.max(x0 + 1, Math.min(width, Math.floor((ox + 1) * ratio)));
      let sum = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += gray((y * width + x) * channels);
      out[oy * dots + ox] = Math.round(sum / ((y1 - y0) * (x1 - x0)));
    }
  }
  return { width: dots, height: outHeight, channels: 1, depth: 8, data: out };
}
