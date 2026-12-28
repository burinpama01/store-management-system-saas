import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { productSheetLayout } from '../src/domain/product-sheet';

describe('การ์ดเลือกตัวเลือกสินค้า', () => {
  it('จอกว้างที่มีหลายกลุ่มวางสองคอลัมน์ จอแคบ/ตัวหนังสือใหญ่/กลุ่มเดียวใช้คอลัมน์เดียว', () => {
    expect(productSheetLayout(1280, 1, 3)).toEqual({ maxWidth: 940, columns: 2 });
    for (const [width, scale, groups] of [[390, 1, 3], [1280, 1.5, 3], [1280, 1, 1], [1280, 1, 0]]) expect(productSheetLayout(width, scale, groups).columns).toBe(1);
  });
  it('ปุ่มเพิ่มลงบิลและข้อความเตือนอยู่นอกส่วนที่เลื่อน จึงเห็นตลอด', () => {
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
    const footer = app.indexOf("{sheet === 'product' && product ? <View style={bs.payFooter}>");
    expect(footer).toBeGreaterThan(app.lastIndexOf('</ScrollView>', footer)); expect(app.slice(app.lastIndexOf('</ScrollView>', footer), footer)).not.toContain('<ScrollView');
    expect(app.slice(footer, footer + 400)).toContain('label="เพิ่มลงบิล"'); expect(app.slice(footer, footer + 200)).toContain('{message ?');
    expect(app.split('label="เพิ่มลงบิล"')).toHaveLength(2); expect(readFileSync(new URL('../src/ProductOptions.tsx', import.meta.url), 'utf8')).toContain("Keyboard.addListener('keyboardDidShow'");
  });
});
