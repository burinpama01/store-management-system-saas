"use client";

import { useEffect } from "react";
import { Button } from "@/shared/components/ui";

/** หน้าพังกลางทาง — ปุ่ม "ลองอีกครั้ง" โหลดเฉพาะส่วนที่พังใหม่ ไม่ต้องเริ่มจากหน้าแรก */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="grid min-h-screen place-items-center bg-[var(--canvas)] px-4">
      <div className="panel max-w-md space-y-4 p-8 text-center" role="alert">
        <h1 className="page-title">หน้านี้เปิดไม่สำเร็จ</h1>
        <p className="text-sm text-[var(--ink-2)]">
          ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง ถ้าเพิ่งกดบันทึกหรือรับเงิน ให้ตรวจรายการล่าสุดก่อนทำซ้ำ
        </p>
        {error.digest && <p className="text-xs text-[var(--muted)]">รหัสแจ้งปัญหา: {error.digest}</p>}
        <div className="flex flex-col gap-2">
          <Button variant="primary" className="min-h-11" onClick={reset}>
            ลองอีกครั้ง
          </Button>
          <Button variant="secondary" className="min-h-11" onClick={() => window.location.reload()}>
            โหลดหน้าใหม่
          </Button>
        </div>
      </div>
    </main>
  );
}
