import Link from "next/link";
import type { QrReadiness } from "@/modules/qr-ordering/readiness";

export function QrReadinessCard({ readiness }: { readiness: QrReadiness }) {
  const { ready, checks, openTableHint } = readiness;
  const doneCount = checks.filter((c) => c.done).length;
  return (
    <section
      aria-label="ความพร้อมของ QR"
      className={`rounded-[var(--radius-lg)] border p-4 print:hidden ${ready ? "border-green-200 bg-green-50" : "border-amber-300 bg-amber-50"}`}
    >
      <h2 className="text-base font-bold text-[var(--ink)]">
        {ready ? "QR พร้อมใช้" : `ลูกค้ายังสแกนสั่งไม่ได้ · เสร็จแล้ว ${doneCount} จาก ${checks.length} ข้อ`}
      </h2>
      <ul className="mt-2 space-y-2">
        {checks
          .filter((c) => !ready || c.hint)
          .map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span
                aria-hidden="true"
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${c.done ? "bg-green-700 text-white" : "border-2 border-amber-600 bg-white"}`}
              >
                {c.done ? "✓" : ""}
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-semibold text-[var(--ink)]">
                  {c.title}
                  <span className="sr-only">{c.done ? " (เสร็จแล้ว)" : " (ยังไม่เสร็จ)"}</span>
                </span>
                {c.hint && <span className="block text-[var(--ink-2)]">{c.hint}</span>}
              </span>
              {c.href && (
                <Link href={c.href} className="btn-secondary inline-flex min-h-11 items-center px-3 text-sm">
                  {c.linkLabel}
                </Link>
              )}
            </li>
          ))}
      </ul>
      <p className="mt-3 text-sm text-[var(--ink-2)]">
        <strong>วิธีเปิดโต๊ะ:</strong> {openTableHint}
      </p>
    </section>
  );
}
