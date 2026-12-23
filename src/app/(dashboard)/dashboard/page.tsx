import { redirect } from "next/navigation";
import type { CSSProperties } from "react";
import { getResolvedCurrentPermissions, isServerActionRequest, shouldStartAtAttendance } from "@/modules/auth/guards";
import { ATTENDANCE_REQUIRED_HREF } from "@/modules/attendance/clock-in-gate";
import type { PermissionKey } from "@/modules/tenants/types";
import { getDashboardData } from "@/modules/reports/repository";
import type { PaymentMethodSummary } from "@/modules/reports/types";
import { hourlySales, type HourlySales } from "@/modules/reports/hourly-sales";
import { getCurrentCashDrawer, getOpenCashSession } from "@/modules/cashflow/repository";
import { formatDayStartHour, formatStoreTime } from "@/shared/utils/datetime";
import { countPaidOrders, getReadinessSnapshot } from "@/modules/onboarding/repository";
import { getStoreReadiness } from "@/modules/onboarding/readiness";
import { getStepCopy } from "@/modules/onboarding/step-copy";
import { getStore } from "@/modules/stores/repository";
import Link from "next/link";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/dashboard");

export const dynamic = "force-dynamic";

const TRANSFER_PAYMENT_METHODS = new Set(["qr_promptpay", "bank_transfer"]);

function fmt(n: number) {
  return n.toLocaleString("th-TH", { minimumFractionDigits: 2 });
}

function sumPaymentMethods(paymentMethods: PaymentMethodSummary[], methods: Set<string> | string) {
  return paymentMethods.reduce((sum, item) => {
    const matches = typeof methods === "string" ? item.method === methods : methods.has(item.method);
    return matches ? sum + item.totalAmount : sum;
  }, 0);
}

