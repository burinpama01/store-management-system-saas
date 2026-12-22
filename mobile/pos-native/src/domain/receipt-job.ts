/** งานพิมพ์ใบเสร็จหนึ่งใบ — id ใหม่ทุกครั้งที่กดพิมพ์ */
export interface ReceiptJob { id: string; orderId: string }
export interface ReceiptPrintResult { ok: boolean; message: string }
export interface ReceiptPrintState { busy: boolean; ok: boolean; message: string }

export const NO_RECEIPT_PRINTER = 'ยังไม่ได้บันทึกเครื่องพิมพ์ Bluetooth หรือ WiFi · ตั้งค่าที่ เพิ่มเติม › เครื่องพิมพ์';
export const PRINT_INTERRUPTED = 'การพิมพ์ถูกขัดจังหวะ ตรวจกระดาษก่อนกดพิมพ์ซ้ำ';
export const PRINT_BUSY: ReceiptPrintState = { busy: true, ok: false, message: 'กำลังพิมพ์ใบเสร็จ…' };

/** บิลที่กำลังพิมพ์อยู่ — เช็กทันที ไม่รอ React วาดใหม่ แตะปุ่มรัวสองครั้งจึงได้ใบเดียว */
export class PrintGuard {
  private readonly active = new Set<string>();
  begin(orderId: string): boolean { if (this.active.has(orderId)) return false; this.active.add(orderId); return true; }
  end(orderId: string) { this.active.delete(orderId); }
  reset() { this.active.clear(); }
}

const started = new Set<string>();
/** true ครั้งเดียวต่องาน — กันกระดาษออกซ้ำเมื่อหน้าจอถูกสร้างใหม่ระหว่างพิมพ์ */
export function claimPrintJob(id: string): boolean {
  if (started.has(id)) return false;
  started.add(id);
  return true;
}
