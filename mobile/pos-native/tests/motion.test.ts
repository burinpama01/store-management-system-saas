import { expect, it } from 'vitest';
import fs from 'node:fs';
import { MOTION, motionFrom, splashHoldMs } from '../src/domain/motion';

const read = (path: string) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const config = JSON.parse(read('../app.json')).expo;

it('ลดการเคลื่อนไหว: จางเข้าอย่างเดียว ไม่เลื่อนไม่ขยาย และสั้นกว่า', () => {
  for (const variant of ['page', 'pop', 'toast'] as const) {
    const reduced = motionFrom(variant, true);
    expect(reduced).toEqual({ duration: MOTION.reducedMs, translateY: 0, scale: 1 });
    expect(motionFrom(variant, false).duration).toBeGreaterThan(reduced.duration);
  }
  expect(motionFrom('page', false).translateY).toBeGreaterThan(0);
  expect(motionFrom('pop', false).scale).toBeLessThan(1);
});

it('หน้าโหลดค้างอย่างน้อยเวลาขั้นต่ำ แต่ไม่ค้างเมื่อแอปช้ากว่านั้นหรือผู้ใช้ลดการเคลื่อนไหว', () => {
  expect(splashHoldMs(0, false)).toBe(MOTION.splashMinMs);
  expect(splashHoldMs(400, false)).toBe(MOTION.splashMinMs - 400);
  expect(splashHoldMs(5000, false)).toBe(0);
  expect(splashHoldMs(-50, false)).toBe(MOTION.splashMinMs);
  expect(splashHoldMs(0, true)).toBe(0);
});

it('ไอคอนแอป 1024 ไม่มีช่องโปร่งใส (App Store ไม่รับ alpha) และ splash ตรงกับหน้าโหลดของแอป', () => {
  for (const file of [config.icon, config.android.adaptiveIcon.foregroundImage]) {
    const png = fs.readFileSync(new URL(`../${file.replace('./', '')}`, import.meta.url));
    expect(png.readUInt32BE(16)).toBe(1024);
    expect(png.readUInt32BE(20)).toBe(1024);
    expect(png[25]).toBe(2); // color type 2 = RGB ไม่มี alpha
  }
  const splash = config.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen')[1];
  const app = read('../src/Splash.tsx');
  expect(app).toContain(`require('../assets/${splash.image.replace('./assets/', '')}')`);
  expect(app).toContain(`logo: { width: ${splash.imageWidth}, height: ${splash.imageWidth} }`);
  expect(app).toContain(`backgroundColor: '${splash.backgroundColor}'`);
});

it('native splash ไม่ค้าง: ป้องกันปิดเอง + มีตัวจับเวลาปิดสำรอง + หน้าโหลดสั่งปิด', () => {
  const index = read('../index.ts');
  expect(index).toContain('preventAutoHideAsync');
  expect(index).toContain('MOTION.splashFallbackMs');
  expect(read('../src/Splash.tsx')).toContain('SplashScreen.hideAsync()');
  // ระหว่างจางหาย VoiceOver ต้องเข้าถึงหน้าข้างใต้ได้
  expect(read('../src/Splash.tsx')).toContain('accessibilityViewIsModal={!leaving}');
  expect(read('../App.tsx')).toContain('useEffect(() => { if (!starting) onReady(); }, [starting]);');
});
