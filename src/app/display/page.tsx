import type { Metadata } from "next";
import { NetworkCustomerDisplay } from "./NetworkCustomerDisplay";

// จอลูกค้าผ่านเครือข่าย (E3) — เปิดบนคอมพิวเตอร์/แท็บเล็ต/ทีวีที่หันหาลูกค้า ไม่ต้องล็อกอิน
// จับคู่ครั้งเดียวด้วยรหัสบนจอ (แคชเชียร์พิมพ์ในแอป POS) แล้วจอจำไว้เอง
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "จอลูกค้า · StoreOS",
  robots: { index: false, follow: false },
};

export default function NetworkCustomerDisplayPage() {
  return <NetworkCustomerDisplay />;
}
