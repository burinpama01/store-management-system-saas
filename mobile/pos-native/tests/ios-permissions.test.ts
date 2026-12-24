import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

type Plugin = string | [string, Record<string, unknown>?];

it('ทุก plugin ที่ตั้งสิทธิ์ไมโครโฟนใช้ข้อความเดียวกัน — ค่า false ตัวเดียวลบข้อความออกจาก Info.plist ทั้งแอป', () => {
  const { expo } = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')) as { expo: { plugins: Plugin[] } };
  const values = expo.plugins.flatMap((plugin) => (Array.isArray(plugin) && plugin[1] && 'microphonePermission' in plugin[1] ? [plugin[1].microphonePermission] : []));
  expect(values).toHaveLength(2);
  expect(new Set(values).size).toBe(1);
  expect(values[0]).toEqual(expect.stringContaining('ไม่บันทึกเสียง'));
});
