// ไม่มี Android runtime ใน vitest — ตรวจสัญญาของโมดูล (ผลบนจอจริงต้องดูจาก emulator / SUNMI T2)
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (file: string) => readFileSync(new URL(`../modules/fullscreen/${file}`, import.meta.url), 'utf8');
const kotlin = read('android/src/main/java/expo/modules/fullscreen/FullscreenPackage.kt');

it('hides only the bottom system bar and brings it back on swipe', () => {
  expect(kotlin).toContain('hide(WindowInsetsCompat.Type.navigationBars())');
  expect(kotlin).not.toMatch(/Type\.(statusBars|systemBars)\(\)/);
  expect(kotlin).toContain('BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE');
});
it('hides again after a dialog, keyboard or app switch', () => {
  expect(kotlin).toMatch(/OnWindowFocusChangeListener \{ focused -> if \(focused\) hide\(activity\) \}/);
  expect(kotlin).toContain('override fun onResume(activity: Activity) = hide(activity)');
});
it('leaves phones alone and is linked on Android only', () => {
  expect(kotlin).toContain('smallestScreenWidthDp < MIN_WIDTH_DP');
  expect(JSON.parse(read('expo-module.config.json'))).toEqual({ platforms: ['android'], android: { modules: ['expo.modules.fullscreen.FullscreenModule'] } });
});
