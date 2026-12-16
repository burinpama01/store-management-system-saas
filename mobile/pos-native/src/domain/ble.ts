export interface BleChannel {
  serviceUUID: string; uuid: string;
  isWritableWithResponse: boolean; isWritableWithoutResponse: boolean;
}
const short = (uuid: string) => uuid.toLowerCase().replace(/^0000([a-f0-9]{4})-0000-1000-8000-00805f9b34fb$/, '$1');
export function chooseBleChannel<T extends BleChannel>(channels: readonly T[]): T | undefined {
  return channels.find(c => (c.isWritableWithResponse || c.isWritableWithoutResponse) && (
    (short(c.serviceUUID) === 'ff00' && short(c.uuid) === 'ff02') ||
    (short(c.serviceUUID) === 'ffe0' && short(c.uuid) === 'ffe1') ||
    (short(c.serviceUUID) === 'ae00' && short(c.uuid) === 'ae01') ||
    (c.serviceUUID.toLowerCase() === '6e400001-b5a3-f393-e0a9-e50e24dcca9e' && c.uuid.toLowerCase() === '6e400002-b5a3-f393-e0a9-e50e24dcca9e')
  ));
}
/**
 * Write type for a print channel. Printers usually expose both; a write with response waits one
 * round trip (two connection intervals) per chunk, which made a receipt take tens of seconds.
 * Without response the OS queues the writes itself (iOS waits for canSendWriteWithoutResponse),
 * so prefer it and pace by byte rate (blePaceMs) to protect the printer's buffer.
 */
export function bleWriteWithResponse(channel: Pick<BleChannel, 'isWritableWithResponse' | 'isWritableWithoutResponse'>) {
  return !channel.isWritableWithoutResponse;
}
/**
 * Bytes per BLE write: the negotiated MTU minus the 3-byte ATT header; 20 (the BLE minimum,
 * always safe) when unknown; capped at 180 for cheap printers' receive buffers.
 */
export function bleChunkSize(mtu: number | null | undefined) {
  const usable = Math.floor(Number(mtu) - 3);
  if (!Number.isFinite(usable)) return 20;
  return Math.max(20, Math.min(180, usable));
}
/**
 * Send-rate ceiling for writes without response: the raster bytes of 250 dot rows a second
 * (about 31 mm/s), well under the 50-90 mm/s cheap thermal printers print at, so the printer's
 * buffer drains faster than it fills.
 */
export function bleBytesPerSecond(dots: number) {
  return Math.ceil(Math.max(384, Number(dots) || 384) / 8) * 250;
}
/**
 * Cumulative send cost of a rasterEscPos job, in raster-equivalent bytes: `cost[i]` is the cost
 * of bytes[0..i). A paper feed (ESC J n) is only 3 bytes but takes as long to print as n raster
 * rows, so pacing by plain bytes would burst feeds into the printer's buffer.
 */
export function escPosPaperCost(bytes: Uint8Array, dots: number) {
  const stride = Math.ceil(Math.max(1, Number(dots) || 384) / 8);
  const cost = new Float64Array(bytes.length + 1);
  let i = 0;
  const add = (count: number, extra: number) => { for (let k = 0; k < count && i < bytes.length; k++, i++) cost[i + 1] = cost[i] + 1 + (k === count - 1 ? extra : 0); };
  while (i < bytes.length) {
    if (bytes[i] === 29 && bytes[i + 1] === 118 && bytes[i + 2] === 48 && i + 7 < bytes.length) {
      const size = 8 + (bytes[i + 4] | (bytes[i + 5] << 8)) * (bytes[i + 6] | (bytes[i + 7] << 8));
      add(size, 0); // raster block: its bytes are its cost
    } else if (bytes[i] === 27 && bytes[i + 1] === 74 && i + 2 < bytes.length) add(3, bytes[i + 2] * stride);
    else add(1, 0);
  }
  return cost;
}
/** Milliseconds to wait before the next chunk so the average rate stays at or under the ceiling. */
export function blePaceMs(sentBytes: number, elapsedMs: number, bytesPerSecond: number) {
  return Math.max(0, Math.ceil((sentBytes * 1000) / bytesPerSecond - elapsedMs));
}
export async function sendBleChunks(bytes: Uint8Array, write: (chunk: Uint8Array) => Promise<void>, chunkSize = 20) {
  if (!bytes.length || bytes.length > 1024 * 1024) throw new Error('ขนาดงานพิมพ์ Bluetooth ไม่ถูกต้อง');
  const size = Math.max(20, Math.min(180, Math.floor(chunkSize) || 20));
  for (let offset = 0; offset < bytes.length; offset += size) await write(bytes.slice(offset, offset + size));
}
