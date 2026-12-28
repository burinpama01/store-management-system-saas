import { checkedUpdate, versionLabel } from '../src/domain/app-update';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cashGateFrom } from '../src/domain/cash-gate';
import { localDay, parseBuild, platformUpdate, updatePrompt } from '../src/domain/app-update';

const info = { latestBuild: 31, minBuild: 25, version: '1.1.1', notes: 'แก้ใบเสร็จ', url: 'https://apps.apple.com/app/id6819038725' };

describe('ชวนอัปเดตแอป', () => {
  it('อ่านเลข build จาก CFBundleVersion เท่านั้น', () => {
    expect(parseBuild('30')).toBe(30); expect(parseBuild(' 30 ')).toBe(30);
    for (const bad of [null, undefined, '', '1.1.0', '0', 'abc', -3]) expect(parseBuild(bad)).toBeNull();
  });
  it('ชวนวันละครั้งเมื่อมีรุ่นใหม่ และไม่เตือนเมื่อเป็นรุ่นล่าสุดแล้ว', () => {
    expect(updatePrompt(31, info, null, '2026-12-18')).toBeNull();
    expect(updatePrompt(32, info, null, '2026-12-18')).toBeNull();
    const p = updatePrompt(30, info, '2026-12-17', '2026-12-18')!;
    expect(p).toMatchObject({ required: false, title: 'มี StoreOS POS รุ่นใหม่', url: info.url });
    expect(p.body).toContain('1.1.1'); expect(p.body).toContain('แก้ใบเสร็จ');
    expect(updatePrompt(30, info, '2026-12-18', '2026-12-18')).toBeNull();
  });
  it('รุ่นต่ำกว่า minBuild เตือนทุกครั้งแม้วันนี้เตือนไปแล้ว', () => {
    expect(updatePrompt(24, info, '2026-12-18', '2026-12-18')).toMatchObject({ required: true, title: 'ต้องอัปเดต StoreOS POS' });
  });
  it('ข้อมูลไม่ครบหรือลิงก์ไม่ปลอดภัย = ไม่เตือน', () => {
    expect(updatePrompt(null, info, null, '2026-12-18')).toBeNull();
    expect(updatePrompt(30, undefined, null, '2026-12-18')).toBeNull();
    expect(updatePrompt(30, { ...info, url: 'http://x' }, null, '2026-12-18')).toBeNull();
    expect(updatePrompt(30, { ...info, latestBuild: Number.NaN }, null, '2026-12-18')).toBeNull();
  });
  it('minBuild = 0 ไม่บังคับอัปเดตไม่ว่าลง build ไหน', () => {
    expect(parseBuild(0)).toBeNull();
    expect(updatePrompt(1, { ...info, minBuild: 0 }, null, '2026-12-18')?.required).toBe(false);
  });
  it('วันที่ตามเวลาเครื่อง', () => { expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05'); });
});

describe('บังคับเปิดกะเงินสดก่อนขาย', () => {
  it('บังคับเฉพาะยังไม่เปิดกะและมีสิทธิ์บันทึกเงินสด (เหมือนเว็บ)', () => {
    expect(cashGateFrom({ session: null, canRecord: true })).toBe('needed');
    expect(cashGateFrom({ session: null, canRecord: false })).toBe('open');
    expect(cashGateFrom({ session: { id: 'c1' }, canRecord: true })).toBe('open');
    expect(cashGateFrom(null)).toBe('unknown');
    expect(cashGateFrom(undefined)).toBe('unknown');
    expect(cashGateFrom({ session: null })).toBe('open');
    expect(cashGateFrom({ session: { id: 'x' }, canRecord: false })).toBe('open');
  });
});

describe('platformUpdate', () => {
  const ios = { latestBuild: 30, minBuild: 0, version: '1.1.0', notes: '', url: 'https://apps.apple.com/app/id1' };
  const android = { latestBuild: 31, minBuild: 0, version: '1.1.0', notes: '', url: 'https://example.com/download/android-pos' };
  it('iOS เทียบ CFBundleVersion กับ appUpdate', () => {
    expect(platformUpdate('ios', { appUpdate: ios, appUpdateAndroid: android }, { ios: { buildNumber: '29' } })).toEqual({ installed: 29, info: ios });
  });
  it('Android เทียบ versionCode กับ appUpdateAndroid', () => {
    expect(platformUpdate('android', { appUpdate: ios, appUpdateAndroid: android }, { android: { versionCode: 30 } })).toEqual({ installed: 30, info: android });
  });
  it('Android จริงส่ง platform.android ว่าง → อ่านเลขรุ่นจาก app.json ที่ฝังใน APK (บั๊กรุ่น 33-35)', () => {
    const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo;
    const service = readFileSync(new URL('../node_modules/expo-constants/android/src/main/java/expo/modules/constants/ConstantsService.kt', import.meta.url), 'utf8');
    expect(service).toContain('"android" to emptyMap()');
    expect(platformUpdate('android', { appUpdateAndroid: android }, { android: {} }, app).installed).toBe(app.android.versionCode);
    for (const file of ['../App.tsx', '../src/AppVersionCard.tsx']) for (const call of readFileSync(new URL(file, import.meta.url), 'utf8').match(/platformUpdate\(Platform\.OS[^;]*/g)!) expect(call).toContain('Constants.platform, Constants.expoConfig)');
  });
  it('เซิร์ฟเวอร์รุ่นเก่า (ไม่มี appUpdateAndroid) = Android ไม่ชวน ไม่ใช้ลิงก์ App Store', () => {
    expect(platformUpdate('android', { appUpdate: ios }, { android: { versionCode: 30 } }).info).toBeNull();
  });
  it('เว็บ/ข้อมูลไม่ครบ = ไม่ชวน', () => {
    expect(platformUpdate('web', { appUpdate: ios }, undefined)).toEqual({ installed: null, info: null });
    expect(platformUpdate('android', null, null)).toEqual({ installed: null, info: null });
  });
  it('ยังไม่มี APK (latestBuild 0) = ไม่ชวน', () => {
    const { installed, info } = platformUpdate('android', { appUpdateAndroid: { ...android, latestBuild: 0 } }, { android: { versionCode: 30 } });
    expect(updatePrompt(installed, info, null, '2026-12-19')).toBeNull();
  });
});

describe('เช็กอัปเดตเองในหน้าตั้งค่า', () => {
  const info = { latestBuild: 34, minBuild: 0, version: '1.1.0', notes: '', url: 'https://x.test/apk' };
  it('บอกผลทุกกรณี และไม่ให้ลิงก์ที่ไม่ใช่ https', () => {
    expect(checkedUpdate(33, info)).toMatchObject({ url: 'https://x.test/apk' });
    expect(checkedUpdate(33, info).text).toContain('34');
    expect(checkedUpdate(34, info)).toEqual({ text: 'ใช้รุ่นล่าสุดอยู่แล้ว', url: null });
    expect(checkedUpdate(null, info).text).toContain('ไม่ได้'); expect(checkedUpdate(33, null).text).toContain('ไม่ได้');
    expect(checkedUpdate(33, { ...info, url: 'http://x.test' }).url).toBeNull();
  });
  it('แสดงเลขรุ่นที่ติดตั้ง', () => { expect(versionLabel('1.1.0', 34)).toBe('รุ่น 1.1.0 (build 34)'); expect(versionLabel(null, null)).toBe('รุ่น -'); });
});
