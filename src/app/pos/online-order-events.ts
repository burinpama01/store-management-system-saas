/** event ที่ตัวแจ้งเตือนยิงเมื่อมีออเดอร์ออนไลน์ใหม่ — ตั๋วออนไลน์ใน POS โหลดใหม่ทันทีไม่ต้องรอรอบ (แยกไฟล์เล็กกันตัวแจ้งเตือนดึงโค้ด POS ทั้งก้อน) */
export const ONLINE_ORDER_REFRESH_EVENT = "storeos:online-orders-refresh";

/** event ที่หน้า POS ยิงหลังถามรายการรอรับสำเร็จ (detail: AwaitingOnlineSnapshot) — ตัวแจ้งเตือนใช้หยุดเสียงของใบที่ถูกรับแล้ว */
export const ONLINE_ORDER_AWAITING_EVENT = "storeos:online-orders-awaiting";
