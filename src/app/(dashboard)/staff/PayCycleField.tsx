"use client";

import { useState } from "react";
import {
  cycleLabel,
  defaultPayDayFor,
  nextCycleEffectiveFrom,
  payCycleOn,
  payDayLabel,
  sortCycleHistory,
  userPeriodContaining,
  type CycleRule,
  type PayCycleEntry,
} from "@/modules/hr/advanced/employee-pay-cycle";

function fmt(d: string): string {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function entryLabel(e: Pick<PayCycleEntry, "startDay" | "payDay"> | null, store: CycleRule): string {
  if (!e || e.startDay == null) return `ใช้รอบของร้าน (${cycleLabel(store.startDay)} · จ่าย${payDayLabel(store.payDay)})`;
  return `รอบ ${cycleLabel(e.startDay)} · จ่าย${payDayLabel(e.payDay ?? defaultPayDayFor(e.startDay))}`;
}

/**
 * รอบเงินเดือนรายคน (แผน Per-Employee Pay Cycle v1) — อยู่ในฟอร์มข้อมูลพนักงาน
 * server ตรวจซ้ำทั้งหมด (สวิตช์/งวดเปิดแก้ค้าง/วันมีผล) — หน้านี้แสดงผลที่จะเกิดเท่านั้น
 */
export function PayCycleField({
  history,
  store,
  today,
  hasPayslip,
}: {
  history: PayCycleEntry[];
  store: CycleRule;
  today: string;
  /** ไม่เคยมีสลิป = server ให้มีผลตั้งแต่งวดปัจจุบันของรอบใหม่ (ไม่มีงวดเชื่อม) */
  hasPayslip: boolean;
}) {
  const sorted = sortCycleHistory(history);
  const latest = sorted.at(-1) ?? null;
  const effective = payCycleOn(sorted, today);
  const pending = latest && latest.effectiveFrom > today ? latest : null;
  const [mode, setMode] = useState<"store" | "custom">(latest?.startDay != null ? "custom" : "store");
  const [startDay, setStartDay] = useState<number>(latest?.startDay ?? store.startDay);
  const [payDay, setPayDay] = useState<number>(latest?.startDay != null ? latest.payDay ?? defaultPayDayFor(latest.startDay) : defaultPayDayFor(store.startDay));
  const [payDayTouched, setPayDayTouched] = useState(false);

  const next = mode === "custom" ? { startDay, payDay } : { startDay: null, payDay: null };
  const unchanged = latest
    ? latest.startDay == null
      ? next.startDay == null
      : next.startDay === latest.startDay && next.payDay === (latest.payDay ?? defaultPayDayFor(latest.startDay))
    : next.startDay == null;
  // ตัวอย่างผล — ใช้กติกาเดียวกับ server (เคยมีสลิป = หลังงวดปัจจุบันจบ · ไม่เคย = ตั้งแต่งวดนี้)
  const effectiveFrom = unchanged ? null : nextCycleEffectiveFrom({ history: sorted, store, today, next, applyNow: !hasPayslip });
  const firstPeriod = effectiveFrom
    ? userPeriodContaining([...sorted.filter((e) => e.effectiveFrom <= today), { effectiveFrom, ...next }], store, effectiveFrom)
    : null;

  return (
    <div className="text-xs font-medium text-gray-600 lg:col-span-3">
      รอบเงินเดือน
      <input type="hidden" name="payCycleMode" value={mode} />
      <div className="mt-1 flex flex-wrap gap-2">
        {(["store", "custom"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            aria-pressed={mode === m}
            className={`min-h-11 rounded-lg border px-3 text-sm ${
              mode === m ? "border-orange-500 bg-orange-50 font-semibold text-orange-700" : "border-gray-300 text-gray-700"
            }`}
          >
            {m === "store" ? `ใช้ของร้าน (${cycleLabel(store.startDay)})` : "กำหนดเอง"}
          </button>
        ))}
      </div>
      {mode === "custom" && (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-medium text-gray-600">
            วันเริ่มรอบ (1–28)
            <input
              name="payCycleStartDay"
              type="number"
              min={1}
              max={28}
              value={startDay}
              onChange={(e) => {
                const v = Math.min(28, Math.max(1, Number(e.target.value) || 1));
                setStartDay(v);
                if (!payDayTouched) setPayDay(defaultPayDayFor(v));
              }}
              className="mt-1 w-full min-h-11 rounded-lg border border-gray-300 px-3"
              style={{ fontSize: 16 }}
            />
            <span className="mt-1 block text-[11px] font-normal text-gray-400">→ รอบ {cycleLabel(startDay)}</span>
          </label>
          <label className="text-xs font-medium text-gray-600">
            วันจ่าย
            <select
              name="payCyclePayDay"
              value={payDay}
              onChange={(e) => {
                setPayDay(Number(e.target.value));
                setPayDayTouched(true);
              }}
              className="mt-1 w-full min-h-11 rounded-lg border border-gray-300 px-3"
              style={{ fontSize: 16 }}
            >
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>วันที่ {d}</option>
              ))}
              <option value={0}>วันสุดท้ายของเดือน</option>
            </select>
            <span className="mt-1 block text-[11px] font-normal text-gray-400">ค่าเริ่มต้น = วันจบรอบ</span>
          </label>
        </div>
      )}
      <p className="mt-2 text-[11px] font-normal text-gray-500">
        ตอนนี้: {entryLabel(effective, store)}
        {pending && ` · จะเปลี่ยนเป็น ${entryLabel(pending, store)} ตั้งแต่ ${fmt(pending.effectiveFrom)}`}
      </p>
      {effectiveFrom && firstPeriod && (
        <p className="mt-1 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-normal text-amber-800">
          {hasPayslip ? `มีผลหลังงวดปัจจุบันจบ: เริ่ม ${fmt(effectiveFrom)}` : "ยังไม่เคยมีสลิป: ใช้รอบใหม่ตั้งแต่งวดนี้"}
          {firstPeriod.bridge
            ? ` · งวดเชื่อม ${fmt(firstPeriod.start)}–${fmt(firstPeriod.end)} (คิดเงินตามจำนวนวันจริง จ่าย ${fmt(firstPeriod.payDate)}) แล้วจึงเข้ารอบใหม่`
            : ` · งวดแรก ${fmt(firstPeriod.start)}–${fmt(firstPeriod.end)}`}
        </p>
      )}
      {sorted.length > 0 && (
        <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-[11px] font-normal text-gray-600">
          <div className="mb-1 font-medium text-gray-700">ประวัติรอบเงินเดือน</div>
          {[...sorted].reverse().slice(0, 6).map((h) => (
            <div key={h.effectiveFrom} className="flex gap-2 border-t border-gray-200 py-1 first:border-t-0">
              <span className="w-32 shrink-0">ตั้งแต่ {fmt(h.effectiveFrom)}</span>
              <span>{entryLabel(h, store)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
