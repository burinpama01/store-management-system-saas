"use client";

import Link from "next/link";
import { hasSideData, SALES_SIDE_LABEL, type SideSales, type SideSummary } from "@/modules/reports/side-sales";
import { HorizontalBars, baht } from "./charts";

const SIDE_COLOR = { bar: "#2a78d6", kitchen: "#1baf7a" } as const;
const pieces = (n: number) => `${n.toLocaleString("th-TH")} ชิ้น`;

function Change({ value, previous }: { value: number | null; previous: number }) {
  if (value === null) return <span className="text-xs text-[var(--color-text-muted)]">{previous > 0 ? "—" : "ไม่มีข้อมูลช่วงก่อน"}</span>;
  return (
    <span className="text-xs font-bold" style={{ color: value > 0 ? "#006300" : value < 0 ? "#d03b3b" : undefined }}>
      {value > 0 ? "▲" : value < 0 ? "▼" : "•"} {Math.abs(value)}%
    </span>
  );
}

function Line({ label, value, change, previous }: { label: string; value: string; change?: number | null; previous?: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="text-sm text-[var(--color-text-secondary)]">{label}</dt>
      <dd className="flex items-baseline gap-2 text-right">
        <span className="text-sm font-bold tabular-nums text-[var(--color-text-primary)]">{value}</span>
        {change !== undefined && <Change value={change} previous={previous ?? 0} />}
      </dd>
    </div>
  );
}

const emptySide = (side: "bar" | "kitchen"): SideSummary => ({
  side, revenue: 0, qty: 0, orders: 0, share: 0, prevRevenue: 0, prevQty: 0, revenueChange: null, qtyChange: null,
  estimatedRevenue: 0, gross: null, prevGross: null, profitChange: null, uncostedRevenue: null,
});

function SideCard({ data, side }: { data: SideSales; side: "bar" | "kitchen" }) {
  const s = data.sides.find((row) => row.side === side) ?? emptySide(side);
  const menus = data.menus.filter((menu) => menu.side === side).slice(0, 5);
  return (
    <div className="min-w-0 rounded-xl border border-[var(--color-border)] p-4" data-side={side}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-[var(--color-text-primary)]">
          <span aria-hidden="true" className="h-3 w-3 rounded-sm" style={{ background: SIDE_COLOR[side] }} />
          {SALES_SIDE_LABEL[side]}
        </h3>
        <span className="text-sm text-[var(--color-text-muted)]">{s.share}% ของร้าน</span>
      </div>
      <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--color-text-primary)]">{baht(s.revenue)}</p>
      <p className="text-xs text-[var(--color-text-muted)]">
        ยอดขายหลังส่วนลด <Change value={s.revenueChange} previous={s.prevRevenue} />
      </p>
      <dl className="mt-2 divide-y divide-[var(--color-border)]">
        <Line label="จำนวน" value={pieces(s.qty)} change={s.qtyChange} previous={s.prevQty} />
        {data.canSeeCost && (
          <>
            <Line label="ต้นทุนตามสูตร" value={s.gross ? baht(s.gross.cost) : "—"} />
            <Line
              label={s.gross?.marginPct != null ? `กำไรขั้นต้น (${s.gross.marginPct}%)` : "กำไรขั้นต้น"}
              value={s.gross ? baht(s.gross.profit) : "—"}
              change={s.profitChange}
              previous={s.prevGross?.profit ?? 0}
            />
          </>
        )}
      </dl>
      {data.canSeeCost && (s.uncostedRevenue ?? 0) > 0 && (
        <p className="mt-2 text-xs text-[var(--color-text-muted)]">ไม่รวมในกำไร: เมนูที่ยังไม่มีสูตร ขายได้ {baht(s.uncostedRevenue ?? 0)}</p>
      )}
      {s.estimatedRevenue > 0 && (
        <p className="mt-2 text-xs text-[var(--color-text-muted)]">
          <span className="mr-1 rounded bg-[var(--color-surface-muted)] px-1.5 py-0.5 font-bold">ประมาณ</span>
          {baht(s.estimatedRevenue)} มาจากบิลที่ไม่ได้จดสถานีไว้ จึงใช้สถานีปัจจุบันของเมนู
        </p>
      )}
      {menus.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-bold text-[var(--color-text-secondary)]">เมนูขายดี</p>
          <HorizontalBars
            rows={menus.map((menu) => ({ key: menu.productId, label: menu.name, value: menu.revenue, color: SIDE_COLOR[side], sub: pieces(menu.qty) }))}
            format={baht}
          />
        </div>
      )}
    </div>
  );
}

/** ยอดขายและกำไรขั้นต้นแยกบาร์กับครัว — ทุกบรรทัดรวมกันเท่ายอดขายทั้งร้าน */
export function SideSalesSection({ data, error, locked = false }: { data: SideSales | null; error: string | null; locked?: boolean }) {
  const other = data?.sides.filter((side) => (side.side === "none" || side.side === "extra") && side.revenue > 0) ?? [];
  return (
    <section className="panel overflow-hidden" aria-labelledby="side-sales-title">
      <div className="panel-header">
        <h2 id="side-sales-title" className="panel-title">แยกบาร์กับครัว</h2>
        <p className="text-xs text-[var(--color-text-muted)]">
          {locked ? "ยอดขาย ต้นทุน และกำไรของแต่ละฝั่ง" : "หลังหักส่วนลดท้ายบิลแล้ว"}{data ? ` · เทียบ ${data.range.prevFrom} – ${data.range.prevTo}` : ""}
        </p>
      </div>
      {locked ? (
        <p className="p-4 text-sm text-[var(--color-text-secondary)]">
          รายงานแยกบาร์กับครัวใช้ได้ตั้งแต่แพ็กเกจ Premium ขึ้นไป{" "}
          <Link href="/pricing" className="font-bold text-[var(--color-brand)]">ดูแพ็กเกจ →</Link>
        </p>
      ) : !data ? (
        <p className="p-6 text-center text-sm text-[var(--color-danger)]">{error ?? "โหลดไม่สำเร็จ"}</p>
      ) : !hasSideData(data) ? (
        <p className="p-4 text-sm text-[var(--color-text-secondary)]">
          ยังไม่ได้ตั้งว่าสถานีไหนเป็นบาร์หรือครัว ยอดจึงยังแยกไม่ได้{" "}
          <Link href="/costing/usage" className="font-bold text-[var(--color-brand)]">ตั้งฝั่งของสถานี →</Link>
        </p>
      ) : (
        <div className="space-y-4 p-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SideCard data={data} side="bar" />
            <SideCard data={data} side="kitchen" />
          </div>
          <dl className="divide-y divide-[var(--color-border)] rounded-xl bg-[var(--color-surface-muted)] px-4 py-1">
            {other.map((side) => (
              <Line key={side.side} label={side.side === "none" ? "ไม่ระบุ (เมนูไม่มีสถานี หรือสถานียังไม่ตั้งฝั่ง)" : SALES_SIDE_LABEL.extra} value={baht(side.revenue)} />
            ))}
            <Line label="รวมเท่ายอดขายทั้งร้าน" value={baht(data.total)} />
          </dl>
        </div>
      )}
    </section>
  );
}
