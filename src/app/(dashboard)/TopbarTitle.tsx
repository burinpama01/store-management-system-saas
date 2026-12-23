"use client";

import { usePathname } from "next/navigation";
import { pageTitleFor } from "@/shared/navigation/page-titles";

/** หัวแถบบนตามหน้าที่เปิดอยู่ — layout ไม่โหลดใหม่ตอนเปลี่ยนหน้าในแอป จึงอ่านจาก pathname เอง */
export function TopbarTitle() {
  return <div className="page-title -my-0.5 truncate py-0.5">{pageTitleFor(usePathname()) ?? "ระบบจัดการร้าน"}</div>;
}
