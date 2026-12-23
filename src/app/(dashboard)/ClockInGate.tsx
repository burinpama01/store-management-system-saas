"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { ATTENDANCE_REQUIRED_HREF, isOpenBeforeClockIn } from "@/modules/attendance/clock-in-gate";

/**
 * พาไปลงเวลาเมื่อเข้าหลังร้านแบบไม่โหลดหน้าเต็ม (เช่น เพิ่งล็อกอิน หรือกลับจากหน้าขาย)
 * ตัดสินครั้งเดียวตอนเข้ามา — ห้ามพาไประหว่างทำงาน และห้ามใช้ redirect() ใน layout แทน:
 * router.refresh() จะได้ redirect ซ้ำไม่รู้จบ จอว่างและยิงคำขอรัวใส่เซิร์ฟเวอร์
 */
export function ClockInGate({ required }: { required: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const decided = useRef(false);
  useEffect(() => {
    if (decided.current) return;
    decided.current = true;
    if (required && !isOpenBeforeClockIn(pathname)) router.replace(ATTENDANCE_REQUIRED_HREF);
  }, [pathname, required, router]);
  return null;
}
