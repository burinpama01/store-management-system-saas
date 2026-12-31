"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { BillingPlan, BusinessPlanConfig, FeatureKey } from "@/modules/billing/types";
import { BUSINESS_SELECTABLE_FEATURES, FEATURE_LABELS, PLAN_LABELS } from "@/modules/billing/types";
import {
  BUSINESS_LIMITS,
  computeBusinessPrice,
  describeBusinessConfig,
  type BusinessPriceMap,
} from "@/modules/billing/business-plan";
import {
  DURATION_LABELS,
  PAID_TIERS,
  type BillingDuration,
  type PaidTier,
} from "@/modules/billing/pricing";
import { BUSINESS_FEATURE_NOTES, planCardCopy } from "@/modules/billing/plan-card-copy";
import { describeSubscriptionDisplay, subscriptionStatusLabel } from "@/modules/billing/status-display";
import type { SubscriptionQr } from "@/modules/billing/promptpay-provider";
import { ModalDialog, ProgressBar, QrCode } from "@/shared/components/ui";
import { uploadWithProgress } from "@/shared/services/upload";
import { claimFreeTrialAction, getPaymentQrAction } from "./actions";
import { BeamPackagePayment } from "./BeamPackagePayment";
import { EnterpriseRenewalDialog } from "./EnterpriseRenewalDialog";
import type { BillingOrderView } from "@/modules/billing/beam-billing-types";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("th-TH", { year: "numeric", month: "short", day: "numeric" });
}

// จำนวนสาขา/สมาชิกอ่านจากสิทธิ์จริงใน plan-card-copy ห้ามพิมพ์เลขเองที่นี่
const TIER_DESC: Record<PaidTier | "business" | "enterprise", string> = {
  enterprise: "ต่ออายุตามข้อตกลงที่ผู้ดูแลแพลตฟอร์มกำหนดให้บัญชีนี้",
  starter: planCardCopy("starter"),
  standard: planCardCopy("standard"),
  premium: planCardCopy("premium"),
  business: "เลือกจำนวนที่นั่ง/สาขา และเปิดเฉพาะฟีเจอร์ที่ใช้ · จ่ายตามที่เลือกจริง",
};

type SelectablePlan = PaidTier | "business" | "enterprise";

interface PaymentQuoteView {
  plan: SelectablePlan;
  duration: BillingDuration;
  amount: number | null;
  basePrice: number | null;
  credit: number;
  promotionLabel: string | null;
  discount: number;
  discountLabel: string | null;
}

