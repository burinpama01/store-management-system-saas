import { BleManager, type Device, type Characteristic, type State } from 'react-native-ble-plx';
import { Platform, PermissionsAndroid } from 'react-native';
import { fromByteArray } from 'base64-js';
import { bleBytesPerSecond, bleChunkSize, blePaceMs, bleWriteWithResponse, chooseBleChannel, escPosPaperCost, sendBleChunks } from '../domain/ble';

export class BlePrinter {
  private manager = new BleManager();
  private device?: Device;
  private channel?: Characteristic;
  private chunk = 20;
  private closed = false;
  private writing = false;
  private connecting = false;
  private scanTimer?: ReturnType<typeof setTimeout>;
  private finishScan?: (error?: string) => void;
  private cancelStateWait?: () => void;
  stopScan() { clearTimeout(this.scanTimer); this.scanTimer = undefined; if (!this.closed) void this.manager.stopDeviceScan().catch(() => undefined); }
  async scan(found: (device: { id: string; name: string }) => void, done: (error?: string) => void) {
    if (Platform.OS === 'android') {
      const names = Number(Platform.Version) >= 31
        ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
        : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
      const result = await PermissionsAndroid.requestMultiple(names);
      if (names.some(name => result[name] !== PermissionsAndroid.RESULTS.GRANTED)) throw new Error('กรุณาอนุญาต Bluetooth เพื่อค้นหาเครื่องพิมพ์');
    }
    if (this.closed) return;
    let state = await this.manager.state();
    if (this.closed) return;
    if (state === 'Unknown' || state === 'Resetting') {
      state = await new Promise<State>(resolve => {
        let finished = false;
        let subscription: { remove(): void } | undefined;
        const finish = (next: State) => {
          if (finished) return;
          finished = true; clearTimeout(timeout); subscription?.remove(); this.cancelStateWait = undefined; resolve(next);
        };
        const update = (next: State) => { if (next !== 'Unknown' && next !== 'Resetting') finish(next); };
        const timeout = setTimeout(() => finish('Unknown' as State), 8000);
        this.cancelStateWait = () => finish('Unknown' as State);
        subscription = this.manager.onStateChange(update);
        if (finished) subscription.remove();
        void this.manager.state().then(update).catch(() => finish('Unknown' as State));
      });
    }
    if (this.closed) return;
    if (state !== 'PoweredOn') throw new Error(`Bluetooth: ${state} — เปิด Bluetooth และอนุญาต StoreOS ในการตั้งค่า`);
    this.stopScan();
    let finished = false;
    const finish = (error?: string) => { if (finished) return; finished = true; this.stopScan(); this.finishScan = undefined; done(error); };
    this.finishScan = finish;
    this.scanTimer = setTimeout(() => finish(), 12000);
    try { await this.manager.startDeviceScan(null, { allowDuplicates: false }, (error, device) => {
      if (this.closed) return;
      if (error) { finish(error.message); return; }
      if (device && (device.name || device.localName)) found({ id: device.id, name: device.name || device.localName || device.id });
    }); } catch (error) { finish(error instanceof Error ? error.message : 'ค้นหา Bluetooth ไม่สำเร็จ'); }
  }
  async connect(id: string) {
    if (this.closed) throw new Error('ปิดหน้าเครื่องพิมพ์แล้ว');
    if (this.writing) throw new Error('กำลังส่งงานพิมพ์');
    // Settings and receipts share this printer: one connection attempt at a time.
    if (this.connecting) throw new Error('กำลังเชื่อมต่อเครื่องพิมพ์ กรุณารอสักครู่');
    this.connecting = true;
    try { return await this.openConnection(id); } finally { this.connecting = false; }
  }
  private async openConnection(id: string) {
    this.stopScan(); this.channel = undefined;
    if (this.device) await this.device.cancelConnection().catch(() => undefined);
    if (this.closed) throw new Error('ปิดหน้าเครื่องพิมพ์แล้ว');
    const device = await this.manager.connectToDevice(id, { timeout: 10000 });
    const check = () => { if (this.closed) throw new Error('ปิดหน้าเครื่องพิมพ์แล้ว'); };
    try {
    check();
    await device.discoverAllServicesAndCharacteristics(); check();
    const channels: Characteristic[] = [];
    const services = await device.services(); check();
    for (const service of services) { channels.push(...await service.characteristics()); check(); }
    this.device = device;
    this.channel = chooseBleChannel(channels);
    // Android starts at the 23-byte minimum and must ask; iOS negotiates by itself.
    let mtu = device.mtu;
    if (Platform.OS === 'android') { try { mtu = (await device.requestMTU(185)).mtu; } catch { /* keep the default */ } check(); }
    this.chunk = this.channel ? bleChunkSize(mtu) : 20;
    const chosen = this.channel ? `ใช้ช่อง ${this.channel.serviceUUID} / ${this.channel.uuid} · ${bleWriteWithResponse(this.channel) ? 'write' : 'write-no-response'} · ครั้งละ ${this.chunk} ไบต์ (MTU ${mtu ?? '-'})\n` : '';
    return { name: device.name || id, ready: !!this.channel,
      diagnostics: chosen + channels.map(c => `${c.serviceUUID} / ${c.uuid} ${c.isWritableWithResponse ? 'write' : ''}${c.isWritableWithoutResponse ? ' write-no-response' : ''}`).join('\n') };
    } catch (error) { await device.cancelConnection().catch(() => undefined); throw error; }
  }
  /** Reuses the open connection to this printer, or connects again (the printer may have slept). */
  async ensure(id: string) {
    if (this.device?.id === id && this.channel && await this.device.isConnected().catch(() => false)) return;
    const result = await this.connect(id);
    if (!result.ready) throw new Error('เชื่อมต่อได้ แต่ไม่พบช่องพิมพ์ที่รองรับ ตรวจเครื่องพิมพ์ในหน้าเครื่องพิมพ์');
  }
  /** `dots` is the paper width: it sets the send-rate ceiling for writes without response. */
  async print(bytes: Uint8Array, dots = 384): Promise<{ confirmed: boolean; bytes: number; ms: number }> {
    if (this.closed || !this.device || !this.channel) throw new Error('ยังไม่มีช่องส่งข้อมูลเครื่องพิมพ์ที่รองรับ');
    if (this.writing || this.connecting) throw new Error('กำลังส่งงานพิมพ์หรือเชื่อมต่อเครื่องพิมพ์');
    this.writing = true;
    const device = this.device; const channel = this.channel; const transaction = `print-${Date.now()}`;
    const withResponse = bleWriteWithResponse(channel); const rate = bleBytesPerSecond(dots);
    const cost = withResponse ? undefined : escPosPaperCost(bytes, dots);
    const started = Date.now(); const deadline = started + 180000; let sent = 0;
    try {
      await sendBleChunks(bytes, async chunk => {
        if (this.closed || Date.now() > deadline) throw new Error('หยุดส่งงานพิมพ์ ตรวจเครื่องก่อนส่งซ้ำ');
        const encoded = fromByteArray(chunk);
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            withResponse
              ? device.writeCharacteristicWithResponseForService(channel.serviceUUID, channel.uuid, encoded, transaction)
              : device.writeCharacteristicWithoutResponseForService(channel.serviceUUID, channel.uuid, encoded, transaction),
            new Promise<never>((_, reject) => { timer = setTimeout(() => { void this.manager.cancelTransaction(transaction).catch(() => undefined); reject(new Error('Bluetooth ส่งข้อมูลหมดเวลา')); }, 5000); }),
          ]);
        } finally { clearTimeout(timer); }
        sent += chunk.length;
        // The printer acknowledges nothing without response: hold the average rate under what it prints.
        // Paced by paper printed (feeds included), not by bytes sent.
        const wait = cost ? blePaceMs(cost[sent], Date.now() - started, rate) : 0;
        if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      }, this.chunk);
      return { confirmed: false, bytes: bytes.length, ms: Date.now() - started };
    } finally { this.writing = false; }
  }
  dispose() { this.closed = true; this.cancelStateWait?.(); this.finishScan?.('ปิดหน้าเครื่องพิมพ์แล้ว'); clearTimeout(this.scanTimer); this.channel = undefined; void this.manager.destroy().catch(() => undefined); }
}

let shared: BlePrinter | undefined;
/**
 * One Bluetooth manager for the whole app: the settings screen and receipts share it so a
 * printer connected in settings stays connected for the next receipt.
 */
export function getSharedBlePrinter() { return shared ??= new BlePrinter(); }
