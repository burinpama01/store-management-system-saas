import Link from "next/link";
import { ReloadButton } from "@/shared/components/ReloadButton";

/** สั่งออนไลน์ไม่ได้ตอนนี้ — ให้โทรสั่ง / กลับไปหน้าที่เปิดอยู่จริง / ลองใหม่ */
export function OrderingClosedActions({
  phone,
  backHref,
  backLabel,
}: {
  phone?: string | null;
  backHref: string | null;
  backLabel: string;
}) {
  const dial = phone?.replace(/[^\d+]/g, "") ?? "";
  return (
    <div className="flex w-full max-w-xs flex-col items-center gap-2">
      {dial && (
        <a href={`tel:${dial}`} className="btn-primary min-h-12 w-full text-base">
          โทรสั่งกับร้าน {phone}
        </a>
      )}
      {backHref && (
        <Link href={backHref} className="btn-secondary min-h-12 w-full text-base">
          {backLabel}
        </Link>
      )}
      {!dial && !backHref && <ReloadButton />}
    </div>
  );
}
