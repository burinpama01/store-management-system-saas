"use client";

/** ปุ่มโหลดหน้าใหม่ของหน้าที่ลูกค้าไปต่อไม่ได้ */
export function ReloadButton({ label = "ลองใหม่อีกครั้ง" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.location.reload()} className="btn-primary min-h-12 w-full max-w-xs text-base">
      {label}
    </button>
  );
}
