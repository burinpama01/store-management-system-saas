import type { KeyValueStorage, PaperDots } from './lan-printer';

export const BT_PRINTER_KEY = 'storeos.btPrinter.v1';
export interface SavedBtPrinter { id: string; name: string; dots: PaperDots }

/** Validates a scanned Bluetooth printer; throws a Thai message the settings screen shows as-is. */
export function makeBtPrinter(id: string, name: string, dots: number): SavedBtPrinter {
  const cleanId = String(id ?? '').trim();
  // iOS gives a UUID, Android a MAC address — both short printable strings.
  if (!cleanId || cleanId.length > 128 || /[\u0000-\u001f]/.test(cleanId)) throw new Error('รหัสเครื่องพิมพ์ Bluetooth ไม่ถูกต้อง');
  if (dots !== 384 && dots !== 576) throw new Error('ขนาดกระดาษไม่ถูกต้อง');
  const cleanName = String(name ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 64) || cleanId;
  return { id: cleanId, name: cleanName, dots };
}

/** A corrupt stored value is ignored rather than used to connect. */
export function parseSavedBtPrinter(raw: string | null): SavedBtPrinter | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<SavedBtPrinter>;
    return makeBtPrinter(String(value.id ?? ''), String(value.name ?? ''), Number(value.dots));
  } catch { return null; }
}
export async function loadBtPrinter(storage: KeyValueStorage) {
  try { return parseSavedBtPrinter(await storage.getItem(BT_PRINTER_KEY)); } catch { return null; }
}
export async function saveBtPrinter(storage: KeyValueStorage, printer: SavedBtPrinter) {
  const valid = makeBtPrinter(printer.id, printer.name, printer.dots);
  await storage.setItem(BT_PRINTER_KEY, JSON.stringify(valid));
  return valid;
}
export const clearBtPrinter = (storage: KeyValueStorage) => storage.removeItem(BT_PRINTER_KEY);
export const btPrinterLabel = (p: SavedBtPrinter) => `${p.name} · ${p.dots === 576 ? '80 mm' : '58 mm'}`;

/** `builtIn` = เครื่องพิมพ์ในตัวของ SUNMI (บันทึกในช่องเดียวกัน แต่ไม่ใช่ Bluetooth) */
export const btPrinterVia = (p: { id: string }) => p.id === 'sunmi:built-in' ? 'เครื่องพิมพ์ในตัว' : 'Bluetooth';
export function btPrintMessage(state: 'confirmed' | 'submitted' | 'unknown', error?: string, builtIn = false) {
  if (state === 'confirmed') return 'เครื่องพิมพ์ยืนยันว่าพิมพ์แล้ว';
  if (state === 'submitted') return builtIn ? 'ส่งไปที่เครื่องพิมพ์ในตัวแล้ว ตรวจว่ากระดาษออกครบ ระบบไม่ส่งซ้ำอัตโนมัติ' : 'ส่งใบเสร็จไปที่เครื่องพิมพ์ Bluetooth แล้ว ตรวจว่ากระดาษออกครบ ระบบไม่ส่งซ้ำอัตโนมัติ';
  return `ไม่ทราบผลการพิมพ์ ตรวจเครื่องก่อนกดพิมพ์ซ้ำ เพราะบางส่วนอาจพิมพ์ไปแล้ว${error ? ` (${error})` : ''}`;
}