export default async function DashboardPage() {
  const { user, ctx, resolved } = await getResolvedCurrentPermissions();
  if (!(await isServerActionRequest()) && (await shouldStartAtAttendance({ user, ctx, resolved }))) redirect(ATTENDANCE_REQUIRED_HREF);
  if (!resolved.can("dashboard.view")) {
    const fallback = firstAllowedRoute((permission) => resolved.can(permission));
    if (fallback) redirect(fallback);
    return (
      <div className="page-shell">
        <div className="panel max-w-xl p-6">
          <h1 className="page-title">ไม่มีสิทธิ์เข้าถึงภาพรวม</h1>
          <p className="page-kicker">
            บัญชีนี้ยังไม่มีเมนูที่เปิดใช้งานได้ โปรดติดต่อผู้ดูแลระบบร้านค้า
          </p>
        </div>
      </div>
    );
  }

  const [dashData, cashBalance, cashSession] = await Promise.all([
    getDashboardData(ctx.storeId, ctx.storeTimezone, ctx.reportDayStartHour),
    getCurrentCashDrawer(ctx.storeId),
    getOpenCashSession(ctx.storeId),
  ]);

  // การ์ดเตรียมร้าน: ประตูราคาถูกก่อน — ร้านที่ปิดบิลจริงแล้วไม่ต้องโหลด snapshot เต็ม
  // และแสดงเฉพาะคนที่แก้ไขการตั้งค่าร้านได้ เพื่อไม่ให้พนักงานเห็นงานที่ทำไม่ได้
  const setupPrompt = resolved.can("settings.manage_store") ? await loadSetupPrompt(ctx.storeId, ctx.organizationId) : null;

  const { todaySales, pendingOrderCount, paymentMethodsToday, topProductsToday } = dashData;
  const cashSalesToday = sumPaymentMethods(paymentMethodsToday, "cash");
  const salesByHour = hourlySales(dashData.paidOrdersToday, ctx.storeTimezone);
  const transferSalesToday = sumPaymentMethods(paymentMethodsToday, TRANSFER_PAYMENT_METHODS);

  return (
    <div className="page-shell">
      <div className="page-header">
        <div>
          <h1 className="page-title">ภาพรวมวันนี้</h1>
          <p className="page-kicker">ยอดขาย เงินสด และสถานะหน้าร้านแบบ real-time สำหรับทีมปฏิบัติการ{ctx.reportDayStartHour > 0 ? ` · นับวันใหม่ตั้งแต่ ${formatDayStartHour(ctx.reportDayStartHour)} น.` : ""}</p>
        </div>
        {cashSession.error ? null : cashSession.data ? (
          <span className="badge badge-success shrink-0">
            เปิดรอบเงิน {formatStoreTime(cashSession.data.openedAt, ctx.storeTimezone)} น.
          </span>
        ) : (
          <span className="badge shrink-0">ยังไม่เปิดรอบเงิน</span>
        )}
      </div>

      {setupPrompt ? (
        <Link
          href="/onboarding"
          className="flex items-center gap-4 rounded-[var(--radius-lg)] border border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)] p-4 transition-opacity hover:opacity-90"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--tenant-primary)] text-sm font-extrabold text-[var(--tenant-on-primary)] tabular-nums">
            {setupPrompt.completed}/{setupPrompt.total}
          </span>
          <span className="min-w-0">
            <span className="block font-bold text-[var(--ink)]">
              เตรียมร้านให้พร้อมขาย — ขั้นต่อไป: {setupPrompt.title}
            </span>
            <span className="block text-sm text-[var(--ink-2)]">{setupPrompt.desc}</span>
          </span>
          <span className="badge badge-brand ml-auto hidden shrink-0 sm:inline-flex">ทำต่อ</span>
        </Link>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="ยอดขายรวมวันนี้"
          value={`฿${fmt(todaySales.revenue)}`}
          sub={`${todaySales.orderCount} ออร์เดอร์`}
          accent="var(--tenant-primary)"
        />
        <KpiCard
          label="ยอดขายเงินสด"
          value={`฿${fmt(cashSalesToday)}`}
          sub="รับเงินจริงจาก POS"
          accent="var(--cat-tea)"
        />
        <KpiCard
          label="ยอดขายเงินโอน"
          value={`฿${fmt(transferSalesToday)}`}
          sub="QR PromptPay / โอนเงิน"
          accent="var(--cat-cold)"
        />
        <KpiCard
          label="เงินสดในลิ้นชัก"
          value={`฿${fmt(cashBalance)}`}
          accent={cashBalance >= 0 ? "var(--cat-cold)" : "var(--color-danger)"}
        />
        <KpiCard
          label="ออร์เดอร์รอดำเนินการ"
          value={String(pendingOrderCount)}
          sub="รายการ"
          accent="var(--cat-bakery)"
        />
        <KpiCard
          label="ค่าเฉลี่ย/ออร์เดอร์"
          value={`฿${fmt(todaySales.avgOrderValue)}`}
          sub={`QR ${todaySales.qrOrderCount}${todaySales.tableBillCount > 0 ? ` (บิลรวมโต๊ะ ${todaySales.tableBillCount})` : ""} / POS ${todaySales.posOrderCount} / JDC ${todaySales.deliveryOrderCount}`}
          accent="var(--cat-tea)"
        />
      </div>

      <SalesByHour hours={salesByHour} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="panel overflow-hidden">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">สินค้าขายดีวันนี้</h2>
              <p className="label-muted">Top products</p>
            </div>
            <span className="badge badge-brand">วันนี้</span>
          </div>
          {topProductsToday.length === 0 ? (
            <p className="px-4 py-8 text-sm text-[var(--color-text-muted)] text-center">ยังไม่มีออร์เดอร์วันนี้</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-[520px] w-full text-sm">
                <thead className="bg-[var(--surface-muted)] text-xs text-[var(--muted)]">
                  <tr>
                    <th className="px-3 py-2 text-left">#</th>
                    <th className="px-3 py-2 text-left">สินค้า</th>
                    <th className="px-3 py-2 text-right">จำนวนที่ขาย</th>
                    <th className="px-3 py-2 text-right">ยอดขาย</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {topProductsToday.map((p, i) => (
                    <tr key={p.productId} className="hover:bg-[var(--surface-muted)]">
                      <td className="px-3 py-3 text-[var(--muted)]">{i + 1}</td>
                      <td className="px-3 py-3 font-bold text-[var(--ink)]">{p.productName}</td>
                      <td className="px-3 py-3 text-right text-[var(--ink-2)] tabular-nums">{p.quantitySold}</td>
                      <td className="px-3 py-3 text-right font-extrabold tabular-nums text-[var(--tenant-primary-strong)]">
                        ฿{fmt(p.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="panel p-4">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="panel-title">สถานะหน้าร้าน</h2>
              <p className="label-muted">Operational pulse</p>
            </div>
          </div>
          <div className="space-y-3">
            <StatusRow
              label="QR Order"
              value={`${todaySales.qrOrderCount} รายการ${todaySales.tableBillCount > 0 ? ` (บิลรวมโต๊ะ ${todaySales.tableBillCount})` : ""}`}
              color="var(--cat-cold)"
            />
            <StatusRow label="POS" value={`${todaySales.posOrderCount} รายการ`} color="var(--tenant-primary)" />
            <StatusRow label="เดลิเวอรี (JDC)" value={`${todaySales.deliveryOrderCount} รายการ`} color="var(--cat-bakery)" />
            <StatusRow label="ยอดขายเงินสด" value={`฿${fmt(cashSalesToday)}`} color="var(--cat-tea)" />
            <StatusRow label="ยอดขายเงินโอน" value={`฿${fmt(transferSalesToday)}`} color="var(--cat-cold)" />
            <StatusRow label="เงินสดในลิ้นชัก" value={`฿${fmt(cashBalance)}`} color="var(--tenant-primary)" />
          </div>
        </div>
      </div>
    </div>
  );
}

function firstAllowedRoute(can: (permission: PermissionKey) => boolean) {
  const routes: { permission: PermissionKey; href: string }[] = [
    { permission: "pos.use", href: "/pos" },
    { permission: "catalog.manage", href: "/catalog" },
    { permission: "stock.manage", href: "/stock" },
    { permission: "cashflow.view", href: "/accounting" },
    { permission: "reports.view", href: "/reports" },
    { permission: "attendance.clock", href: "/attendance" },
    { permission: "settings.view", href: "/settings" },
  ];
  return routes.find((route) => can(route.permission))?.href ?? null;
}

function KpiCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  accent: string;
}) {
  return (
    <div className="metric-card metric-card-accent p-4" style={{ "--accent": accent } as CSSProperties}>
      <p className="label-muted mb-1">{label}</p>
      <p className="text-xl font-extrabold tabular-nums text-[var(--ink)]">{value}</p>
      {sub && <p className="mt-1 text-xs text-[var(--color-text-muted)]">{sub}</p>}
    </div>
  );
}

/** ยอดขายจริงจากบิลที่จ่ายแล้ววันนี้ — ยังไม่มียอดก็ไม่วาดกราฟ */
function SalesByHour({ hours }: { hours: HourlySales[] }) {
  if (hours.length === 0) return null;
  const max = Math.max(...hours.map((hour) => hour.total));
  const peak = hours.find((hour) => hour.total === max)!;
  return (
    <section className="panel p-4" aria-label="ยอดขายวันนี้รายชั่วโมง">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="panel-title">ยอดขายวันนี้รายชั่วโมง</h2>
        <p className="text-sm text-[var(--ink-2)]">
          สูงสุด {peak.label} น. ฿{fmt(max)}
        </p>
      </div>
      <ol className="flex h-36 items-end gap-1">
        {hours.map((hour, i) => (
          <li
            key={i}
            className="flex h-full min-w-0 max-w-16 flex-1 flex-col justify-end"
            title={`${hour.label} น. ฿${fmt(hour.total)}`}
          >
            <span className="sr-only">
              {hour.label} น. ฿{fmt(hour.total)}
            </span>
            <span
              aria-hidden="true"
              className="rounded-t bg-[var(--tenant-primary)]"
              style={{ height: `${(hour.total / max) * 100}%` }}
            />
            <span aria-hidden="true" className="mt-1 h-4 text-center text-[11px] tabular-nums text-[var(--ink-2)]">
              {hours.length <= 8 || i % Math.ceil(hours.length / 8) === 0 ? hour.label.slice(0, 2) : ""}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * สถานะความพร้อมเปิดขายแบบย่อสำหรับการ์ดบนแดชบอร์ด — คืน null เมื่อไม่ต้องรบกวน
 * (ขายจริงแล้ว, ครบทุกขั้น หรืออ่านสถานะไม่ได้)
 */
async function loadSetupPrompt(storeId: string, organizationId: string) {
  if ((await countPaidOrders(storeId, organizationId)) > 0) return null;

  const [snapshotRes, storeRes] = await Promise.all([
    getReadinessSnapshot(storeId, organizationId),
    getStore(storeId),
  ]);
  if (!snapshotRes.data) return null;

  const profile = storeRes.data?.setupProfile ?? null;
  const readiness = getStoreReadiness(snapshotRes.data, profile ?? { usesTables: true, needsPrinting: true });
  if (!readiness.nextStep) return null;

  const copy = getStepCopy(readiness.nextStep, profile?.businessMode ?? null);
  return { completed: readiness.completed, total: readiness.steps.length, title: copy.title, desc: copy.desc };
}

function StatusRow({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2">
      <span className="flex items-center gap-2 text-sm font-bold text-[var(--ink-2)]">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
        {label}
      </span>
      <span className="text-sm font-extrabold tabular-nums text-[var(--ink)]">{value}</span>
    </div>
  );
}
