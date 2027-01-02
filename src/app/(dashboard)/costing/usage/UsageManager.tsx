"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  formatUsageQty,
  isStockSide,
  purchaseEquivalent,
  STOCK_SIDE_LABELS,
  STOCK_SIDES,
  USAGE_TARGET_DAYS,
  type OwnUseReport,
  type ReadinessItem,
  type StockSide,
  type UsageIngredientRow,
  type UsageMode,
  type UsageRange,
  type UsageReport,
  type UsageStation,
  type WasteReport,
} from "@/modules/costing/usage";
import { useConfirm } from "@/shared/components/ui/useConfirm";
import { setStationSideAction, setUsageModeAction } from "../usage-actions";
import { OwnUseSection, WasteSection } from "./WasteSection";

const RANGES: ReadonlyArray<{ value: UsageRange; label: string }> = [
  { value: "today", label: "วันนี้" },
  { value: "7d", label: "7 วันล่าสุด" },
  { value: "month", label: "เดือนนี้" },
  { value: "all", label: "ตั้งแต่เริ่มจด" },
];

const card = "rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4";
const PREVIEW_NAMES = 8;

function NameList({ names }: { names: string[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? names : names.slice(0, PREVIEW_NAMES);
  return (
    <p className="mt-1 text-sm text-[var(--ink)]">
      {shown.join(" · ")}
      {names.length > PREVIEW_NAMES && (
        <button type="button" className="ml-2 min-h-8 font-semibold underline" onClick={() => setOpen(!open)}>
          {open ? "ย่อ" : `ดูอีก ${names.length - PREVIEW_NAMES}`}
        </button>
      )}
    </p>
  );
}

function Qty({ value, row }: { value: number; row: UsageIngredientRow }) {
  if (value === 0) return <span className="text-[var(--muted)]">–</span>;
  const equivalent = purchaseEquivalent(value, row);
  return (
    <>
      {formatUsageQty(value)} {row.usageUnit}
      {equivalent && <span className="block text-xs text-[var(--muted)]">{equivalent}</span>}
    </>
  );
}

export function UsageManager({
  mode,
  inventoryEnabled,
  startedAt,
  deductStartedAt,
  daysDone,
  canToggle,
  stations,
  readiness,
  range,
  customDates,
  today,
  report,
  reportError,
  waste,
  wasteError,
  ownUse,
  ownUseError,
  timeZone,
}: {
  mode: UsageMode;
  inventoryEnabled: boolean;
  startedAt: string | null;
  deductStartedAt: string | null;
  daysDone: number;
  canToggle: boolean;
  stations: UsageStation[];
  readiness: ReadinessItem[];
  range: UsageRange;
  report: UsageReport | null;
  reportError: string | null;
  customDates: { from: string; to: string } | null;
  today: string;
  waste: WasteReport | null;
  wasteError: string | null;
  ownUse: OwnUseReport | null;
  ownUseError: string | null;
  timeZone: string;
}) {
  const enabled = mode !== "off";
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const { confirm, confirmDialog } = useConfirm();
  const dateTime = (iso: string) =>
    new Intl.DateTimeFormat("th-TH", { timeZone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

  function run(action: () => Promise<{ error: string | null }>, okText: string) {
    startTransition(async () => {
      const result = await action();
      setMessage(result.error ? { tone: "error", text: result.error } : { tone: "ok", text: okText });
    });
  }

  async function changeMode(next: UsageMode) {
    const ask = {
      off: {
        title: "หยุดจดการใช้วัตถุดิบ?",
        message: "ข้อมูลที่จดไว้ยังอยู่ แต่ถ้าเริ่มใหม่จะนับวันที่ 1 ใหม่ และปุ่มใช้เองในแอปจะหายไป",
        confirmLabel: "หยุดจด",
        danger: true,
      },
      record: mode === "deduct" ? { title: "หยุดตัดยอดจากการขาย?", message: "ยอดคลังจะไม่ลดตามการขายอีก ต้องนับเองเหมือนเดิม การจดยังทำต่อ", confirmLabel: "หยุดตัดยอด", danger: true } : null,
      deduct: {
        title: "เริ่มตัดยอดคลังจากการขาย?",
        message: `ทุกบิลจะลดยอดตามสูตรภายในราว 1 นาที ควรนับของให้ครบก่อนเริ่ม${daysDone < USAGE_TARGET_DAYS ? ` และตอนนี้จดเทียบได้ ${daysDone} วัน จากที่แนะนำ ${USAGE_TARGET_DAYS} วัน` : ""}`,
        confirmLabel: "เริ่มตัดยอด",
      },
    }[next];
    if (ask && !(await confirm(ask))) return;
    run(
      () => setUsageModeAction(next),
      next === "off" ? "หยุดจดแล้ว" : next === "deduct" ? "เริ่มตัดยอดแล้ว บิลใหม่ทุกช่องทางจะลดยอดตามสูตร" : mode === "deduct" ? "หยุดตัดยอดแล้ว ยังจดต่อ" : "เริ่มจดแล้ว บิลใหม่ทุกช่องทางจะถูกจดตามสูตร",
    );
  }

  const hasUnknown = report?.ingredients.some((row) => row.unknown !== 0) ?? false;
  const hasWaste = report?.ingredients.some((row) => row.wasteKitchen !== 0 || row.wastePaid !== 0) ?? false;
  const ownQty = waste?.ownQty ?? {};
  const hasOwnUse = Object.keys(ownQty).length > 0;
  const hasPaidWaste = report?.ingredients.some((row) => row.wastePaid !== 0) ?? false;

  return (
    <div className="space-y-5">
      {confirmDialog}

      <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-[var(--ink)]">
            {mode === "deduct"
              ? "ขายแล้วตัดยอดคลังอยู่"
              : enabled
              ? daysDone >= USAGE_TARGET_DAYS
                ? `จดครบ ${USAGE_TARGET_DAYS} วันแล้ว (กำลังจดต่อ)`
                : `กำลังจด วันที่ ${daysDone + 1} จาก ${USAGE_TARGET_DAYS}`
              : startedAt
                ? "หยุดจดอยู่"
                : "ยังไม่เริ่มจด"}
          </h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {mode === "deduct"
              ? `${deductStartedAt ? `เริ่ม ${dateTime(deductStartedAt)} · ` : ""}ยอดลดตามสูตรภายในราว 1 นาทีหลังขาย ยกเลิกก่อนทำแล้วคืนยอด${inventoryEnabled ? "" : " · ตอนนี้คลังปิดอยู่ ยอดจึงหยุดลด"}`
              : `${enabled && startedAt ? `เริ่ม ${dateTime(startedAt)} · ` : ""}ยอดในคลังวัตถุดิบไม่เปลี่ยน และการขายทำงานเหมือนเดิม`}
          </p>
        </div>
        {canToggle ? (
          <div className="flex flex-wrap gap-2">
            {mode === "off" ? (
              <button type="button" disabled={isPending} className="btn-primary min-h-11" onClick={() => void changeMode("record")}>เริ่มจด</button>
            ) : mode === "record" ? (
              <>
                <button type="button" disabled={isPending} className="btn-secondary min-h-11" onClick={() => void changeMode("off")}>หยุดจด</button>
                {inventoryEnabled ? (
                  <button type="button" disabled={isPending} className={daysDone >= USAGE_TARGET_DAYS ? "btn-primary min-h-11" : "btn-secondary min-h-11"} onClick={() => void changeMode("deduct")}>
                    เริ่มตัดยอดจากการขาย
                  </button>
                ) : (
                  <Link href="/costing/inventory" className="inline-flex min-h-11 items-center text-sm font-semibold underline">เปิดคลังก่อน จึงตัดยอดได้</Link>
                )}
              </>
            ) : (
              <button type="button" disabled={isPending} className="btn-secondary min-h-11" onClick={() => void changeMode("record")}>หยุดตัดยอด</button>
            )}
          </div>
        ) : (
          <p className="text-sm text-[var(--muted)]">เปิด/ปิดได้เฉพาะเจ้าของหรือแอดมิน</p>
        )}
      </div>

      {message && (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.tone === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {message.text}
        </p>
      )}

      <section className={card} aria-labelledby="usage-ready">
        <h2 id="usage-ready" className="text-base font-semibold text-[var(--ink)]">
          {readiness.length === 0 ? "สูตรและหน่วยพร้อมแล้ว" : `${enabled ? "ควรแก้" : "ควรแก้ก่อนเริ่มจด"} ${readiness.length} เรื่อง`}
        </h2>
        {readiness.length > 0 && (
          <ul className="mt-3 divide-y divide-[var(--border)]">
            {readiness.map((item) => (
              <li key={item.key} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-[var(--ink)]">
                    {item.title} ({item.names.length})
                  </p>
                  <Link href={item.href} className="inline-flex min-h-8 items-center text-sm font-semibold underline">
                    ไปแก้
                  </Link>
                </div>
                <p className="text-sm text-[var(--muted)]">{item.hint}</p>
                <NameList names={item.names} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card} aria-labelledby="usage-side">
        <h2 id="usage-side" className="text-base font-semibold text-[var(--ink)]">สถานีครัวใช้ของฝั่งไหน</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">มีผลกับบิลใหม่เท่านั้น บิลที่จดไปแล้วอยู่ฝั่งเดิม</p>
        {stations.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--ink)]">
            ยังไม่มีสถานีครัว —{" "}
            <Link href="/settings/kitchen" className="font-semibold underline">
              สร้างสถานี
            </Link>
          </p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {stations.map((station) => (
              <label key={station.id} className="flex items-center justify-between gap-3 text-sm text-[var(--ink)]">
                <span className="min-w-0 break-words">{station.name}</span>
                <select
                  className="min-h-11 shrink-0 rounded-lg border border-[var(--border)] bg-white px-3 text-[16px]"
                  value={station.side ?? ""}
                  disabled={isPending}
                  onChange={(e) => {
                    const side: StockSide | null = isStockSide(e.target.value) ? e.target.value : null;
                    run(() => setStationSideAction(station.id, side), `ตั้งฝั่งของ ${station.name} แล้ว`);
                  }}
                >
                  <option value="">ยังไม่ตั้ง</option>
                  {STOCK_SIDES.map((side) => (
                    <option key={side} value={side}>
                      {STOCK_SIDE_LABELS[side]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
      </section>

      {startedAt && (
        <section className="space-y-3" aria-labelledby="usage-report">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="usage-report" className="text-base font-semibold text-[var(--ink)]">ใช้ไปเท่าไร</h2>
            <nav aria-label="ช่วงเวลา" className="flex flex-wrap gap-2">
              {RANGES.map((r) => (
                <Link
                  key={r.value}
                  href={`/costing/usage?range=${r.value}`}
                  aria-current={r.value === range ? "true" : undefined}
                  className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold ${
                    r.value === range ? "border-[var(--ink)] bg-[var(--ink)] text-white" : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                  }`}
                >
                  {r.label}
                </Link>
              ))}
              <form action="/costing/usage" className="flex flex-wrap items-center gap-2 text-sm">
                <input type="hidden" name="range" value="custom" />
                <input aria-label="ตั้งแต่วันที่" type="date" name="from" required max={today} defaultValue={customDates?.from} className="min-h-10 rounded-lg border border-[var(--border)] bg-white px-2 text-[16px]" />
                <span>ถึง</span>
                <input aria-label="ถึงวันที่" type="date" name="to" required max={today} defaultValue={customDates?.to ?? today} className="min-h-10 rounded-lg border border-[var(--border)] bg-white px-2 text-[16px]" />
                <button type="submit" className="btn-secondary min-h-10 text-sm">ดู</button>
              </form>
            </nav>
          </div>

          <WasteSection waste={waste} error={wasteError} />
          <OwnUseSection report={ownUse} error={ownUseError} timeZone={timeZone} />

          {reportError ? (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{reportError}</p>
          ) : !report || (report.ingredients.length === 0 && report.soldItems === 0) ? (
            <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--muted)]">ยังไม่มีบิลในช่วงนี้</p>
          ) : (
            <>
              <p className="text-sm text-[var(--ink)]">
                จดได้ {formatUsageQty(report.recordedItems)} จาก {formatUsageQty(report.soldItems)} รายการที่ขาย
                {report.estimatedItems > 0 &&
                  ` · ${formatUsageQty(report.estimatedItems)} รายการจากแอปเดลิเวอรีไม่บอกตัวเลือก ใช้ตัวเลือกเริ่มต้นของเมนูแทน`}
              </p>
              {report.missing.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <p className="text-sm font-semibold text-amber-900">ขายแล้วแต่ไม่ได้จด</p>
                  <NameList names={report.missing.map((m) => `${m.name} ×${formatUsageQty(m.qty)}${m.hasRecipe ? "" : " (ไม่มีสูตร)"}`)} />
                </div>
              )}

              {report.ingredients.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                  <table className="w-full min-w-[34rem] text-sm">
                    <thead className="text-left text-[var(--muted)]">
                      <tr className="border-b border-[var(--border)]">
                        <th scope="col" className="px-3 py-2 font-semibold">วัตถุดิบ</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">บาร์</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">ครัว</th>
                        {hasUnknown && <th scope="col" className="px-3 py-2 text-right font-semibold">ไม่รู้ฝั่ง</th>}
                        <th scope="col" className="px-3 py-2 text-right font-semibold">เสีย (ทำแล้วยกเลิก)</th>
                        {hasOwnUse && <th scope="col" className="px-3 py-2 text-right font-semibold">ใช้เอง</th>}
                        {hasPaidWaste && <th scope="col" className="px-3 py-2 text-right font-semibold">จ่ายแล้วยกเลิก</th>}
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      {report.ingredients.map((row) => (
                        <tr key={row.ingredientId} className="border-b border-[var(--border)] align-top last:border-0">
                          <th scope="row" className="px-3 py-2 text-left font-medium text-[var(--ink)]">{row.name}</th>
                          <td className="px-3 py-2 text-right"><Qty value={row.bar} row={row} /></td>
                          <td className="px-3 py-2 text-right"><Qty value={row.kitchen} row={row} /></td>
                          {hasUnknown && <td className="px-3 py-2 text-right"><Qty value={row.unknown} row={row} /></td>}
                          <td className="px-3 py-2 text-right"><Qty value={row.wasteKitchen} row={row} /></td>
                          {hasOwnUse && <td className="px-3 py-2 text-right"><Qty value={ownQty[row.ingredientId] ?? 0} row={row} /></td>}
                          {hasPaidWaste && <td className="px-3 py-2 text-right"><Qty value={row.wastePaid} row={row} /></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {(hasWaste || hasOwnUse) && (
                <p className="text-sm text-[var(--muted)]">
                  ช่องบาร์และครัวคือของที่ใช้กับบิลที่ขายได้ ถ้าจะเทียบกับของที่หายไปจริง ให้บวกช่องเสียและช่องใช้เองเข้าไปด้วย
                </p>
              )}
              {hasPaidWaste && (
                <p className="text-sm text-[var(--muted)]">
                  จ่ายแล้วยกเลิก = ครัวไม่ได้กดสถานะ ระบบจึงไม่รู้ว่าทำไปแล้วหรือยัง ตอนนี้นับเป็นของเสียไว้ก่อน
                </p>
              )}

              {report.samples.length > 0 && (
                <details className={card}>
                  <summary className="min-h-8 cursor-pointer text-sm font-semibold text-[var(--ink)]">เช็คทีละบิล ({report.samples.length} รายการล่าสุด)</summary>
                  <ul className="mt-3 divide-y divide-[var(--border)] text-sm">
                    {report.samples.map((sample) => (
                      <li key={sample.orderItemId} className="py-3 first:pt-0 last:pb-0">
                        <p className="font-medium text-[var(--ink)]">
                          {[sample.productName, sample.variantName, ...sample.options].filter(Boolean).join(" · ")} ×{sample.quantity}
                        </p>
                        <p className="text-xs text-[var(--muted)]">
                          บิล {sample.orderNumber} · {dateTime(sample.createdAt)}
                        </p>
                        <p className="mt-1 text-[var(--ink)]">
                          {sample.lines.length === 0
                            ? "คืนครบแล้ว (ยกเลิก)"
                            : sample.lines
                                .map((l) => `${l.name} ${formatUsageQty(l.qty)} ${l.unit}${l.side ? ` (${STOCK_SIDE_LABELS[l.side]})` : ""}`)
                                .join(" · ")}
                        </p>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
