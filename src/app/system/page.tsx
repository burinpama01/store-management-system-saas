import Link from "next/link";
import { requireSystemAccess } from "@/modules/auth/guards";
import { getPlatformDashboard } from "@/modules/system/repository";
import { loadPlatformDailyReport } from "@/modules/system/platform-daily-report-runner";
import { daysSince } from "@/modules/system/platform-daily-report";
import { PLAN_LABELS } from "@/modules/billing/types";
import type { BillingPlan } from "@/modules/billing/types";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/system");

export const dynamic = "force-dynamic";

const PLAN_ORDER: BillingPlan[] = ["free", "starter", "standard", "premium", "business", "enterprise"];

function baht(n: number) {
  return `฿${n.toLocaleString("th-TH")}`;
}
function fmtDate(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("th-TH", { day: "numeric", month: "short" });
}

export default async function SystemOverviewPage() {
  await requireSystemAccess();
  const { summary, totals, recentPayments } = await getPlatformDashboard();
  // ตัวเลขชุดเดียวกับที่ส่งเข้าอีเมลสรุปรายวันของผู้ดูแล — จอกับอีเมลต้องไม่เล่าคนละเรื่อง
  const daily = await loadPlatformDailyReport();
  const now = new Date();

  return (
    <div className="space-y-5">
      <div className="page-header">
        <div>
          <h1 className="page-title">ภาพรวมแพลตฟอร์ม</h1>
          <p className="page-kicker">รายได้ การสมัคร และสถานะ tenant ทั้งระบบ</p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="รายได้รวม (ยืนยันแล้ว)" value={baht(totals.total)} accent />
        <StatCard label="รายได้เดือนนี้" value={baht(totals.thisMonth)} />
        <StatCard label="จำนวน Tenant" value={String(summary.totalTenants)} />
      </div>

      {/* สถานะที่ต้องตามต่อ — แยกออกมาให้เห็นชัดกว่าปนไปกับตัวเลขรายได้ */}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="หมดอายุแล้ว (ต้องตาม)" value={String(summary.expiredCount)} danger={summary.expiredCount > 0} />
        <StatCard label="ใกล้หมดใน 7 วัน" value={String(summary.expiringSoonCount)} />
        <StatCard label="กำลังทดลองใช้" value={String(summary.trialingCount)} />
      </div>

      {/* สรุปรายวัน — ตัวเลขที่ผู้ดูแลต้องเห็นทุกเช้า (ชุดเดียวกับอีเมลสรุปรายวัน) */}
      <section className="panel p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="panel-title">สรุปรายวัน · เมื่อวาน ({daily.yesterday})</h2>
          <span className="badge">อัปเดตทุกเช้า</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MiniStat
            label="ยอดขายทั้งแพลตฟอร์ม"
            value={baht(daily.yesterdayRevenue)}
            hint={`${daily.yesterdayOrderCount} บิล · ขายได้ ${daily.yesterdaySellingTenants} องค์กร`}
          />
          <MiniStat
            label="ผู้ใช้ใหม่เมื่อวาน"
            value={String(daily.newTenants.length)}
            hint={`7 วันล่าสุด ${daily.newTenants7d} องค์กร · สมาชิกใหม่ ${daily.newMembers7d} คน`}
          />
          <MiniStat
            label="ผู้ใช้ที่ยังแอคทีฟ (7 วัน)"
            value={String(daily.activeTenants.length)}
            hint={`จากทั้งหมด ${daily.totalTenants} องค์กร`}
          />
          <MiniStat
            label="เงียบเกิน 14 วัน"
            value={String(daily.dormantTenants.length)}
            hint={daily.dormantTenants.length > 0 ? "ควรติดต่อกลับก่อนเลิกใช้" : "ไม่มีร้านที่หายไป"}
          />
        </div>
        {daily.newTenants.length > 0 && (
          <div className="mt-3 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] p-3">
            <p className="label-muted mb-1">สมัครใหม่เมื่อวาน</p>
            <ul className="space-y-1 text-sm">
              {daily.newTenants.map((t) => (
                <li key={t.organizationId} className="flex items-center justify-between gap-2">
                  <Link
                    href={`/system/tenants/${t.organizationId}`}
                    className="min-w-0 truncate font-bold text-[var(--color-brand)] hover:underline"
                  >
                    {t.name}
                  </Link>
                  <span className="shrink-0 text-xs text-[var(--muted)]">{t.ownerEmail ?? "—"}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {summary.expiredCount > 0 && (
        <p className="rounded-[var(--radius-md)] border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          มี {summary.expiredCount} ร้านที่แพ็กเกจหมดอายุแล้ว — สิทธิ์ถูกลดเป็น free อัตโนมัติ ควรติดต่อกลับ
        </p>
      )}

      {summary.pastDueCount > 0 && (
        <p className="rounded-[var(--radius-md)] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          มี {summary.pastDueCount} tenant ค้างชำระ/ยังไม่ชำระ ควรติดตาม
        </p>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        {/* Recent payments */}
        <section className="panel overflow-x-auto p-0">
          <div className="panel-header">
            <h2 className="panel-title">การชำระเงินล่าสุด</h2>
            <span className="badge">{totals.count} รายการ</span>
          </div>
          {recentPayments.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[var(--muted)]">ยังไม่มีการชำระเงิน</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted)]">
                  <th className="px-4 py-2 font-bold">Tenant</th>
                  <th className="px-4 py-2 font-bold">แพ็กเกจ</th>
                  <th className="px-4 py-2 text-right font-bold">ยอด</th>
                  <th className="px-4 py-2 font-bold">วันที่</th>
                </tr>
              </thead>
              <tbody>
                {recentPayments.map((p, i) => (
                  <tr key={i} className="border-b border-[var(--border)] last:border-0">
                    <td className="px-4 py-2 font-bold text-[var(--ink)]">
                      <Link href={`/system/tenants/${p.organizationId}`} className="text-[var(--color-brand)] hover:underline">
                        {p.orgName}
                      </Link>
                    </td>
                    <td className="px-4 py-2">{p.plan} · {p.duration}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{baht(p.amount)}</td>
                    <td className="px-4 py-2 text-[var(--muted)]">{fmtDate(p.verifiedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* By plan + recent tenants */}
        <div className="space-y-4">
          <section className="panel p-4">
            <h2 className="panel-title mb-3">Tenant ตามแพ็กเกจ</h2>
            <div className="space-y-2">
              {PLAN_ORDER.map((plan) => (
                <div key={plan} className="flex items-center justify-between text-sm">
                  <span className="text-[var(--ink-2)]">{PLAN_LABELS[plan]}</span>
                  <span className="font-extrabold tabular-nums text-[var(--ink)]">{summary.byPlan[plan]}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="panel p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="panel-title">ผู้ใช้ล่าสุด</h2>
              <Link href="/system/tenants" className="text-xs font-bold text-[var(--color-brand)]">ดูทั้งหมด</Link>
            </div>
            <div className="space-y-2">
              {daily.recentTenants.map((t) => {
                const idle = daysSince(t.lastOrderAt, now);
                return (
                  <Link
                    key={t.organizationId}
                    href={`/system/tenants/${t.organizationId}`}
                    className="block rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-sm hover:border-[var(--tenant-primary)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-bold text-[var(--ink)]">{t.name}</span>
                      <span className="shrink-0 text-xs text-[var(--muted)]">{PLAN_LABELS[t.plan as BillingPlan] ?? t.plan}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">
                      สมัคร {fmtDate(t.createdAt)} ·{" "}
                      {t.lastOrderAt
                        ? `ขายล่าสุด ${fmtDate(t.lastOrderAt)}${idle !== null && idle > 0 ? ` (${idle} วันก่อน)` : ""}`
                        : "ยังไม่เคยปิดบิล"}
                    </p>
                    {t.ownerEmail && <p className="truncate text-xs text-[var(--muted)]">{t.ownerEmail}</p>}
                  </Link>
                );
              })}
            </div>
          </section>

          <section className="panel p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="panel-title">ผู้ใช้ที่ยังแอคทีฟ (7 วัน)</h2>
              <span className="badge">{daily.activeTenants.length} องค์กร</span>
            </div>
            {daily.activeTenants.length === 0 ? (
              <p className="py-4 text-center text-sm text-[var(--muted)]">ยังไม่มีร้านที่ปิดบิลใน 7 วันล่าสุด</p>
            ) : (
              <div className="space-y-2">
                {daily.activeTenants.slice(0, 8).map((t) => (
                  <Link
                    key={t.organizationId}
                    href={`/system/tenants/${t.organizationId}`}
                    className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-sm hover:border-[var(--tenant-primary)]"
                  >
                    <span className="min-w-0 truncate font-bold text-[var(--ink)]">{t.name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-[var(--muted)]">
                      {baht(t.revenue7d)} · {t.orderCount7d} บิล
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function MiniStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] p-3">
      <p className="label-muted">{label}</p>
      <p className="mt-1 text-xl font-extrabold tabular-nums text-[var(--ink)]">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-[var(--muted)]">{hint}</p>}
    </div>
  );
}

function StatCard({ label, value, accent, danger }: { label: string; value: string; accent?: boolean; danger?: boolean }) {
  return (
    <div
      className={`panel p-4 ${
        accent
          ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)]"
          : danger
            ? "border-red-300 bg-red-50"
            : ""
      }`}
    >
      <p className="label-muted">{label}</p>
      <p className={`stat-value mt-1 ${danger ? "text-red-700" : ""}`}>{value}</p>
    </div>
  );
}
