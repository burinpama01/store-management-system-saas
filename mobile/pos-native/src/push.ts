/**
 * Push แจ้งเตือน (FCM) — ไฟล์นี้ใช้กับเว็บ/แพลตฟอร์มอื่น: ไม่ทำอะไร
 * แอป iOS/Android ใช้ push.native.ts (Metro เลือกไฟล์ตามแพลตฟอร์มให้เอง)
 */
export type SendToken = (token: string) => Promise<unknown>;

/** ขอสิทธิ์ + ส่ง token ให้เซิร์ฟเวอร์ · คืนฟังก์ชันยกเลิกการฟัง token ใหม่ */
export async function startPush(_send: SendToken): Promise<() => void> {
  return () => undefined;
}

/** ออกจากระบบ: แจ้งเซิร์ฟเวอร์ลบ token แล้วทิ้ง token ในเครื่อง */
export async function stopPush(_send: SendToken | null): Promise<void> {}
