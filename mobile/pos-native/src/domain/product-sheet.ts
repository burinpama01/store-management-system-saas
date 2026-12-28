/** การ์ดเลือกตัวเลือกสินค้า: จอกว้างและมีหลายกลุ่ม ขยายการ์ดแล้ววางกลุ่มคู่กัน จะได้ไม่ล้นจอ */
export function productSheetLayout(width: number, fontScale: number, groupCount: number): { maxWidth: number; columns: 1 | 2 } {
  return width >= 800 && fontScale <= 1.3 && groupCount > 1 ? { maxWidth: 940, columns: 2 } : { maxWidth: 570, columns: 1 };
}
