import type { Metadata } from "next";
import { NetworkCustomerDisplay } from "./NetworkCustomerDisplay";
import { parseDisplaySourceMode } from "./display-link-client";

// จอลูกค้าผ่านเครือข่าย (E3) — เปิดบนคอมพิวเตอร์/แท็บเล็ต/ทีวีที่หันหาลูกค้า ไม่ต้องล็อกอิน
// จับคู่ครั้งเดียวด้วยรหัสบนจอ (แคชเชียร์พิมพ์ในแอป POS) แล้วจอจำไว้เอง
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "จอลูกค้า · StoreOS",
  robots: { index: false, follow: false },
};

// ?source=latest = โปรแกรม StoreOS POS (Windows) ที่ขายเองด้วย: รวมบิลเครื่องนี้ + เครื่องที่จับคู่ (E3W)
export default async function NetworkCustomerDisplayPage({ searchParams }: { searchParams: Promise<{ source?: string | string[] }> }) {
  const { source } = await searchParams;
  return <NetworkCustomerDisplay mode={parseDisplaySourceMode(source)} />;
}
