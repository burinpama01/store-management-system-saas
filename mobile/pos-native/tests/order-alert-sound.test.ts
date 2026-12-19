import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';

const root = path.resolve(__dirname, '..');

/** อ่านความยาว CAF (Linear PCM) จาก chunk desc + data — iOS ไม่เล่นเสียงแจ้งเตือนที่ยาวเกิน 30 วิ */
function cafSeconds(file: string) {
  const b = fs.readFileSync(file);
  expect(b.toString('ascii', 0, 4)).toBe('caff');
  let offset = 8; let rate = 0; let bytesPerPacket = 0; let dataBytes = 0;
  while (offset + 12 <= b.length) {
    const type = b.toString('ascii', offset, offset + 4); const size = Number(b.readBigInt64BE(offset + 4)); const body = offset + 12;
    if (type === 'desc') { rate = b.readDoubleBE(body); bytesPerPacket = b.readUInt32BE(body + 16); }
    if (type === 'data') { dataBytes = (size === -1 ? b.length - body : size) - 4; break; }
    offset = body + size;
  }
  return dataBytes / bytesPerPacket / rate;
}

describe('order alert sound files', () => {
  it('iOS push sound is long but within the 30 second limit', () => {
    const seconds = cafSeconds(path.join(root, 'assets/sounds/AlertNewOrder.caf'));
    expect(seconds).toBeGreaterThan(20);
    expect(seconds).toBeLessThanOrEqual(30);
  });
  it('the in-app alert plays the same order sound as the Android push', () => {
    expect(fs.readFileSync(path.join(root, 'src/OnlineAlert.tsx'), 'utf8')).toContain("require('../assets/sounds/alert_new_order.mp3')");
  });
  it('creates the order channel before registering for push', () => {
    const push = fs.readFileSync(path.join(root, 'src/push.native.ts'), 'utf8');
    expect(push.indexOf('ensureOrderAlertChannel();')).toBeGreaterThan(-1);
    expect(push.indexOf('ensureOrderAlertChannel();')).toBeLessThan(push.indexOf('getToken(messaging)'));
  });
});

describe('with-order-alert-sound plugin', () => {
  it('copies the mp3 into Android res/raw and adds the caf to the iOS app bundle once', async () => {
    const mods: Array<{ platform: string; fn: (mod: any) => any }> = [];
    vi.doMock('expo/config-plugins', () => ({
      withDangerousMod: (config: any, [platform, fn]: [string, any]) => { mods.push({ platform, fn }); return config; },
      withXcodeProject: (config: any, fn: any) => { mods.push({ platform: 'ios', fn }); return config; },
      IOSConfig: { XcodeUtils: { addResourceFileToGroup: vi.fn((opts: any) => { opts.project.files.push(opts.filepath); }) } },
    }));
    const { createRequire } = await import('node:module');
    // the plugin is CommonJS: load it with the mocked module injected into require's cache
    const req = createRequire(path.join(root, 'plugins/with-order-alert-sound.js'));
    const mocked = await import('expo/config-plugins');
    req.cache[req.resolve('expo/config-plugins')] = { exports: mocked } as any;
    delete req.cache[req.resolve('./with-order-alert-sound.js')];
    const plugin = req('./with-order-alert-sound.js');
    plugin({}, { android: './assets/sounds/alert_new_order.mp3', ios: './assets/sounds/AlertNewOrder.caf' });

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'alert-sound-'));
    try {
      const android = path.join(tmp, 'android'); const ios = path.join(tmp, 'ios'); fs.mkdirSync(path.join(ios, 'StoreOSPOS'), { recursive: true });
      await mods.find(m => m.platform === 'android')!.fn({ modRequest: { platformProjectRoot: android, projectRoot: root } });
      expect(fs.readFileSync(path.join(android, 'app/src/main/res/raw/alert_new_order.mp3')).equals(fs.readFileSync(path.join(root, 'assets/sounds/alert_new_order.mp3')))).toBe(true);
      const project = { files: [] as string[], hasFile(p: string) { return this.files.includes(p); } };
      const run = () => mods.find(m => m.platform === 'ios')!.fn({ modRequest: { platformProjectRoot: ios, projectRoot: root, projectName: 'StoreOSPOS' }, modResults: project });
      run(); run();
      expect(fs.existsSync(path.join(ios, 'StoreOSPOS/AlertNewOrder.caf'))).toBe(true);
      expect(project.files).toEqual(['StoreOSPOS/AlertNewOrder.caf']);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
});
