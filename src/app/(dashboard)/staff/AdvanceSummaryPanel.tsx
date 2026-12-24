"use client";

import { useEffect, useState } from "react";
import type { EmployeeAdvanceSummary } from "@/modules/hr/advanced/salary-advance-service";
import { getAdvanceSummariesAction } from "./advance-actions";

const baht = (n: number) => `฿${n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dayMonth = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("th-TH", { day: "numeric", month: "short", timeZone: "UTC" });

type Loaded = Awaited<ReturnType<typeof getAdvanceSummariesAction>> & { key: string };

/** สรุปการเบิกรายคนในรอบปัจจุบัน — ตัวเลขชุดเดียวกับที่ระบบใช้ตรวจตอนขอและอนุมัติ */
export function AdvanceSummaryPanel({ version }: { /** เปลี่ยนเมื่อคำขอเปลี่ยน = คำนวณใหม่ */ version: string }) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const key = `${attempt}#${version}`;

  useEffect(() => {
    let alive = true;
    getAdvanceSummariesAction()
      .catch(() => ({ maxPercent: 100, rows: [], error: "โหลดสรุปการเบิกไม่สำเร็จ ลองใหม่อีกครั้ง" }))
      .then((r) => {
        if (alive) setLoaded({ ...r, key });
      });
    return () => {
      alive = false;
    };
  }, [key]);

  // ยอดเก่าหลังอนุมัติ/ปฏิเสธ = ห้ามโชว์เป็นยอดปัจจุบัน
  const data = loaded?.key === key ? loaded : null;

  return (
    <section aria-labelledby="advance-summary-title" className="rounded-lg border border-gray-200 bg-white p-4">
      <h2 id="advance-summary-title" className="text-sm font-bold text-gray-900">สรุปการเบิกรายคน (รอบปัจจุบัน)</h2>
      {!data ? (
        <p role="status" className="mt-3 text-sm text-gray-500">กำลังคำนวณ…</p>
      ) : data.error ? (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-red-600">{data.error}</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="min-h-11 text-sm text-orange-700 underline">ลองใหม่</button>
        </div>
      ) : data.rows.length === 0 ? (
        <p className="mt-3 text-sm text-gray-500">ยังไม่มีพนักงานที่ตั้งค่าจ้างแล้ว</p>
      ) : (
        <>
          <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="ตารางสรุปการเบิกรายคน">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="text-xs text-gray-500">
                <tr className="border-b border-gray-100">
                  <th className="px-3 py-2 text-left">พนักงาน</th>
                  <th className="px-3 py-2 text-right">ค่าแรงที่ทำได้แล้ว</th>
                  <th className="px-3 py-2 text-right">เบิกไปแล้ว</th>
                  <th className="px-3 py-2 text-right">รออนุมัติ</th>
                  <th className="px-3 py-2 text-right">เบิกได้อีก</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50 tabular-nums">
                {data.rows.map((r: EmployeeAdvanceSummary) => (
                  <tr key={r.userId}>
                    <td className="px-3 py-2 text-gray-800">
                      {r.name}
                      <span className="block text-xs text-gray-500">รอบ {dayMonth(r.cycleStart)} – {dayMonth(r.cycleEnd)}</span>
                    </td>
                    <td className="px-3 py-2 text-right text-gray-700">
                      {baht(r.earned)}
                      {r.weeklyPaidInCycle > 0 && <span className="block text-xs text-gray-500">จ่ายรายสัปดาห์แล้ว {baht(r.weeklyPaidInCycle)}</span>}
                    </td>
                    <td className="px-3 py-2 text-right text-gray-700">
                      {baht(r.paidInCycle)}
                      {r.carriedOver > 0 && <span className="block text-xs text-gray-500">ค้างหักจากรอบก่อน {baht(r.carriedOver)}</span>}
                    </td>
                    <td className="px-3 py-2 text-right text-amber-800">{baht(r.pending)}</td>
                    <td className="px-3 py-2 text-right font-bold text-gray-900">
                      {baht(r.available)}
                      {r.blockedReason && <span className="block text-xs font-normal text-gray-500">{r.blockedReason}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-gray-500">
            “เบิกได้อีก” หักยอดที่เบิกไปแล้ว รออนุมัติ ค้างจากรอบก่อน และที่จ่ายรายสัปดาห์แล้ว{data.maxPercent < 100 ? ` · ร้านให้เบิกได้ ${data.maxPercent}% ของค่าแรงที่ทำได้` : ""} · ถ้ารับเป็นเงินสด ต้องไม่เกินเงินในลิ้นชักด้วย
          </p>
        </>
      )}
    </section>
  );
}
