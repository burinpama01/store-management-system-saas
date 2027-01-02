"use client";

import { useState } from "react";
import { formatUsageQty, wasteLines, type OwnUseReport, type WasteReport } from "@/modules/costing/usage";
import { money } from "../CostingChrome";

const card = "rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4";
const KIND_LABELS = { owner: "เจ้าของ", staff: "พนักงาน" } as const;
const itemName = (item: { name: string; options: string[] }) => [item.name, ...item.options].join(" · ");

/** ของเสียเป็นบาท แยกตามสาเหตุ (ผู้จัดการขึ้นไป) */
export function WasteSection({ waste, error }: { waste: WasteReport | null; error: string | null }) {
  if (error) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>;
  if (!waste) return null;
  const { lines, total } = wasteLines(waste);
  return (
    <section className={card} aria-labelledby="usage-waste">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="usage-waste" className="text-base font-semibold text-[var(--ink)]">ของเสีย</h3>
        <p className="text-base font-bold tabular-nums text-[var(--ink)]">{money(total)} บาท</p>
      </div>
      <dl className="mt-3 divide-y divide-[var(--border)] text-sm">
        {lines.map((line) => (
          <div key={line.key} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="min-w-0 text-[var(--ink)]">
              {line.label}
              {line.hint && <span className="ml-2 text-[var(--muted)]">{line.hint}</span>}
            </dt>
            <dd className="shrink-0 tabular-nums text-[var(--ink)]">{money(line.cost)}</dd>
          </div>
        ))}
      </dl>
      {waste.shortTop.length > 0 && (
        <p className="mt-2 text-sm text-[var(--muted)]">
          ขาดมากสุด: {waste.shortTop.map((item) => `${item.name} ${formatUsageQty(item.qty)} ${item.unit} (${money(item.cost)})`).join(" · ")}
        </p>
      )}
      {waste.billPending > 0 && <p className="mt-2 text-sm text-[var(--muted)]">ขาดเพราะบิลซื้อยังไม่ลง {money(waste.billPending)} บาท ไม่นับเป็นของเสีย</p>}
      <p className="mt-2 text-sm text-[var(--muted)]">คิดจากต้นทุนวันที่ใช้ ไม่ใช่ราคาขาย ราคาเปลี่ยนทีหลังตัวเลขนี้ไม่เปลี่ยน</p>
    </section>
  );
}

/** ใครใช้เองมากที่สุด (เจ้าของ/แอดมินเท่านั้น) */
export function OwnUseSection({ report, error, timeZone }: { report: OwnUseReport | null; error: string | null; timeZone: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (error) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>;
  if (!report) return null;
  const dateTime = (iso: string) =>
    new Intl.DateTimeFormat("th-TH", { timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  const total = report.people.reduce((sum, person) => sum + person.cost, report.forgotten);
  return (
    <section className={card} aria-labelledby="usage-own">
      <h3 id="usage-own" className="text-base font-semibold text-[var(--ink)]">ใครใช้เองเท่าไร</h3>
      <p className="mt-1 text-sm text-[var(--muted)]">เห็นเฉพาะเจ้าของและแอดมิน · นับเฉพาะที่กดบันทึก คนที่ลืมกดจะดูใช้น้อยกว่าจริง</p>
      {report.people.length === 0 && report.forgotten === 0 ? (
        <p className="mt-3 text-sm text-[var(--muted)]">ยังไม่มีรายการใช้เองในช่วงนี้</p>
      ) : (
        <ul className="mt-3 divide-y divide-[var(--border)] text-sm">
          {report.people.map((person) => {
            const open = openId === person.userId;
            const entries = report.entries.filter((entry) => entry.userId === person.userId);
            return (
              <li key={person.userId}>
                <button
                  type="button"
                  aria-expanded={open}
                  className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left"
                  onClick={() => setOpenId(open ? null : person.userId)}
                >
                  <span className="min-w-0">
                    <span className="font-semibold text-[var(--ink)]">{person.name}</span>
                    {person.name !== KIND_LABELS[person.kind] && <span className="ml-2 text-[var(--muted)]">{KIND_LABELS[person.kind]}</span>}
                    <span className="block text-[var(--muted)]">
                      {[
                        person.top && `มากสุด ${itemName(person.top)} ${formatUsageQty(person.top.qty)} ${person.top.unit}`,
                        person.menus > 0 && `ทำเมนู ${formatUsageQty(person.menus)} ที่`,
                        person.picks > 0 && `หยิบของ ${formatUsageQty(person.picks)} ครั้ง`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">{money(person.cost)}</span>
                </button>
                {open && (
                  <ul className="mb-3 space-y-2 rounded-lg bg-[var(--surface-muted)] p-3">
                    {entries.map((entry) => (
                      <li key={entry.id} className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0">
                          {itemName(entry)} {formatUsageQty(entry.quantity)} {entry.unit}
                          {entry.ownCup && " · แก้วส่วนตัว"}
                          {!entry.hasRecipe && " · ไม่มีสูตร ไม่ได้ตัดของ"}
                          <span className="block text-xs text-[var(--muted)]">
                            {dateTime(entry.createdAt)} · บันทึกโดย {entry.createdBy}
                            {entry.note && ` · ${entry.note}`}
                          </span>
                        </span>
                        <span className="shrink-0 tabular-nums">{money(entry.cost)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
          {report.forgotten > 0 && (
            <li className="flex min-h-12 items-center justify-between gap-3 py-2">
              <span className="text-[var(--ink)]">ไม่ระบุชื่อ <span className="text-[var(--muted)]">เลือกสาเหตุตอนนับว่าใช้เองแต่ลืมบันทึก</span></span>
              <span className="shrink-0 font-semibold tabular-nums">{money(report.forgotten)}</span>
            </li>
          )}
          <li className="flex min-h-12 items-center justify-between gap-3 py-2 font-bold text-[var(--ink)]">
            <span>รวม</span>
            <span className="tabular-nums">{money(total)}</span>
          </li>
        </ul>
      )}
    </section>
  );
}
