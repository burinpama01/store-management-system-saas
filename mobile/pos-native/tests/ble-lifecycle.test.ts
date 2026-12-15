import { expect, it, vi } from 'vitest';
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';

it('cancels a late connection after the printer screen is disposed', async () => {
  let resolve: (device: any) => void = () => {};
  const device = { cancelConnection: vi.fn(async () => {}), discoverAllServicesAndCharacteristics: vi.fn(async () => {}) };
  const manager = { connectToDevice: () => new Promise(r => { resolve = r; }), stopDeviceScan: async () => {}, destroy: async () => {} };
  const exports: any = {};
  const source = fs.readFileSync(new URL('../src/printers/ble.ts', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, setTimeout, clearTimeout, Uint8Array, require: (name: string) => {
      if (name === 'react-native-ble-plx') return { BleManager: function () { return manager; } };
      if (name === 'react-native') return { Platform: { OS: 'ios' } };
      if (name === 'base64-js') return {};
      if (name === '../domain/ble') return {};
      throw new Error(name);
    },
  });
  const printer = new exports.BlePrinter();
  const connection = printer.connect('printer');
  printer.dispose(); resolve(device);
  await expect(connection).rejects.toThrow();
  expect(device.cancelConnection).toHaveBeenCalledOnce();
  expect(device.discoverAllServicesAndCharacteristics).not.toHaveBeenCalled();
});

it('removes state wait subscription when disposed and never starts scanning', async () => {
  let subscribed: () => void = () => {};
  const ready = new Promise<void>(resolve => { subscribed = resolve; });
  const remove = vi.fn(); const start = vi.fn();
  const manager = { state: async () => 'Unknown', onStateChange: () => { subscribed(); return { remove }; }, startDeviceScan: start, stopDeviceScan: async () => {}, destroy: async () => {} };
  const exports: any = {};
  const source = fs.readFileSync(new URL('../src/printers/ble.ts', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, setTimeout, clearTimeout, Uint8Array, require: (name: string) => {
      if (name === 'react-native-ble-plx') return { BleManager: function () { return manager; } };
      if (name === 'react-native') return { Platform: { OS: 'ios' } };
      if (name === 'base64-js' || name === '../domain/ble') return {};
      throw new Error(name);
    },
  });
  const printer = new exports.BlePrinter();
  const scan = printer.scan(vi.fn(), vi.fn());
  await ready; printer.dispose(); await scan;
  expect(remove).toHaveBeenCalledOnce(); expect(start).not.toHaveBeenCalled();
});

it('reuses a live connection and reconnects a sleeping printer before printing', async () => {
  const channel = { serviceUUID: '0000ff00-0000-1000-8000-00805f9b34fb', uuid: '0000ff02-0000-1000-8000-00805f9b34fb', isWritableWithResponse: true, isWritableWithoutResponse: false };
  let live = true;
  const device = { id: 'P1', name: 'PT', mtu: 185, cancelConnection: vi.fn(async () => {}), discoverAllServicesAndCharacteristics: vi.fn(async () => {}),
    services: async () => [{ characteristics: async () => [channel] }], isConnected: vi.fn(async () => live) };
  const connectToDevice = vi.fn(async () => device);
  const manager = { connectToDevice, stopDeviceScan: async () => {}, destroy: async () => {} };
  const exports: any = {};
  const source = fs.readFileSync(new URL('../src/printers/ble.ts', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, setTimeout, clearTimeout, Uint8Array, require: (name: string) => {
      if (name === 'react-native-ble-plx') return { BleManager: function () { return manager; } };
      if (name === 'react-native') return { Platform: { OS: 'ios' } };
      if (name === 'base64-js') return {};
      if (name === '../domain/ble') return { chooseBleChannel: (c: any[]) => c[0], bleChunkSize: () => 180, bleWriteWithResponse: (c: any) => !c.isWritableWithoutResponse, sendBleChunks: async () => {} };
      throw new Error(name);
    },
  });
  const printer = exports.getSharedBlePrinter();
  expect(exports.getSharedBlePrinter()).toBe(printer);
  await printer.ensure('P1'); expect(connectToDevice).toHaveBeenCalledTimes(1);
  await printer.ensure('P1'); expect(connectToDevice).toHaveBeenCalledTimes(1);
  live = false;
  await printer.ensure('P1'); expect(connectToDevice).toHaveBeenCalledTimes(2);
});

