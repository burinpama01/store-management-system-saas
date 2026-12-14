"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { UserPeriod } from "@/modules/hr/advanced/employee-pay-cycle";
import type { PayrollPeriodRow } from "@/modules/hr/advanced/repository";

/** งวดในรายการ — จากทุกรอบที่พนักงานใช้ (รอบของร้าน + รอบรายคน + งวดเชื่อม) */
export type PayrollPeriodOption = UserPeriod & { memberCount: number; label: string };
import { useConfirm } from "@/shared/components/ui";
import { closePayrollPeriodAction, reopenPayrollPeriodAction } from "./advanced-actions";

function fmt(n: number, currency: string) {
  return new Intl.NumberFormat("th-TH", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
}

/** รอบเงินเดือน (R14–R16, R22–R24): เลือกงวด + สถานะงวด + ปิดเอง/เปิดงวดแก้ */
export function PayrollPeriodsPanel({
  periods,
  closedRows,
  businessToday,
  dateFrom,
  dateTo,
  currency,
}: {
  periods: PayrollPeriodOption[];
  closedRows: PayrollPeriodRow[];
  businessToday: string;
  dateFrom: string;
  dateTo: string;
  currency: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const rowByKey = new Map(closedRows.map((r) => [`${r.periodStart}|${r.periodEnd}`, r]));
  const { confirm, confirmDialog } = useConfirm();
  // หลายรอบในร้าน → แถบเลือกรอบ (งวดเชื่อมอยู่กับรอบใหม่ของมัน) · รอบเดียว = หน้าตาเดิม
  const cycleDays = [...new Set(periods.map((p) => p.startDay))];
  const selectedPeriod = periods.find((p) => p.start === dateFrom && p.end === dateTo);
  // "all" = แท็บรวม: ทุกงวดของทุกรอบ เรียงงวดล่าสุดก่อน
  const [cycleDay, setCycleDay] = useState<number | "all">(selectedPeriod?.startDay ?? periods[0]?.startDay ?? 0);
  const shown =
    cycleDays.length <= 1
      ? periods
      : cycleDay === "all"
        ? [...periods].sort((a, b) => (a.end === b.end ? b.start.localeCompare(a.start) : b.end.localeCompare(a.end)))
        : periods.filter((p) => p.startDay === cycleDay);
  const peopleRunningNow = periods
    .filter((p) => p.start <= businessToday && p.end >= businessToday)
    .reduce((sum, p) => sum + p.memberCount, 0);
  const peopleInCycle = (day: number) => {
    const running = periods.find((p) => p.startDay === day && p.start <= businessToday && p.end >= businessToday);
    return running?.memberCount ?? 0;
  };

  function run(action: () => Promise<{ error: string | null }>) {
    setError(null);
    startTransition(async () => {
      const r = await action();
      if (r.error) setError(r.error);
      else router.refresh();
    });
  }

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      {confirmDialog}
      <h2 className="text-sm font-bold text-gray-900">งวดเงินเดือน</h2>
      <p className="text-xs text-gray-500">ระบบปิดงวดเองหลังเวลาปิดร้านของวันสุดท้าย · พนักงานเห็นสลิปตั้งแต่วันจ่าย</p>
      {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
      {cycleDays.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="รอบเงินเดือน">
          <button
            type="button"
            role="tab"
            aria-selected={cycleDay === "all"}
            onClick={() => setCycleDay("all")}
            className={`min-h-11 rounded-full border px-4 text-sm ${
              cycleDay === "all" ? "border-orange-500 bg-orange-500 font-semibold text-white" : "border-gray-300 text-gray-700"
            }`}
          >
            รวม · {peopleRunningNow} คน
          </button>
          {cycleDays.map((day) => {
            const label = periods.find((p) => p.startDay === day)?.label ?? String(day);
            const active = day === cycleDay;
            return (
              <button
                key={day}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCycleDay(day)}
                className={`min-h-11 rounded-full border px-4 text-sm ${
                  active ? "border-orange-500 bg-orange-500 font-semibold text-white" : "border-gray-300 text-gray-700"
                }`}
              >
                รอบ {label} · {peopleInCycle(day)} คน
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
              <th className="px-2 py-2 font-medium">งวด</th>
              <th className="px-2 py-2 font-medium">วันจ่าย</th>
              <th className="px-2 py-2 font-medium">สถานะ</th>
              <th className="px-2 py-2 font-medium text-right">ยอดรวม</th>
              <th className="px-2 py-2 font-medium text-right"></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const row = rowByKey.get(`${p.start}|${p.end}`);
              const selected = p.start === dateFrom && p.end === dateTo;
              const ended = businessToday > p.end;
              return (
                <tr key={`${p.start}|${p.end}`} className={`border-b border-gray-50 last:border-0 ${selected ? "bg-orange-50" : ""}`}>
                  <td className="px-2 py-2">
                    <a href={`/staff?dateFrom=${p.start}&dateTo=${p.end}`} className="text-orange-700 hover:underline">
                      {p.start} – {p.end}
                    </a>
                    {p.bridge && (
                      <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700" title="งวดสั้นช่วงเปลี่ยนรอบเงินเดือน คิดเงินตามจำนวนวันจริง">
                        งวดเชื่อม
                      </span>
                    )}
                    {cycleDays.length > 1 && (
                      <span className="ml-2 text-[11px] text-gray-400">
                        {cycleDay === "all" ? `รอบ ${p.label} · ` : ""}
                        {p.memberCount} คน
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-gray-600">{p.payDate}</td>
                  <td className="px-2 py-2">
                    {row?.status === "closed" ? (
                      <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-700">
                        ปิดแล้ว{row.revision > 1 ? ` (แก้ไขครั้งที่ ${row.revision})` : ""}{row.closedBy ? "" : " · อัตโนมัติ"}
                      </span>
                    ) : row?.status === "reopened" ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700">เปิดแก้ไขอยู่</span>
                    ) : ended ? (
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">จบแล้ว รอปิด</span>
                    ) : (
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">กำลังเดิน (ประมาณการ)</span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right text-gray-700">{row ? fmt(row.totalNetPay, currency) : "—"}</td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">
                    {row?.status === "closed" ? (
                      <>
                        <a href={`/payslip?periodId=${row.id}&mode=summary`} target="_blank" rel="noopener noreferrer" className="mr-3 text-xs text-orange-600 hover:underline">
                          สลิปที่ปิดแล้ว
                        </a>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={async () => {
                            const ok = await confirm({
                              title: "เปิดงวดนี้เพื่อแก้ไข?",
                              message: "เมื่อปิดใหม่ สลิปเดิมจะถูกแทน (เก็บประวัติไว้) และระบบแจ้งเจ้าของ",
                              confirmLabel: "เปิดงวดแก้ไข",
                            });
                            if (ok) run(() => reopenPayrollPeriodAction(row.id));
                          }}
                          className="text-xs text-amber-700 hover:underline"
                        >
                          เปิดงวดแก้ไข
                        </button>
                      </>
                    ) : ended ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => run(() => closePayrollPeriodAction(p.start, p.end))}
                        className="text-xs font-semibold text-orange-700 hover:underline"
                      >
                        {row?.status === "reopened" ? "ปิดงวดใหม่" : "ปิดงวดเลย"}
                      </button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
