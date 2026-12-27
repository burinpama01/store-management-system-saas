import { useEffect, useState } from 'react';
import { posDevice } from '../modules/pos-device';

/**
 * รูปเมนูในเครื่อง: ย่อครั้งเดียวแล้วเก็บเป็นไฟล์ (Android) สลับหน้าแล้วไม่โหลด/ไม่ถอดรหัสรูปเต็มใหม่
 * รูปที่ร้านเปลี่ยนได้ URL ใหม่เสมอ (อัปโหลดลงโฟลเดอร์สุ่มใหม่ทุกครั้ง) จึงไม่ค้างรูปเก่า
 */
const files = new Map<string, string>();
const waiting = new Map<string, Promise<string | null>>();

export function loadMenuImage(url: string, thumb = posDevice.thumb): Promise<string | null> {
  if (!thumb || !url.startsWith('https://')) return Promise.resolve(null);
  const known = files.get(url); if (known) return Promise.resolve(known);
  let task = waiting.get(url);
  if (!task) {
    task = thumb(url).then(file => { files.set(url, file); return file; }, () => null).finally(() => waiting.delete(url));
    waiting.set(url, task);
  }
  return task;
}
/** ไฟล์ในเครื่องถูกล้าง (ระบบล้างแคช) → ใช้ URL เดิมแล้วทำไฟล์ใหม่ครั้งหน้า */
export function forgetMenuImage(url: string): void { files.delete(url); }

/** null = ยังเตรียมไฟล์อยู่ (อย่าเพิ่งโหลดรูปเต็ม) */
export function useMenuImage(url: string | null | undefined): { uri: string | null; local: boolean } {
  const [state, setState] = useState<{ url: string; file: string | null } | null>(null);
  const known = url ? files.get(url) : undefined;
  useEffect(() => {
    if (!url || files.has(url)) return;
    let live = true; void loadMenuImage(url).then(file => { if (live) setState({ url, file }); });
    return () => { live = false; };
  }, [url]);
  if (!url) return { uri: null, local: false };
  if (known) return { uri: known, local: true };
  if (!posDevice.thumb || !url.startsWith('https://')) return { uri: url, local: false };
  return state?.url === url ? { uri: url, local: false } : { uri: null, local: false };
}
