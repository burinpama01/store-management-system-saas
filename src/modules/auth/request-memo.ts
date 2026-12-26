import { cache } from "react";
import { cookies, headers } from "next/headers";
import { getNativeRequestContext } from "@/modules/native-pos/request-context";

/**
 * จำผลลัพธ์ "ภายในคำขอเดียว" ให้ใช้ได้ทั้งตอน render หน้า, server action และ route handler
 *
 * ทำไมไม่ใช้ cache() ของ React อย่างเดียว: มันจำให้เฉพาะตอน render เท่านั้น ใน server action กับ route handler
 * มันเรียกฟังก์ชันจริงทุกครั้ง — คำขอ poll 1 ครั้งจึงเคยถาม Supabase เรื่องล็อกอิน/สิทธิ์ซ้ำ 8–15 รอบ
 *
 * ขอบเขตความปลอดภัย:
 * - ผูกกับ object headers ของคำขอนั้น (WeakMap) — ไม่มีทางข้ามไปคำขออื่นหรือผู้ใช้อื่น
 * - key รวมคุกกี้ล็อกอิน + ร้านที่เลือก: ล็อกอิน/ออก/สลับร้านกลางคำขอ = อ่านใหม่
 * - หมดอายุใน 5 วินาที: งานที่รันนานในคำขอเดียวยังตรวจสิทธิ์ใหม่
 * - ไม่จำผลที่ล้มเหลวหรือว่าง (ยังไม่ล็อกอิน/อ่านไม่ได้)
 * - ระหว่าง render ใช้ cache() ของ React ตามเดิม: หน้าที่ render ต่อจาก action เห็นข้อมูลที่เพิ่งแก้เสมอ
 */
export const REQUEST_MEMO_TTL_MS = 5_000;

type Entry = { value: Promise<unknown>; expires: number };
const memo = new WeakMap<object, Map<string, Entry>>();

// ในช่วง render cache() คืน object เดิม นอกช่วง render คืนตัวใหม่ทุกครั้ง
const renderProbe = cache(() => ({}));
const isRendering = () => renderProbe() === renderProbe();

async function requestScope(): Promise<{ scope: object; key: string } | null> {
  const native = getNativeRequestContext();
  if (native) return { scope: native, key: "" };
  try {
    const [scope, jar] = await Promise.all([headers(), cookies()]);
    const key = jar
      .getAll()
      .filter((c) => c.name.startsWith("sb-") || c.name === "selected_store_id")
      .map((c) => `${c.name}=${c.value}`)
      .join(";");
    return { scope, key };
  } catch {
    return null; // เรียกนอกคำขอ (สคริปต์/เทสต์) = ไม่จำ
  }
}

export function requestMemo<T>(name: string, load: () => Promise<T>, isKeepable: (value: T) => boolean = () => true) {
  const duringRender = cache(load);
  return async (): Promise<T> => {
    if (isRendering()) return duringRender();
    const request = await requestScope();
    if (!request) return load();

    let entries = memo.get(request.scope);
    if (!entries) memo.set(request.scope, (entries = new Map()));
    const key = `${name}|${request.key}`;
    const hit = entries.get(key);
    if (hit && hit.expires > Date.now()) return hit.value as Promise<T>;

    const value = load();
    const entry: Entry = { value, expires: Date.now() + REQUEST_MEMO_TTL_MS };
    entries.set(key, entry);
    const drop = () => {
      if (entries.get(key) === entry) entries.delete(key);
    };
    value.then((v) => { if (!isKeepable(v)) drop(); }, drop);
    return value;
  };
}
