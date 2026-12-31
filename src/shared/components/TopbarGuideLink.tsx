"use client";

import { usePathname } from "next/navigation";
import { GuideHelpLink } from "./GuideHelpLink";

/** layout ไม่โหลดใหม่ตอนเปลี่ยนหน้าในแอป จึงอ่าน pathname เอง (แบบเดียวกับ TopbarTitle) */
export function TopbarGuideLink() {
  return <GuideHelpLink pathname={usePathname()} />;
}
