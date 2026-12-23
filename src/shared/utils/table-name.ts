/**
 * ชื่อโต๊ะที่ทุกจอใช้ร่วมกัน (ต่อท้ายคำว่า "โต๊ะ"): "2 (Center)" หรือ "2" เมื่อไม่ได้ตั้งชื่อ
 * กติกาเดียวกับ trigger set_table_display_name ใน migration 20261229120000 (แก้ที่หนึ่งต้องแก้อีกที่)
 */
export function tableDisplayName(table: { number: string | number; label?: string | null }): string {
  const number = String(table.number);
  const label = table.label?.trim();
  if (!label || [number, `โต๊ะ ${number}`, `โต๊ะ${number}`].includes(label)) return number;
  return `${number} (${label})`;
}
