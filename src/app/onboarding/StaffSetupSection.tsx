import Link from "next/link";
import type { getStaffSetup } from "@/modules/onboarding/staff-setup";

/** ขั้นเตรียมพนักงาน — แสดงเมื่อร้านตอบว่ามีพนักงาน (setup = null คืออ่านสถานะไม่ได้) */
export function StaffSetupSection({ setup }: { setup: ReturnType<typeof getStaffSetup> | null }) {
  return (
    <section className="mt-8 space-y-3" aria-labelledby="staff-setup-heading">
      <div>
        <h2 id="staff-setup-heading" className="text-lg font-extrabold text-[var(--ink)]">
          เตรียมพนักงาน{setup ? ` ${setup.completed}/${setup.steps.length} ขั้น` : ""}
        </h2>
        <p className="text-sm text-[var(--muted)]">ทำก่อนหรือหลังเปิดขายก็ได้ ไม่ต้องรอให้ครบก่อนขายบิลแรก</p>
      </div>
      {setup ? (
        setup.steps.map((step) => {
          const done = step.status === "complete";
          return (
            <Link
              key={step.id}
              href={step.href}
              className={`flex items-start gap-4 rounded-[var(--radius-lg)] border p-4 transition-colors hover:border-[var(--tenant-primary)] ${
                done ? "border-green-200 bg-green-50/60" : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <span
                role="img"
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-extrabold ${
                  done ? "bg-green-700 text-white" : "bg-[var(--tenant-primary-soft)] text-[var(--tenant-primary-strong)]"
                }`}
                aria-label={done ? "เสร็จแล้ว" : "ยังไม่เสร็จ"}
              >
                {done ? "✓" : "•"}
              </span>
              <span className="min-w-0">
                <span className="block font-bold text-[var(--ink)]">{step.title}</span>
                <span className="block text-sm text-[var(--muted)]">{step.desc}</span>
              </span>
            </Link>
          );
        })
      ) : (
        <p className="rounded-[var(--radius-lg)] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          โหลดสถานะพนักงานไม่สำเร็จ ลองรีเฟรช หรือไปที่หน้า{" "}
          <Link href="/staff" className="font-bold underline">
            พนักงาน
          </Link>
        </p>
      )}
    </section>
  );
}
