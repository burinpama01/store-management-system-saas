import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-[var(--canvas)] px-4">
      <div className="panel max-w-md space-y-4 p-8 text-center">
        <h1 className="page-title">ไม่พบหน้านี้</h1>
        <p className="text-sm text-[var(--ink-2)]">
          ลิงก์อาจพิมพ์ผิดหรือถูกยกเลิกแล้ว ถ้าสแกน QR ของร้านมา กรุณาแจ้งพนักงานเพื่อขอ QR ใหม่
        </p>
        <Link href="/" className="btn-primary inline-flex min-h-11 items-center">
          ไปหน้าแรก
        </Link>
      </div>
    </main>
  );
}
