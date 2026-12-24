import { unstable_rethrow } from "next/navigation";

export const CONNECTION_LOST_TEXT = "เชื่อมต่อไม่ได้ ข้อมูลที่กรอกยังอยู่ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง";

/**
 * ใช้ใน catch ของการเรียก server action จากหน้าจอ: เน็ตหลุด/คำตอบหายจะ throw ออกมา
 * ถ้าไม่ดักภายใน transition React จะถอดทั้งหน้าทิ้ง ข้อมูลที่กรอกไว้หายหมด
 * — redirect ของ Next (เช่น session หมดอายุ → /login) ต้องปล่อยผ่านเสมอ
 */
export function connectionErrorText(error: unknown, text: string = CONNECTION_LOST_TEXT): string {
  unstable_rethrow(error);
  return text;
}