export function BillingManager({
  orgName,
  plan,
  currentPeriodEnd,
  isActive,
  prices,
  businessPrices,
  currentBusiness = null,
  canManage,
  paymentConfigured,
  recipientName,
  slipVerificationReady,
  freeTrialAvailable,
  freeTrialEndsAt = null,
  enterpriseRequest = null,
  enterpriseOffer = null,
  promoTrial = false,
  expires = true,
  beamEnabled = false,
  beamFallbackEnabled = false,
  beamOrder = null,
  lastPaymentFailed = null,
}: {
  orgName: string;
  plan: BillingPlan;
  currentPeriodEnd: string;
  isActive: boolean;
  prices: Record<PaidTier, Record<BillingDuration, number>>;
  businessPrices: BusinessPriceMap;
  currentBusiness?: BusinessPlanConfig | null;
  canManage: boolean;
  paymentConfigured: boolean;
  recipientName: string | null;
  slipVerificationReady: boolean;
  freeTrialAvailable: boolean;
  freeTrialEndsAt?: string | null;
  enterpriseRequest?: { status: "new" | "contacted" | "closed"; createdAt: string } | null;
  /** ข้อเสนอต่ออายุ Enterprise รายบัญชีที่ซุปเปอร์แอดมินตั้งไว้ */
  enterpriseOffer?: { amount: number; summary: string; note: string | null } | null;
  /** true = สิทธิ์ชุดนี้มาจากโปรทดลองฟรี (subscriptions.promo_trial_code) */
  promoTrial?: boolean;
  /** ผลของ isExpiringState() ฝั่งเซิร์ฟเวอร์ — false = สัญญาไม่มีวันหมดอายุ */
  expires?: boolean;
  beamEnabled?: boolean;
  beamFallbackEnabled?: boolean;
  beamOrder?: BillingOrderView | null;
  /** รายการชำระล่าสุดไม่สำเร็จ — ไดอาล็อกต่ออายุแจ้งก่อนให้เลือก */
  lastPaymentFailed?: { planLabel: string; amount: number } | null;
}) {
  // ตรรกะการแสดงสถานะอยู่ใน modules/billing/status-display.ts (ทดสอบแยกได้)
  const display = describeSubscriptionDisplay({ plan, isActive, promoTrial, expires, currentPeriodEnd });
  const isEnterpriseContract = display.kind === "enterprise_contract" || display.kind === "enterprise_inactive";
  const enterpriseActive = display.kind === "enterprise_contract";
  const isTrial = display.kind === "trial";
  const router = useRouter();
  const searchParams = useSearchParams();
  const expired = searchParams.get("expired") === "1";

  // ค่าเริ่มต้นคือแพ็กเกจเดิมของร้าน — เดิมตั้ง starter เสมอ ร้าน Enterprise ที่หมดอายุ
  // กด "ชำระแพ็กเกจ" ด้านล่างทันทีจะกลายเป็นซื้อ Starter โดยไม่ตั้งใจ
  const [selectedPlan, setSelectedPlan] = useState<SelectablePlan>(() =>
    plan === "enterprise" && enterpriseOffer
      ? "enterprise"
      : plan === "business" || (PAID_TIERS as readonly string[]).includes(plan)
        ? (plan as SelectablePlan)
        : "starter",
  );
  // หมดอายุ + มีข้อเสนอต่ออายุ + ชำระผ่าน Beam ได้ = เด้งไดอาล็อกถามทันที
  const [renewDialogOpen, setRenewDialogOpen] = useState(
    () => canManage && !isActive && !isEnterpriseContract && Boolean(enterpriseOffer) && beamEnabled,
  );
  const [duration, setDuration] = useState<BillingDuration>("30d");
  const [seats, setSeats] = useState(currentBusiness?.seats ?? 3);
  const [stores, setStores] = useState(currentBusiness?.stores ?? 1);
  const [businessFeatures, setBusinessFeatures] = useState<FeatureKey[]>(
    currentBusiness?.features ?? [],
  );
  const [discountCode, setDiscountCode] = useState("");
  const [trialAvailable, setTrialAvailable] = useState(freeTrialAvailable);
  const [qr, setQr] = useState<SubscriptionQr | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [paymentQuote, setPaymentQuote] = useState<PaymentQuoteView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedbackDialog, setFeedbackDialog] = useState<{ title: string; message: string; tone: "success" | "error" } | null>(null);
  const [result, setResult] = useState<{ status: string; reason: string | null; newExpiry: string | null } | null>(null);
  const [uploadPhase, setUploadPhase] = useState<"idle" | "uploading" | "processing">("idle");
  const [uploadPercent, setUploadPercent] = useState(0);

  const isBusinessSelected = selectedPlan === "business";
  const isEnterpriseSelected = selectedPlan === "enterprise";
  const businessConfig = useMemo<BusinessPlanConfig>(
    () => ({ seats, stores, features: businessFeatures }),
    [seats, stores, businessFeatures],
  );
  const price = isEnterpriseSelected
    ? (enterpriseOffer?.amount ?? 0)
    : isBusinessSelected
      ? computeBusinessPrice(businessConfig, businessPrices, duration)
      : prices[selectedPlan][duration];
  const displayAmount = paymentQuote?.amount ?? price;

  function toggleBusinessFeature(key: FeatureKey) {
    setBusinessFeatures((prev) =>
      prev.includes(key) ? prev.filter((f) => f !== key) : [...prev, key],
    );
    resetGeneratedPayment();
  }

  function chooseOtherPackage() {
    setRenewDialogOpen(false);
    setSelectedPlan((current) => (current === "enterprise" ? "starter" : current));
    resetGeneratedPayment();
    // รอให้ไดอาล็อกปิดก่อน แล้วค่อยเลื่อนไปส่วนเลือกแพ็กเกจ
    window.requestAnimationFrame(() =>
      document.getElementById("billing-package-picker")?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  function resetGeneratedPayment() {
    setQr(null);
    setAmount(null);
    setPaymentQuote(null);
  }

  function showError(message: string) {
    setError(message);
    setFeedbackDialog({ title: "ดำเนินการไม่สำเร็จ", message, tone: "error" });
  }

  async function generateQr() {
    const requestPlan = selectedPlan;
    const requestDuration = duration;
    setError(null);
    setResult(null);
    setBusy(true);
    const requestCode = discountCode.trim();
    const requestBusinessConfig = requestPlan === "business" ? JSON.stringify(businessConfig) : undefined;
    try {
      const res = await getPaymentQrAction(
        requestPlan,
        requestDuration,
        requestCode || undefined,
        requestBusinessConfig,
      );
      if (!res.ok) {
        showError(res.error ?? "สร้าง QR ไม่สำเร็จ");
        return;
      }
      setAmount(res.amount);
      setPaymentQuote({
        plan: requestPlan,
        duration: requestDuration,
        amount: res.amount,
        basePrice: res.basePrice,
        credit: res.credit,
        promotionLabel: res.promotionLabel,
        discount: res.discount,
        discountLabel: res.discountLabel,
      });
      setQr(res.qr);
    } catch {
      showError("สร้าง QR ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  async function handleSlip(file: File) {
    setError(null);
    setResult(null);
    setUploadPercent(0);
    setUploadPhase("uploading");
    const fd = new FormData();
    const slipPlan = paymentQuote?.plan ?? selectedPlan;
    fd.set("plan", slipPlan);
    fd.set("duration", paymentQuote?.duration ?? duration);
    if (discountCode.trim()) fd.set("discountCode", discountCode.trim());
    if (slipPlan === "business") fd.set("businessConfig", JSON.stringify(businessConfig));
    fd.set("slip", file);
    try {
      const res = await uploadWithProgress<{
        ok?: boolean;
        status?: string;
        reason?: string | null;
        newExpiry?: string | null;
        error?: string;
      }>("/api/billing/verify-slip", fd, (p) => {
        setUploadPercent(p);
        if (p >= 100) setUploadPhase("processing");
      });
      if (!res.ok || !res.data) {
        showError(res.data?.error ?? "ตรวจสลิปไม่สำเร็จ");
        return;
      }
      if (res.data.error) {
        showError(res.data.error);
        return;
      }
      const status = res.data.status ?? "rejected";
      setResult({
        status,
        reason: res.data.reason ?? null,
        newExpiry: res.data.newExpiry ?? null,
      });
      setFeedbackDialog({
        title: status === "verified" ? "ยืนยันการชำระเงินสำเร็จ" : "ตรวจสลิปไม่ผ่าน",
        message: status === "verified"
          ? `ยืนยันการชำระเงินสำเร็จ ใช้งานได้ถึง ${formatDate(res.data.newExpiry ?? null)}`
          : status === "duplicate"
            ? "สลิปนี้ถูกใช้ไปแล้ว"
            : `ตรวจสลิปไม่ผ่าน: ${res.data.reason ?? ""}`,
        tone: status === "verified" ? "success" : "error",
      });
      // Refresh server data so the current-plan panel reflects the new subscription.
      if (status === "verified") {
        resetGeneratedPayment();
        router.refresh();
      }
    } catch {
      showError("ตรวจสลิปไม่สำเร็จ");
    } finally {
      setUploadPhase("idle");
    }
  }

  async function handleFreeTrial() {
    setError(null);
    setResult(null);
    setBusy(true);
    try {
      const res = await claimFreeTrialAction();
      if (!res.ok) {
        showError(res.error ?? res.reason ?? "ใช้สิทธิ์ทดลองฟรีไม่สำเร็จ");
        return;
      }
      setResult({ status: "claimed", reason: null, newExpiry: res.newExpiry });
      setTrialAvailable(false);
      resetGeneratedPayment();
      setFeedbackDialog({
        title: "เปิดใช้งานทดลองฟรีสำเร็จ",
        message: `ใช้งาน Enterprise ฟรี 30 วัน ได้ถึง ${formatDate(res.newExpiry)}`,
        tone: "success",
      });
      router.refresh();
    } catch {
      showError("ใช้สิทธิ์ทดลองฟรีไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-shell">
      <div className="page-header">
        <div>
          <h1 className="page-title">การเรียกเก็บเงิน & แพ็กเกจ</h1>
          <p className="page-kicker">{orgName} · {beamEnabled ? "ชำระผ่าน Beam ยืนยันเงินเข้าอัตโนมัติ" : "ชำระผ่าน PromptPay ยืนยันอัตโนมัติด้วย slip2go"}</p>
        </div>
        <span className={`badge ${enterpriseActive || isTrial ? "badge-brand" : isActive ? "badge-success" : "badge-warning"}`}>
          {enterpriseActive ? "Enterprise contract" : subscriptionStatusLabel(display)}
        </span>
      </div>

      {enterpriseActive && (
        <p className="rounded-[var(--radius-md)] border border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)] px-3 py-2 text-sm text-[var(--tenant-primary-strong)]">
          องค์กรนี้ถูกตั้งค่าเป็น Enterprise โดยผู้ดูแลแพลตฟอร์ม: ไม่มีกำหนดหมดอายุ ไม่ต้องต่ออายุแพ็กเกจ และเปิดใช้หลายสาขาได้ตามสัญญา
        </p>
      )}
      {isEnterpriseContract && !isActive && (
        <p className="rounded-[var(--radius-md)] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          บัญชี Enterprise นี้ยังไม่เปิดใช้งาน กรุณาติดต่อผู้ดูแลแพลตฟอร์มเพื่อเปิดสิทธิ์ใช้งาน
        </p>
      )}
      {!isEnterpriseContract && isTrial && (
        <p className="rounded-[var(--radius-md)] border border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)] px-3 py-2 text-sm text-[var(--tenant-primary-strong)]">
          คุณกำลังทดลองใช้ฟรี (สิทธิ์ระดับ Enterprise — ทุกฟีเจอร์) เหลืออีก {display.daysLeft} วัน · เลือกแพ็กเกจด้านล่างเพื่อใช้งานต่อหลังหมดทดลอง
        </p>
      )}
      {!isEnterpriseContract && expired && !isActive && (
        <p className="rounded-[var(--radius-md)] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          แพ็กเกจหมดอายุหรือยังไม่ได้ชำระเงิน กรุณาชำระเพื่อใช้งานระบบต่อ
        </p>
      )}
      {error && <p className="alert-danger">{error}</p>}
      {!canManage && (
        <p className="rounded-[var(--radius-md)] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          คุณดูข้อมูลได้ แต่ไม่มีสิทธิ์ชำระเงิน (ต้องมีสิทธิ์ billing.manage)
        </p>
      )}

      {/* ไว้บนสุดใต้แถบหมดอายุ: ปิดไดอาล็อกไปแล้วต้องกดเปิดกลับได้ทันที ไม่ต้องเลื่อนหา */}
      {!isEnterpriseContract && canManage && enterpriseOffer && (
        <section className="panel max-w-3xl border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)] p-5">
          <h2 className="panel-title mb-1">ต่อ Enterprise ตามข้อตกลง</h2>
          <p className="text-sm text-[var(--ink-2)]">{enterpriseOffer.summary}</p>
          {enterpriseOffer.note && (
            <p className="mt-1 text-xs text-[var(--muted)]">{enterpriseOffer.note}</p>
          )}
          <button
            type="button"
            disabled={busy || !paymentConfigured}
            onClick={() => {
              setSelectedPlan("enterprise");
              resetGeneratedPayment();
              // Beam ยืนยันเงินเข้าเองได้ = จ่ายในไดอาล็อกเลย; PromptPay+สลิป ใช้ฟอร์มด้านล่างเหมือนเดิม
              if (beamEnabled) setRenewDialogOpen(true);
            }}
            className="btn-primary mt-3 min-h-11 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {beamEnabled ? `ต่ออายุ Enterprise ${enterpriseOffer.amount.toLocaleString("th-TH")} บาท` : isEnterpriseSelected ? "เลือกต่อ Enterprise แล้ว" : "เลือกต่อ Enterprise"}
          </button>
          <p className="mt-2 text-xs text-[var(--muted)]">
            ไม่ต้องการต่อ Enterprise? เลือกแพ็กเกจอื่นในส่วนด้านล่างได้ตามปกติ
          </p>
        </section>
      )}

      <section className="panel max-w-3xl p-5">
        <h2 className="panel-title mb-3">แพ็กเกจปัจจุบัน</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <InfoItem label={isEnterpriseContract ? "สัญญา" : "แพ็กเกจ"} value={isEnterpriseContract ? "Enterprise contract" : isTrial ? `${PLAN_LABELS[plan]} (ทดลองใช้)` : PLAN_LABELS[plan]} />
          <InfoItem label="สถานะ" value={subscriptionStatusLabel(display)} />
          {display.showExpiryDate && <InfoItem label="ใช้งานได้ถึง" value={formatDate(currentPeriodEnd)} />}
          {plan === "business" && currentBusiness && (
            <InfoItem label="ที่เลือกไว้" value={describeBusinessConfig(currentBusiness)} />
          )}
        </div>
      </section>

      {/* มีข้อเสนอต่ออายุอยู่แล้ว การ์ด "ขอใช้งาน Enterprise" ทำให้ร้านเข้าใจผิดว่าต้องขอใหม่ */}
      {!enterpriseActive && !(canManage && enterpriseOffer) && <EnterpriseRequestCard request={enterpriseRequest} />}

      {(result?.status === "verified" || result?.status === "claimed") && (
        <p className="rounded-[var(--radius-md)] border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {result.status === "claimed" ? "เปิดใช้งานทดลอง Enterprise ฟรีสำเร็จ" : "ยืนยันการชำระเงินสำเร็จ"}! ใช้งานได้ถึง {formatDate(result.newExpiry)}
        </p>
      )}
      {result && result.status !== "verified" && result.status !== "claimed" && (
        <p className="rounded-[var(--radius-md)] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {result.status === "duplicate" ? "สลิปนี้ถูกใช้ไปแล้ว" : `ตรวจสลิปไม่ผ่าน: ${result.reason ?? ""}`}
        </p>
      )}

      {!isEnterpriseContract && canManage && trialAvailable && (
        <section className="panel border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)] p-5">
          <h2 className="panel-title mb-1 text-[var(--tenant-primary-strong)]">
            🎁 โปรโมชั่น: ทดลอง Enterprise ฟรี 30 วัน
          </h2>
          <p className="text-sm text-[var(--ink-2)]">
            เปิดใช้ทุกฟีเจอร์ระดับ Enterprise (ไม่จำกัดสาขา/สมาชิก) ราคา 0 บาท ไม่ต้องอัปโหลดสลิป ·
            ใช้ได้ 1 ครั้งต่อบัญชีและต่อกิจการ
            {freeTrialEndsAt ? ` · รับสิทธิ์ได้ถึง ${formatDate(freeTrialEndsAt)}` : ""}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            ครบ 30 วันแล้วต้องเลือกซื้อแพ็กเกจด้านล่างจึงจะใช้งานต่อได้
          </p>
          <button
            type="button"
            onClick={handleFreeTrial}
            disabled={busy}
            className="btn-primary mt-4 disabled:opacity-40"
          >
            {busy ? "กำลังเปิดใช้งาน..." : "รับสิทธิ์ทดลองฟรี 30 วัน"}
          </button>
        </section>
      )}

      {!isEnterpriseContract && canManage && !paymentConfigured && !trialAvailable && (
        <p className="rounded-[var(--radius-md)] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          ผู้ดูแลแพลตฟอร์มยังไม่ได้ตั้งค่าช่องทางรับชำระเงิน (PromptPay) กรุณาติดต่อผู้ดูแล
        </p>
      )}


      {!isEnterpriseContract && canManage && (paymentConfigured || trialAvailable) && (
        <section id="billing-package-picker" className="panel scroll-mt-4 p-5">
          <h2 className="panel-title mb-3">ต่ออายุ / เปลี่ยนแพ็กเกจ</h2>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {([...PAID_TIERS, "business", ...(enterpriseOffer ? ["enterprise"] : [])] as SelectablePlan[]).map((t) => (
              <button
                key={t}
                type="button"
                disabled={busy}
                onClick={() => { setSelectedPlan(t); resetGeneratedPayment(); }}
                className={`rounded-[var(--radius-lg)] border p-4 text-left ${
                  selectedPlan === t
                    ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)]"
                    : "border-[var(--border)] bg-[var(--surface-muted)]"
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <p className="text-sm font-extrabold text-[var(--ink)]">{PLAN_LABELS[t]}</p>
                <p className="mt-1 text-xs text-[var(--muted)]">{TIER_DESC[t]}</p>
              <p className="mt-2 text-xs text-[var(--ink-2)]">
                {t === "enterprise"
                  ? `${(enterpriseOffer?.amount ?? 0).toLocaleString()} บาท ตามข้อตกลง`
                  : t === "business"
                    ? `เริ่มต้น ${computeBusinessPrice({ seats: 1, stores: 1, features: [] }, businessPrices, "30d").toLocaleString()} / เดือน`
                    : `${prices[t]["30d"].toLocaleString()} / เดือน`}
              </p>
              </button>
            ))}
          </div>

          {isBusinessSelected && (
            <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] p-4">
              <p className="text-sm font-bold text-[var(--ink)]">ปรับแต่งแพ็กเกจ Business</p>
              <p className="mt-1 text-xs text-[var(--muted)]">
                ค่าระบบพื้นฐาน {businessPrices.base[duration].toLocaleString()} บาท
                {" · "}ที่นั่งละ {businessPrices.perSeat[duration].toLocaleString()} บาท
                {" · "}สาขาละ {businessPrices.perStore[duration].toLocaleString()} บาท
                {" / "}{DURATION_LABELS[duration]}
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="business-seats" className="field-label">
                    จำนวนที่นั่ง (สมาชิก/พนักงาน)
                  </label>
                  <input
                    id="business-seats"
                    type="number"
                    min={BUSINESS_LIMITS.seats.min}
                    max={BUSINESS_LIMITS.seats.max}
                    value={seats}
                    disabled={busy}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setSeats(Number.isFinite(n) ? Math.min(BUSINESS_LIMITS.seats.max, Math.max(BUSINESS_LIMITS.seats.min, Math.round(n))) : BUSINESS_LIMITS.seats.min);
                      resetGeneratedPayment();
                    }}
                    className="form-input tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="business-stores" className="field-label">
                    จำนวนสาขา
                  </label>
                  <input
                    id="business-stores"
                    type="number"
                    min={BUSINESS_LIMITS.stores.min}
                    max={BUSINESS_LIMITS.stores.max}
                    value={stores}
                    disabled={busy}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setStores(Number.isFinite(n) ? Math.min(BUSINESS_LIMITS.stores.max, Math.max(BUSINESS_LIMITS.stores.min, Math.round(n))) : BUSINESS_LIMITS.stores.min);
                      resetGeneratedPayment();
                    }}
                    className="form-input tabular-nums"
                  />
                </div>
              </div>
              <p className="field-label mt-4">ฟีเจอร์เสริม (เลือกเฉพาะที่ใช้)</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {BUSINESS_SELECTABLE_FEATURES.map((key) => (
                  <label
                    key={key}
                    className={`flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3 py-2 text-sm ${
                      businessFeatures.includes(key)
                        ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)]"
                        : "border-[var(--border)] bg-white"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={businessFeatures.includes(key)}
                        disabled={busy}
                        onChange={() => toggleBusinessFeature(key)}
                      />
                      <span>
                        {FEATURE_LABELS[key]}
                        {BUSINESS_FEATURE_NOTES[key] && (
                          <small className="block text-xs text-[var(--muted)]">{BUSINESS_FEATURE_NOTES[key]}</small>
                        )}
                      </span>
                    </span>
                    <span className="text-xs tabular-nums text-[var(--muted)]">
                      +{businessPrices[key][duration].toLocaleString()}
                    </span>
                  </label>
                ))}
              </div>
              {stores > 1 && !businessFeatures.includes("multiBranchReporting") && (
                <p className="mt-3 rounded-[var(--radius-md)] border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  เลือกมากกว่า 1 สาขา ต้องเลือกฟีเจอร์ &quot;เพิ่มสาขาและรายงานหลายสาขา&quot; ด้วย
                  ไม่เช่นนั้นจะจ่ายค่าสาขาแต่เพิ่มสาขาใหม่ไม่ได้
                </p>
              )}
              <p className="mt-3 text-right text-sm font-bold text-[var(--tenant-primary-strong)]">
                รวม {price.toLocaleString()} บาท / {DURATION_LABELS[duration]}
              </p>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {(isEnterpriseSelected ? [] : (["30d", "1y"] as BillingDuration[])).map((d) => (
              <button
                key={d}
                type="button"
                disabled={busy}
                onClick={() => { setDuration(d); resetGeneratedPayment(); }}
                className={`min-h-11 rounded-md px-4 text-sm font-bold ${
                  duration === d ? "btn-primary" : "btn-secondary"
                } disabled:cursor-not-allowed disabled:opacity-50`}
              >
                {DURATION_LABELS[d]}
              </button>
            ))}
            {isEnterpriseSelected && (
              <p className="text-sm text-[var(--ink-2)]">{enterpriseOffer?.summary}</p>
            )}
            <div className="ml-auto text-right">
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                {paymentQuote ? "ยอดที่ต้องโอน" : "ราคาแพ็กเกจ"}
              </p>
              <p className="text-lg font-extrabold text-[var(--tenant-primary-strong)]">
                {displayAmount.toLocaleString()} บาท
              </p>
            </div>
          </div>

          {!isEnterpriseSelected && <div className="mt-4">
            <label htmlFor="billing-discount-code" className="field-label">
              โค้ดส่วนลด (ถ้ามี)
            </label>
            <input
              id="billing-discount-code"
              type="text"
              value={discountCode}
              onChange={(e) => { setDiscountCode(e.target.value.toUpperCase()); resetGeneratedPayment(); }}
              disabled={busy}
              placeholder="กรอกโค้ดส่วนลด แล้วกดสร้าง QR เพื่อตรวจสอบ"
              maxLength={40}
              className="form-input uppercase tracking-wide disabled:opacity-50"
            />
            <p className="mt-1 text-[11px] text-[var(--muted)]">
              ส่วนลดจะถูกตรวจสอบและหักออกจากยอดเมื่อกดสร้าง QR
            </p>
          </div>}

          {paymentQuote && (
            <div className="mt-3 rounded-md border border-[var(--border)] bg-white p-3 text-sm">
              <p className="font-bold text-[var(--ink)]">ยอดที่ต้องโอนตรงกับ QR ด้านล่าง</p>
              <dl className="mt-2 grid gap-2 text-xs text-[var(--muted)] sm:grid-cols-2">
                <div className="flex justify-between gap-3">
                  <dt>ราคาแพ็กเกจ</dt>
                  <dd className="font-bold text-[var(--ink)]">{(paymentQuote.basePrice ?? price).toLocaleString()} บาท</dd>
                </div>
                {paymentQuote.promotionLabel && (
                  <div className="flex justify-between gap-3">
                    <dt>โปรโมชัน</dt>
                    <dd className="font-bold text-[var(--tenant-primary-strong)]">{paymentQuote.promotionLabel}</dd>
                  </div>
                )}
                {paymentQuote.discount > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt>โค้ดส่วนลด{paymentQuote.discountLabel ? ` · ${paymentQuote.discountLabel}` : ""}</dt>
                    <dd className="font-bold text-emerald-700">-{paymentQuote.discount.toLocaleString()} บาท</dd>
                  </div>
                )}
                {paymentQuote.credit > 0 && (
                  <div className="flex justify-between gap-3">
                    <dt>เครดิตจากแพ็กเกจเดิม</dt>
                    <dd className="font-bold text-emerald-700">-{paymentQuote.credit.toLocaleString()} บาท</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt>ยอดที่ต้องโอน</dt>
                  <dd className="font-bold text-[var(--tenant-primary-strong)]">{displayAmount.toLocaleString()} บาท</dd>
                </div>
              </dl>
            </div>
          )}
          {!paymentConfigured && (
            <p className="mt-3 rounded-[var(--radius-md)] border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              ผู้ดูแลแพลตฟอร์มยังไม่ได้ตั้งค่าช่องทางรับชำระเงิน (PromptPay) กรุณาติดต่อผู้ดูแล
            </p>
          )}

          {/* ไดอาล็อกต่ออายุเปิดอยู่ = ตัวนั้นติดตามรายการเอง ไม่ต้อง poll ซ้ำสองที่ */}
          {beamEnabled && !renewDialogOpen && <BeamPackagePayment plan={selectedPlan} duration={duration} businessConfigJson={isBusinessSelected ? JSON.stringify(businessConfig) : undefined} discountCode={isEnterpriseSelected ? undefined : discountCode} fallbackEnabled={beamFallbackEnabled} initialOrder={beamOrder} />}
          {!beamEnabled && <button
            type="button"
            onClick={generateQr}
            disabled={busy || !paymentConfigured}
            className="btn-primary mt-4 disabled:opacity-40"
          >
            {busy ? "กำลังสร้าง..." : "สร้าง QR ชำระเงิน"}
          </button>}

          {!beamEnabled && qr && (
            <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] p-4">
              <p className="mb-2 text-sm font-bold text-[var(--ink)]">
                โอน {amount?.toLocaleString()} บาท ไปยัง {recipientName ?? "บัญชีผู้รับ"}
              </p>
              {qr.type === "payload" && (
                <div className="flex flex-col items-center">
                  <p className="label-muted mb-2 self-start">สแกน QR นี้ด้วยแอปธนาคารเพื่อชำระเงิน</p>
                  <QrCode value={qr.payload} />
                  {!qr.amountEmbedded && (
                    <p className="mt-2 text-xs text-amber-700">
                      QR นี้ไม่ได้ระบุยอด กรุณาโอนยอด {amount?.toLocaleString()} บาท ด้วยตนเอง
                    </p>
                  )}
                  <details className="mt-3 w-full">
                    <summary className="cursor-pointer text-xs font-bold text-[var(--muted)]">
                      ดู EMVCo Payload (ข้อความ)
                    </summary>
                    <textarea
                      readOnly
                      value={qr.payload}
                      onFocus={(e) => e.currentTarget.select()}
                      rows={3}
                      className="form-input mt-2 break-all font-mono text-xs"
                    />
                  </details>
                </div>
              )}
              {qr.type === "unconfigured" && (
                <p className="text-sm text-amber-700">ยังไม่ได้ตั้งค่าช่องทางชำระเงิน</p>
              )}

              <div className="mt-4">
                <p className="label-muted mb-1">อัปโหลดสลิปเพื่อยืนยันอัตโนมัติ</p>
                {!slipVerificationReady && (
                  <p className="mb-2 text-xs text-amber-700">
                    ระบบตรวจสลิป (slip2go) ยังไม่พร้อม — การยืนยันอาจไม่สำเร็จ
                  </p>
                )}
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadPhase !== "idle"}
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleSlip(f); }}
                  className="text-sm"
                />
                {uploadPhase === "uploading" && (
                  <div className="mt-3">
                    <ProgressBar percent={uploadPercent} label="กำลังอัปโหลดสลิป" />
                  </div>
                )}
                {uploadPhase === "processing" && (
                  <p className="mt-3 text-sm text-[var(--muted)]">กำลังตรวจสอบสลิปกับ slip2go...</p>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {renewDialogOpen && enterpriseOffer && (
        <EnterpriseRenewalDialog
          amount={enterpriseOffer.amount}
          summary={enterpriseOffer.summary}
          fallbackEnabled={beamFallbackEnabled}
          initialOrder={beamOrder}
          lastPaymentFailed={lastPaymentFailed}
          onChangePackage={chooseOtherPackage}
          onClose={() => setRenewDialogOpen(false)}
        />
      )}

      {feedbackDialog && (
        <ModalDialog
          open
          title={feedbackDialog.title}
          onClose={() => setFeedbackDialog(null)}
          size="sm"
        >
          <div
            role="alert"
            className={`rounded-md border px-3 py-2 text-sm ${
              feedbackDialog.tone === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {feedbackDialog.message}
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={() => setFeedbackDialog(null)} className="btn-secondary text-xs">
              ปิด
            </button>
          </div>
        </ModalDialog>
      )}
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-muted)] p-3">
      <p className="label-muted">{label}</p>
      <p className="mt-1 text-sm font-bold text-[var(--ink-2)]">{value}</p>
    </div>
  );
}

const ENTERPRISE_STATUS_LABELS: Record<"new" | "contacted" | "closed", string> = {
  new: "รอดำเนินการ",
  contacted: "กำลังติดต่อกลับ",
  closed: "ปิดงานแล้ว",
};

const ENTERPRISE_STATUS_BADGE: Record<"new" | "contacted" | "closed", string> = {
  new: "badge-brand",
  contacted: "badge-success",
  closed: "badge-warning",
};

function EnterpriseRequestCard({
  request,
}: {
  request: { status: "new" | "contacted" | "closed"; createdAt: string } | null;
}) {
  return (
    <section className="panel max-w-3xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="panel-title">คำขอใช้งาน Enterprise</h2>
          <p className="page-kicker">
            {request
              ? `คำขอล่าสุดเมื่อ ${formatDate(request.createdAt)}`
              : "ต้องการหลายสาขาแบบไม่จำกัด? ส่งคำขอให้ทีมงานออกแบบแพ็กเกจให้"}
          </p>
        </div>
        {request ? (
          <span className={`badge ${ENTERPRISE_STATUS_BADGE[request.status]}`}>
            {ENTERPRISE_STATUS_LABELS[request.status]}
          </span>
        ) : null}
      </div>
      <Link href="/enterprise" className="btn-secondary mt-3 inline-flex text-sm">
        {request ? "ดู/ส่งคำขอเพิ่ม" : "ขอใช้งาน Enterprise"}
      </Link>
    </section>
  );
}