it('refuses a second connection attempt while one is in progress (settings and receipt share the printer)', async () => {
  let resolve: (device: any) => void = () => {};
  const manager = { connectToDevice: vi.fn(() => new Promise(r => { resolve = r; })), stopDeviceScan: async () => {}, destroy: async () => {} };
  const exports: any = {};
  const source = fs.readFileSync(new URL('../src/printers/ble.ts', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, setTimeout, clearTimeout, Uint8Array, require: (name: string) => {
      if (name === 'react-native-ble-plx') return { BleManager: function () { return manager; } };
      if (name === 'react-native') return { Platform: { OS: 'ios' } };
      if (name === 'base64-js') return {};
      if (name === '../domain/ble') return { chooseBleChannel: (c: any[]) => c[0], bleChunkSize: () => 20, bleWriteWithResponse: (c: any) => !c.isWritableWithoutResponse, sendBleChunks: async () => {} };
      throw new Error(name);
    },
  });
  const printer = new exports.BlePrinter();
  const first = printer.connect('P1');
  await expect(printer.connect('P1')).rejects.toThrow('กำลังเชื่อมต่อ');
  await expect(printer.print(new Uint8Array(4))).rejects.toThrow();
  expect(manager.connectToDevice).toHaveBeenCalledTimes(1);
  resolve({ id: 'P1', mtu: 23, cancelConnection: async () => {}, discoverAllServicesAndCharacteristics: async () => {}, services: async () => [{ characteristics: async () => [{ serviceUUID: 'ff00', uuid: 'ff02', isWritableWithResponse: true, isWritableWithoutResponse: false }] }] });
  await expect(first).resolves.toMatchObject({ ready: true });
  // The lock is released afterwards: a later attempt reaches the device again.
  void printer.connect('P1').catch(() => undefined);
  await new Promise(r => setTimeout(r, 0));
  expect(manager.connectToDevice).toHaveBeenCalledTimes(2);
});

it('prints with write-without-response when the printer offers both write types (fast path)', async () => {
  const domain = await import('../src/domain/ble');
  const channel = { serviceUUID: '0000ff00-0000-1000-8000-00805f9b34fb', uuid: '0000ff02-0000-1000-8000-00805f9b34fb', isWritableWithResponse: true, isWritableWithoutResponse: true };
  const withResponse = vi.fn(async () => {}); const withoutResponse = vi.fn(async (..._args: unknown[]) => {});
  const device = { id: 'P1', name: 'PT-280', mtu: 185, cancelConnection: async () => {}, discoverAllServicesAndCharacteristics: async () => {},
    services: async () => [{ characteristics: async () => [channel] }], isConnected: async () => true,
    writeCharacteristicWithResponseForService: withResponse, writeCharacteristicWithoutResponseForService: withoutResponse };
  const manager = { connectToDevice: async () => device, stopDeviceScan: async () => {}, destroy: async () => {}, cancelTransaction: async () => {} };
  const exports: any = {};
  const source = fs.readFileSync(new URL('../src/printers/ble.ts', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, setTimeout, clearTimeout, Uint8Array, Date, Promise, require: (name: string) => {
      if (name === 'react-native-ble-plx') return { BleManager: function () { return manager; } };
      if (name === 'react-native') return { Platform: { OS: 'ios' } };
      if (name === 'base64-js') return { fromByteArray: (b: Uint8Array) => String(b.length) };
      if (name === '../domain/ble') return domain;
      throw new Error(name);
    },
  });
  const printer = new exports.BlePrinter();
  const connected = await printer.connect('P1');
  expect(connected.diagnostics).toContain('write-no-response · ครั้งละ 180 ไบต์');
  const result = await printer.print(new Uint8Array(400), 384);
  expect(withResponse).not.toHaveBeenCalled();
  expect(withoutResponse.mock.calls.map(c => c[2])).toEqual(['180', '180', '40']);
  expect(result).toMatchObject({ confirmed: false, bytes: 400 });
});
