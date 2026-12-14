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
 * Bytes per BLE write. 20 is the BLE minimum and always safe; a larger negotiated MTU lets a
 * full receipt (tens of KB) finish in seconds instead of a minute. Writes without response have
 * no flow control, so they stay smaller to avoid overflowing cheap printers' buffers.
 */
export function bleChunkSize(mtu: number | null | undefined, withResponse: boolean) {
  const usable = Math.floor(Number(mtu) - 3);
  if (!Number.isFinite(usable)) return 20;
  return Math.max(20, Math.min(withResponse ? 180 : 100, usable));
}
export async function sendBleChunks(bytes: Uint8Array, write: (chunk: Uint8Array) => Promise<void>, chunkSize = 20) {
  if (!bytes.length || bytes.length > 1024 * 1024) throw new Error('ขนาดงานพิมพ์ Bluetooth ไม่ถูกต้อง');
  const size = Math.max(20, Math.min(180, Math.floor(chunkSize) || 20));
  for (let offset = 0; offset < bytes.length; offset += size) await write(bytes.slice(offset, offset + size));
}
