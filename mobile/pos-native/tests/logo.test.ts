import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LOGO_ART, logoCrop } from '../src/domain/logo-crop';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

it('กรอบโลโก้ไม่ตัดตัวโลโก้ทุกด้าน (เคยหายขอบล่างในรุ่น 32)', () => {
  for (const height of [60, 77, 130]) {
    const { width, image } = logoCrop(height);
    expect(image.left + LOGO_ART.left * image.width).toBeGreaterThan(0);
    expect(image.top + LOGO_ART.top * image.height).toBeGreaterThan(0);
    expect(image.left + LOGO_ART.right * image.width).toBeLessThan(width);
    expect(image.top + LOGO_ART.bottom * image.height).toBeLessThan(height);
  }
  expect(logoCrop(60).width).toBeLessThanOrEqual(63); // แถบข้าง 88 หักขอบใน 24 และเส้นขอบ 1
});

it('หน้าเข้าแอปและแถบข้างใช้โลโก้ตัวเดียวกัน', () => {
  expect(read('../src/Entry.tsx')).toContain('<LogoMark height={large ? 130 : 77} />');
  expect(read('../App.tsx')).toContain('{rail && !compact && <View style={s.logo}><LogoMark height={60} /></View>}');
});
