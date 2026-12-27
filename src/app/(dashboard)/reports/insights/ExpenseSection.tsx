"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { BudgetLine, ExpenseGroup, ExpenseReport } from "@/modules/reports/expense-report";

/** สตางค์ครบ 2 ตำแหน่งเสมอเมื่อมีเศษ — ฿6,804.30 ไม่ใช่ ฿6,804.3 */
const baht = (n: number) => `฿${n.toLocaleString("th-TH", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

const thaiDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });

/** รายจ่ายตามหมวด กดดูทีละรายการ — แสดงเฉพาะเจ้าของ/แอดมิน (เซิร์ฟเวอร์ไม่ส่งข้อมูลให้คนอื่น) */
export function ExpenseSection({ report, error, pending = false }: { report: ExpenseReport | null; error: string | null; pending?: boolean }) {
  return (
    <section id="expenses" className={`panel scroll-mt-20 overflow-hidden transition-opacity ${pending ? "opacity-60" : ""}`}>
      <div className="panel-header flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="panel-title">รายจ่าย</h2>
          <p className="text-xs text-[var(--color-text-muted)]">เห็นเฉพาะเจ้าของร้านและแอดมิน · กดที่หมวดเพื่อดูทีละรายการ</p>
        </div>
        <Link href="/accounting" className="text-sm font-bold text-[var(--color-brand)]">
          บันทึกรายจ่าย →
        </Link>
      </div>
      {error || !report ? (
        <p role="alert" className="p-6 text-center text-sm text-[var(--color-danger)]">{error ?? "โหลดรายจ่ายไม่สำเร็จ"}</p>
      ) : (
        <ExpenseBody report={report} />
      )}
    </section>
  );
}

function ExpenseBody({ report }: { report: ExpenseReport }) {
  if (report.groups.length === 0 && report.budgets.length === 0) {
    return <p className="p-6 text-center text-sm text-[var(--color-text-muted)]">ช่วงนี้ยังไม่มีรายจ่ายที่บันทึก และยังไม่ได้ตั้งงบในหน้าจุดคุ้มทุน</p>;
  }
  return (
    <div className="space-y-5 p-4">
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Total label="รายจ่ายรวม" value={report.total} strong />
        <Total label="บันทึกในหน้าบัญชี" value={report.recordedTotal} />
        <Total label="นับเพิ่มจากงบที่ตั้งไว้" value={report.budgetTotal} />
      </dl>

      <div>
        <h3 className="mb-2 text-sm font-bold text-[var(--color-text-primary)]">บันทึกในหน้าบัญชี</h3>
        {report.groups.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">ช่วงนี้ยังไม่มีรายจ่ายที่บันทึก</p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)] overflow-hidden rounded-xl border border-[var(--color-border)]">
            {report.groups.map((group) => (
              <GroupRow key={group.key} group={group} />
            ))}
          </ul>
        )}
      </div>

      <div>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-bold text-[var(--color-text-primary)]">งบที่ตั้งไว้ในหน้าจุดคุ้มทุน (ประมาณการ)</h3>
          <Link href="/costing/break-even" className="text-sm font-bold text-[var(--color-brand)]">
            แก้งบ →
          </Link>
        </div>
        {report.budgets.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">ยังไม่ได้ตั้งค่าเช่า ค่าไฟ หรืองบรายเดือนอื่น</p>
        ) : (
          <ul className="divide-y divide-[var(--color-border)] overflow-hidden rounded-xl border border-dashed border-[var(--color-border)]">
            {report.budgets.map((line) => (
              <BudgetRow key={line.id} line={line} days={report.days} />
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-[var(--color-text-muted)]">
          ใช้งบปัจจุบันเฉลี่ยตามจำนวนวันที่เลือก ถ้ามียอดที่บันทึกจ่ายจริงของเรื่องเดียวกัน จะหักออกก่อนเพื่อไม่ให้นับซ้ำ
          {report.skippedBudgets.length > 0 && ` · ไม่นับงบ ${report.skippedBudgets.join(", ")} เพราะใช้ยอดซื้อจริงจากหน้าบัญชี`}
        </p>
      </div>
    </div>
  );
}

function Total({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="metric-card p-4">
      <dt className="label-muted mb-1">{label}</dt>
      <dd className={`tabular-nums text-[var(--color-text-primary)] ${strong ? "text-2xl font-extrabold" : "text-xl font-bold"}`}>{baht(value)}</dd>
    </div>
  );
}

function Row({ name, detail, value, share, children }: { name: string; detail: string; value: number; share: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-[var(--color-surface-muted)]"
      >
        <span aria-hidden className="w-4 shrink-0 text-lg leading-none text-[var(--color-text-muted)]">{open ? "▾" : "▸"}</span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-bold text-[var(--color-text-primary)]">{name}</span>
          <span className="block text-xs text-[var(--color-text-muted)]">{detail}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-bold tabular-nums text-[var(--color-text-primary)]">{baht(value)}</span>
          <span className="block text-xs tabular-nums text-[var(--color-text-muted)]">{share}%</span>
        </span>
      </button>
      {open && <div className="bg-[var(--color-surface-muted)] px-3 py-2 sm:pl-9">{children}</div>}
    </li>
  );
}

function GroupRow({ group }: { group: ExpenseGroup }) {
  return (
    <Row name={group.name} detail={`${group.items.length.toLocaleString("th-TH")} รายการ`} value={group.total} share={group.share}>
      <ul className="divide-y divide-[var(--color-border)]">
        {group.items.map((item) => (
          <li key={item.id} className="flex items-start gap-3 py-2 text-sm">
            <span className="w-20 shrink-0 text-xs leading-5 text-[var(--color-text-muted)]">{thaiDate(item.date)}</span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-[var(--color-text-primary)]">{item.note ?? "ไม่มีโน้ต"}</span>
              <span className="block text-xs text-[var(--color-text-muted)]">
                {item.paymentMethod === "transfer" ? "โอน" : "เงินสด"}
                {item.coversBudget && ` · หักจากงบ${item.coversBudget}แล้ว`}
              </span>
            </span>
            <span className="shrink-0 tabular-nums text-[var(--color-text-primary)]">{baht(item.amount)}</span>
          </li>
        ))}
      </ul>
    </Row>
  );
}

function BudgetRow({ line, days }: { line: BudgetLine; days: number }) {
  return (
    <Row name={line.name} detail={`จากงบ เดือนละ ${baht(line.monthlyAmount)}`} value={line.counted} share={line.share}>
      <dl className="space-y-1 py-1 text-sm text-[var(--color-text-secondary)]">
        <Line label={`งบเฉลี่ย ${days.toLocaleString("th-TH")} วัน`} value={baht(line.prorated)} />
        <Line label="หักยอดที่บันทึกจ่ายจริงแล้ว" value={line.recorded > 0 ? `-${baht(line.recorded)}` : baht(0)} />
        <Line label="นับเพิ่มในรายงาน" value={baht(line.counted)} strong />
      </dl>
      <p className="text-xs text-[var(--color-text-muted)]">ประเภท: {line.typeLabel}</p>
    </Row>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-bold text-[var(--color-text-primary)]" : ""}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
