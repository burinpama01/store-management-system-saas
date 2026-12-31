import { guideHrefFor } from "@/modules/guide/routes";

/** ปุ่ม "วิธีใช้" — เปิดแท็บใหม่เสมอ เพื่อไม่ให้บิลหรือฟอร์มที่ทำค้างไว้หาย */
export function GuideHelpLink({ pathname, compact = false }: { pathname: string | null; compact?: boolean }) {
  const href = guideHrefFor(pathname);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      className="btn-secondary min-h-11 shrink-0 whitespace-nowrap px-3 text-xs"
      aria-label="วิธีใช้หน้านี้ (เปิดแท็บใหม่)"
      title="วิธีใช้"
    >
      <span aria-hidden="true">?</span>
      <span className={compact ? "hidden 2xl:inline" : "hidden sm:inline"}>&nbsp;วิธีใช้</span>
    </a>
  );
}
