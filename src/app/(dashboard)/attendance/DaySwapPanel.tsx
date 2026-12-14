"use client";

import { useMemo, useState } from "react";
import { Button } from "@/shared/components/ui";
import { addDays, weekdayOf, workingDaysOn } from "@/modules/hr/working-days";
import { WEEKDAY_LABELS } from "@/modules/hr/types";
import type { SwapPanelData } from "./swap-panel-data";

function weekOf(date: string, startDay: number): string[] {
  const sd = Number.isInteger(startDay) && startDay >= 0 && startDay <= 6 ? startDay : 1;
  const start = addDays(date, -((weekdayOf(date) - sd + 7) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

function fmt(d: string): string {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("th-TH", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * สลับวันหยุดเฉพาะสัปดาห์ — เลือกวันหยุดประจำที่จะมาทำงาน + วันทำงานที่จะไปหยุดแทน (สัปดาห์เดียวกัน)
 * server ตรวจซ้ำทุกกติกา (วันหยุดร้าน/งวดที่ปิด/ช่วงเป็นพนักงาน) — หน้านี้ช่วยเลือกให้ถูกเท่านั้น
 */
export function DaySwapPanel({
  data,
  busy,
  onSwap,
  onCancel,
}: {
  data: SwapPanelData;
  busy: boolean;
  onSwap: (fd: FormData, reset: () => void) => void;
  onCancel: (swapGroup: string) => void;
}) {
  const [userId, setUserId] = useState("");
  const [anchor, setAnchor] = useState(data.today);
  const [workDate, setWorkDate] = useState("");
  const [offDate, setOffDate] = useState("");
  const [note, setNote] = useState("");

  const member = data.members.find((m) => m.userId === userId) ?? null;
  const week = useMemo(() => (/^\d{4}-\d{2}-\d{2}$/.test(anchor) ? weekOf(anchor, data.weeklyStartDay) : []), [anchor, data.weeklyStartDay]);
  const swappedDates = useMemo(() => {
    const set = new Map<string, "off" | "work">();
    for (const s of data.swaps) {
      if (s.userId !== userId) continue;
      set.set(s.workDate, "work");
      set.set(s.offDate, "off");
    }
    return set;
  }, [data.swaps, userId]);

  const days = week.map((date) => {
    const own = member ? workingDaysOn(member.history, date, member.workingDays) : [];
    return { date, hasSchedule: own.length > 0, isWork: own.includes(weekdayOf(date)), swapped: swappedDates.get(date) };
  });
  const noSchedule = !!member && days.some((d) => !d.hasSchedule);
  const offDays = days.filter((d) => d.hasSchedule && !d.isWork && !d.swapped);
  const workDays = days.filter((d) => d.hasSchedule && d.isWork && !d.swapped);
  const reset = () => {
    setWorkDate("");
    setOffDate("");
    setNote("");
  };
  const chip = (active: boolean) =>
    `inline-flex min-h-11 items-center rounded-lg border px-3 text-sm ${
      active ? "border-fuchsia-500 bg-fuchsia-50 font-semibold text-fuchsia-700" : "border-gray-300 text-gray-700"
    }`;

  return (
    <div className="space-y-4">
      <form
        action={(fd) => onSwap(fd, reset)}
        className="space-y-3"
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs font-medium text-gray-600">
            พนักงาน
            <select
              name="userId"
              required
              value={userId}
              onChange={(e) => {
                setUserId(e.target.value);
                reset();
              }}
              className="mt-1 block w-full min-h-11 rounded-lg border border-gray-300 px-3"
              style={{ fontSize: 16 }}
            >
              <option value="">— เลือก —</option>
              {data.members.map((m) => (
                <option key={m.userId} value={m.userId}>{m.name}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-gray-600">
            สัปดาห์ของวันที่
            <input
              type="date"
              value={anchor}
              onChange={(e) => {
                setAnchor(e.target.value);
                reset();
              }}
              className="mt-1 block w-full min-h-11 rounded-lg border border-gray-300 px-3"
              style={{ fontSize: 16 }}
            />
            {week.length > 0 && (
              <span className="mt-1 block text-[11px] font-normal text-gray-400">
                {fmt(week[0])} – {fmt(week[6])}
              </span>
            )}
          </label>
        </div>

        {member && noSchedule && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            พนักงานคนนี้ยังไม่ได้ตั้งวันทำงานประจำ (ใช้วันเปิดทำการร้าน) — ตั้งวันทำงานที่หน้าพนักงานก่อน จึงจะสลับวันหยุดได้
          </p>
        )}

        {member && !noSchedule && (
          <>
            <div>
              <p className="text-xs font-medium text-gray-600">ตารางสัปดาห์นี้</p>
              <div className="mt-1 grid grid-cols-7 gap-1 text-center text-[11px]">
                {days.map((d) => (
                  <div
                    key={d.date}
                    className={`rounded border px-0.5 py-1 ${
                      d.swapped ? "border-fuchsia-300 bg-fuchsia-50 text-fuchsia-700" : d.isWork ? "border-indigo-100 bg-indigo-50" : "border-gray-200 bg-gray-100 text-gray-500"
                    }`}
                  >
                    <div className="font-semibold">{WEEKDAY_LABELS[weekdayOf(d.date)]} {Number(d.date.slice(8))}</div>
                    <div>{d.swapped ? (d.swapped === "work" ? "สลับมาทำ" : "สลับหยุด") : d.isWork ? "ทำงาน" : "หยุด"}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-600">วันหยุดประจำที่จะมาทำงาน</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {offDays.length === 0 && <span className="text-xs text-gray-400">ไม่มีวันหยุดประจำที่สลับได้ในสัปดาห์นี้</span>}
                {offDays.map((d) => (
                  <button key={d.date} type="button" onClick={() => setWorkDate(d.date)} className={chip(workDate === d.date)}>
                    {fmt(d.date)}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-600">ไปหยุดวันไหนแทน</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {workDays.map((d) => (
                  <button key={d.date} type="button" onClick={() => setOffDate(d.date)} className={chip(offDate === d.date)}>
                    {fmt(d.date)}
                  </button>
                ))}
              </div>
            </div>
            <label className="block text-xs font-medium text-gray-600">
              หมายเหตุ (ไม่บังคับ)
              <input
                name="note"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="เช่น ติดธุระวันพุธ"
                className="mt-1 block w-full min-h-11 rounded-lg border border-gray-300 px-3"
                style={{ fontSize: 16 }}
              />
            </label>
            <input type="hidden" name="workDate" value={workDate} />
            <input type="hidden" name="offDate" value={offDate} />
            {workDate && offDate && (
              <p className="rounded-lg bg-fuchsia-50 px-3 py-2 text-xs text-fuchsia-800">
                มาทำงาน {fmt(workDate)} และหยุด {fmt(offDate)} แทน · สัปดาห์อื่นใช้ตารางประจำเหมือนเดิม
              </p>
            )}
            <Button
              type="submit"
              variant="primary"
              loading={busy}
              loadingText="กำลังบันทึก..."
              disabled={!workDate || !offDate}
              className="min-h-11 px-4 text-sm"
            >
              บันทึกการสลับ
            </Button>
          </>
        )}
      </form>

      {data.swaps.length > 0 ? (
        <ul className="divide-y divide-gray-100 border-t border-gray-100">
          {data.swaps.map((s) => (
            <li key={s.swapGroup} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="text-gray-700">
                <span className="font-medium">{s.name}</span> · ทำงาน {fmt(s.workDate)} · หยุด {fmt(s.offDate)}
                {s.note ? <span className="text-gray-500"> · {s.note}</span> : null}
              </span>
              <button
                type="button"
                onClick={() => onCancel(s.swapGroup)}
                disabled={busy}
                className="min-h-11 px-2 text-xs text-red-500 hover:underline disabled:opacity-40"
              >
                ยกเลิก
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500">ยังไม่มีการสลับวันหยุดในช่วงนี้</p>
      )}
    </div>
  );
}
