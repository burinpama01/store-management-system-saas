"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { ATTENDANCE_REQUIRED_HREF, isOpenBeforeClockIn } from "@/modules/attendance/clock-in-gate";

/**
 * พาไปลงเวลาเมื่อเข้าหน้าแบบไม่โหลดหน้าเต็ม (เช่น เพิ่งล็อกอิน กลับจากหน้าขาย หรือกดเมนูจากหน้าลงเวลา)
 * ตัดสินหน้าละครั้งตอนเข้ามา — ค่า required ที่เปลี่ยนระหว่างอยู่หน้าเดิมไม่มีผล (ห้ามพาไประหว่างทำงาน) และห้ามใช้ redirect() ใน layout แทน:
 * router.refresh() จะได้ redirect ซ้ำไม่รู้จบ จอว่างและยิงคำขอรัวใส่เซิร์ฟเวอร์
 */
export function ClockInGate({ required }: { required: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const decidedPath = useRef<string | null>(null);
  useEffect(() => {
    if (decidedPath.current === pathname) return;
    decidedPath.current = pathname;
    if (!required || isOpenBeforeClockIn(pathname)) return;
    router.replace(ATTENDANCE_REQUIRED_HREF);
    // required อาจค้างจากก่อนลงเวลา (กดเมนูทันทีหลังลงเวลาทำให้รีเฟรชเดิมถูกยกเลิก) — ขอค่าใหม่จะได้ไม่ติดวน
    router.refresh();
  }, [pathname, required, router]);
  return null;
}
