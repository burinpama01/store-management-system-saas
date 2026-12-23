import type { ReactNode } from "react";
import { pageMetadata } from "@/shared/navigation/page-titles";

// หน้านี้เป็น client component ตั้งชื่อแท็บเองไม่ได้
export const metadata = pageMetadata("/update-password");

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
