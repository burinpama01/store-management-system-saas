"use client";

/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CUSTOMER_DISPLAY_CHANNEL,
  CUSTOMER_DISPLAY_PAID_FLASH_MS,
  isCustomerDisplayQrImage,
  resolveCustomerDisplayPaymentTransition,
  validateCustomerDisplayMessage,
  type CustomerDisplayPaidFlash,
  type CustomerDisplayPayment,
  type CustomerDisplaySnapshot,
} from "@/modules/grocery-pos/customer-display";
import {
  CUSTOMER_DISPLAY_IDLE_AD_MS,
  CUSTOMER_DISPLAY_REFRESH_MS,
  DEFAULT_CUSTOMER_DISPLAY_SETTINGS,
  canEnterCustomerDisplayIdleAd,
  customerDisplayActivityKey,
  customerDisplaySettingsSignature,
  customerDisplaySlideDwellMs,
  resolveCustomerDisplayAdSlots,
  resolveCustomerDisplayFullscreenSlides,
  type CustomerDisplayAdSlide,
  type CustomerDisplayAdSlotView,
  type CustomerDisplaySettings,
} from "@/modules/settings/customer-display";
import { displayVideoCache, isStoredDisplayVideo } from "@/modules/settings/customer-display-video-cache";
import { QrCode } from "@/shared/components/ui/QrCode";
import { useWakeLock } from "@/shared/hooks/useWakeLock";

const CUSTOMER_DISPLAY_SETTINGS_ENDPOINT = "/api/pos/customer-display/settings";

/**
 * แหล่งข้อมูลของจอ — ค่าเริ่มต้น = POS ในเครื่องเดียวกัน (BroadcastChannel + ค่าโฆษณาจาก session ที่ล็อกอิน)
 * จอผ่านเครือข่าย (/display) ส่งแหล่งของตัวเอง: บิลทาง Supabase Realtime + โฆษณาด้วย token ของจอ
 */
export interface CustomerDisplaySource {
  /** ฟังบิล — คืนฟังก์ชันเลิกฟัง */
  subscribe: (onMessage: (value: unknown) => void) => () => void;
  /** โฆษณาล่าสุด: undefined = ใช้ของเดิมต่อ (ออฟไลน์/อ่านไม่ได้) */
  loadSettings: () => Promise<CustomerDisplaySettings | null | undefined>;
  /** แจ้งว่าสื่อโฆษณาโหลดไม่ขึ้น (จอผ่านเครือข่ายไม่มี session จึงข้ามได้) */
  reportMediaError?: (slide: CustomerDisplayAdSlide) => void;
}

const LOCAL_SOURCE: CustomerDisplaySource = {
  subscribe(onMessage) {
    const channel = new BroadcastChannel(CUSTOMER_DISPLAY_CHANNEL);
    channel.onmessage = (event: MessageEvent<unknown>) => onMessage(event.data);
    return () => channel.close();
  },
  async loadSettings() {
    const res = await fetch(CUSTOMER_DISPLAY_SETTINGS_ENDPOINT, { cache: "no-store" });
    // 401/403/500 หรือ session หมด (middleware redirect ไป /login) = เก็บโฆษณาเดิมไว้ ไม่ทำให้จอว่าง
    if (!res.ok || res.redirected) return undefined;
    const body = (await res.json()) as { settings?: CustomerDisplaySettings | null };
    return body.settings;
  },
  reportMediaError(slide) {
    void fetch(CUSTOMER_DISPLAY_SETTINGS_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: slide.url, mediaType: slide.mediaType, slot: slide.slot }),
      keepalive: true,
    }).catch(() => {});
  },
};

function money(value: number) {
  return new Intl.NumberFormat("th-TH", {
    style: "currency",
    currency: "THB",
    maximumFractionDigits: 2,
  }).format(value);
}

function points(value: number) {
  return new Intl.NumberFormat("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/** วิดีโอโฆษณา — ไฟล์ของร้านเล่นจากที่เก็บในเครื่อง (โหลดครั้งเดียว) ลิงก์ภายนอกเล่นตรง */
function CustomerDisplayAdVideo({ slide, rotates, onDuration, onEnded, onFailed }: {
  slide: CustomerDisplayAdSlide;
  rotates: boolean;
  onDuration: (ms: number) => void;
  onEnded: () => void;
  onFailed: () => void;
}) {
  const stored = isStoredDisplayVideo(slide.url);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const onFailedRef = useRef(onFailed);
  useEffect(() => {
    onFailedRef.current = onFailed;
  }, [onFailed]);

  useEffect(() => {
    if (!stored) return;
    let disposed = false;
    displayVideoCache().load(slide.url).then(
      (url) => {
        if (!disposed) setLocalUrl(url);
      },
      () => {
        if (!disposed) onFailedRef.current();
      },
    );
    return () => {
      disposed = true;
    };
  }, [stored, slide.url]);

  const src = stored ? localUrl : slide.url;
  if (!src) return null; // กำลังโหลดครั้งแรก
  return (
    <video
      className={`customer-display-ad-media customer-display-ad-media--${slide.fit}`}
      src={src}
      autoPlay
      muted
      loop={!rotates}
      playsInline
      preload="auto"
      onLoadedMetadata={(event) => {
        const seconds = event.currentTarget.duration;
        if (Number.isFinite(seconds) && seconds > 0) onDuration(seconds * 1000);
      }}
      onEnded={rotates ? onEnded : undefined}
      onError={onFailed}
    />
  );
}

/**
 * ช่องโฆษณา 1 ช่อง — จัดการรอบสไลด์ของตัวเอง
 * รูปสลับตามวินาทีที่ตั้ง · วิดีโอเล่นจนจบแล้วค่อยสลับ (รองรับวิดีโอยาวหลายนาที)
 * ช่องที่มีสไลด์เดียวไม่สลับ วิดีโอเล่นวนไปเรื่อย ๆ
 */
function CustomerDisplayAdRotator({
  slot,
  intervalSeconds,
  onMediaError,
}: {
  slot: CustomerDisplayAdSlotView;
  intervalSeconds: number;
  onMediaError: (slide: CustomerDisplayAdSlide) => void;
}) {
  const [index, setIndex] = useState(0);
  const [videoDurationMs, setVideoDurationMs] = useState<number | null>(null);
  const count = slot.slides.length;
  const position = count > 0 ? index % count : 0;
  const slide = count > 0 ? slot.slides[position] : undefined;
  const rotates = count > 1;

  const advance = useCallback(() => {
    setVideoDurationMs(null);
    setIndex((current) => (current + 1) % Math.max(1, count));
  }, [count]);

  useEffect(() => {
    if (!rotates || !slide) return;
    const timer = window.setTimeout(advance, customerDisplaySlideDwellMs(slide, intervalSeconds, videoDurationMs));
    return () => window.clearTimeout(timer);
  }, [rotates, slide, intervalSeconds, videoDurationMs, advance]);

  if (!slide) {
    return (
      <div className="customer-display-ad-slot">
        <div className="customer-display-ad-content">
          <span>โปรโมชันวันนี้</span>
          <strong>สมัครสมาชิก รับแต้มทุกบิล</strong>
          <p>สแกน QR หน้าร้านเพื่อสะสมแต้มและรับคูปองพิเศษ</p>
        </div>
      </div>
    );
  }

  // key รวมลำดับ — สไลด์ถัดไปเป็นไฟล์เดียวกันก็ยังเริ่มเล่นใหม่
  const mediaKey = `${position}:${slide.id}:${slide.url}`;
  return (
    <div className="customer-display-ad-slot">
      {slide.mediaType === "video" ? (
        <CustomerDisplayAdVideo
          key={mediaKey}
          slide={slide}
          rotates={rotates}
          onDuration={setVideoDurationMs}
          onEnded={advance}
          onFailed={() => onMediaError(slide)}
        />
      ) : (
        <img
          key={mediaKey}
          className={`customer-display-ad-media customer-display-ad-media--${slide.fit}`}
          src={slide.url}
          alt={slide.title || slot.label}
          onError={() => onMediaError(slide)}
        />
      )}
      {(slide.title || slide.description) ? (
        <div className="customer-display-ad-content customer-display-ad-content--overlay">
          {slide.title ? <strong>{slide.title}</strong> : null}
          {slide.description ? <p>{slide.description}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

export function CustomerDisplayScreen({
  adSettings,
  idleAdMs = CUSTOMER_DISPLAY_IDLE_AD_MS,
  source = LOCAL_SOURCE,
}: {
  adSettings?: CustomerDisplaySettings | null;
  /** ค่าเริ่มต้น = POS เครื่องเดียวกัน; จอผ่านเครือข่ายส่งแหล่งของตัวเอง (ต้องคงที่ตลอดอายุจอ) */
  source?: CustomerDisplaySource;
  /** เวลาว่างก่อนสลับเป็นโฆษณาเต็มจอ (ค่าเริ่มต้น 600 วิ) */
  idleAdMs?: number;
}) {
  const [snapshot, setSnapshot] = useState<CustomerDisplaySnapshot | null>(null);
  const [paidFlash, setPaidFlash] = useState<CustomerDisplayPaidFlash | null>(null);
  const pendingPaymentRef = useRef<CustomerDisplayPayment | null>(null);
  const [pendingPayment, setPendingPayment] = useState<CustomerDisplayPayment | null>(null);
  // ค่าโฆษณาเริ่มจาก server แล้วดึงใหม่เป็นระยะ — ร้านแก้โฆษณาแล้วจอเปลี่ยนเอง
  const [liveAdSettings, setLiveAdSettings] = useState<CustomerDisplaySettings | null>(adSettings ?? null);
  const adSignatureRef = useRef(customerDisplaySettingsSignature(adSettings));
  // สื่อที่โหลดไม่ขึ้น — ซ่อนสไลด์นั้นแทนการโชว์ภาพแตก แล้วลองใหม่ตอนดึงค่ารอบถัดไป
  const [failedMediaUrls, setFailedMediaUrls] = useState<ReadonlySet<string>>(() => new Set());
  const reportedMediaUrlsRef = useRef<Set<string>>(new Set());
  const effectiveAdSettings = liveAdSettings ?? DEFAULT_CUSTOMER_DISPLAY_SETTINGS;
  const adSignature = useMemo(() => customerDisplaySettingsSignature(liveAdSettings), [liveAdSettings]);
  const adSlots = useMemo(
    () => resolveCustomerDisplayAdSlots(effectiveAdSettings, failedMediaUrls),
    [effectiveAdSettings, failedMediaUrls],
  );
  const showAdPanel = adSlots.length > 0;
  const fullscreenSlot = useMemo(
    () => resolveCustomerDisplayFullscreenSlides(effectiveAdSettings, failedMediaUrls),
    [effectiveAdSettings, failedMediaUrls],
  );
  // ไม่มีการทำรายการ 600 วิ → โฆษณาเต็มจอ; POS ขยับ/แตะจอ → กลับหน้ารายการทันที
  const [idleAdActive, setIdleAdActive] = useState(false);
  const [activityTick, setActivityTick] = useState(0);
  const activityKeyRef = useRef(customerDisplayActivityKey(null));
  const markActivity = useCallback(() => {
    setIdleAdActive(false);
    setActivityTick((tick) => tick + 1);
  }, []);
  // จอลูกค้าเปิดค้างทั้งวัน — กันเครื่องพักจอ (เครื่องที่ไม่รองรับจะข้ามเอง)
  useWakeLock(true);

  const handleMediaError = useCallback((slide: CustomerDisplayAdSlide) => {
    setFailedMediaUrls((current) => {
      if (current.has(slide.url)) return current;
      const next = new Set(current);
      next.add(slide.url);
      return next;
    });
    // แจ้งผู้ดูแลครั้งเดียวต่อไฟล์ต่อการเปิดจอ
    if (reportedMediaUrlsRef.current.has(slide.url)) return;
    reportedMediaUrlsRef.current.add(slide.url);
    source.reportMediaError?.(slide);
  }, [source]);

  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    const refresh = async (retryFailedMedia: boolean) => {
      if (disposed || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const settings = await source.loadSettings();
        if (disposed || settings === undefined) return;
        const signature = customerDisplaySettingsSignature(settings);
        const changed = signature !== adSignatureRef.current;
        // ลองโหลดสื่อที่เคยเสียอีกครั้งเมื่อร้านแก้โฆษณา หรือเน็ตเพิ่งกลับมา
        // (ไม่ล้างทุกรอบ — ไม่งั้นไฟล์ที่เสียถาวรจะโผล่ภาพแตกทุก 5 นาที)
        if (changed || retryFailedMedia) displayVideoCache().allowRetry();
        if (changed || retryFailedMedia) setFailedMediaUrls((current) => (current.size === 0 ? current : new Set()));
        // โฆษณาชุดใหม่ = แจ้งไฟล์เสียได้อีกครั้ง (ถ้ายังเสียอยู่ ผู้ดูแลต้องเห็น)
        if (changed) reportedMediaUrlsRef.current = new Set();
        if (!changed) return;
        adSignatureRef.current = signature;
        setLiveAdSettings(settings);
      } catch {
        // ออฟไลน์ — แสดงโฆษณาเดิมต่อ
      } finally {
        inFlight = false;
      }
    };
    const timer = window.setInterval(() => void refresh(false), CUSTOMER_DISPLAY_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh(false);
    };
    const onOnline = () => void refresh(true);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [source]);

  // ลบคลิปที่ร้านเลิกใช้แล้วออกจากเครื่องนี้ (คลิปที่ใช้อยู่โหลดเองตอนถึงคิวแรก)
  useEffect(() => {
    if (!liveAdSettings) return;
    const urls = [...liveAdSettings.topSlides, ...liveAdSettings.bottomSlides]
      .filter((slide) => slide.mediaType === "video" && isStoredDisplayVideo(slide.url))
      .map((slide) => slide.url);
    void displayVideoCache().prune(new Set(urls));
  }, [liveAdSettings]);

  useEffect(() => {
    return source.subscribe((data) => {
      if (!validateCustomerDisplayMessage(data)) return;
      const next = data;
      const transition = resolveCustomerDisplayPaymentTransition(pendingPaymentRef.current, next);
      pendingPaymentRef.current = transition.pendingPayment;
      setPendingPayment(transition.pendingPayment);
      if (transition.paidFlash) {
        setPaidFlash(transition.paidFlash);
      } else if (next.status === "checkout" || next.status === "scanning") {
        // ลูกค้าคนถัดไปเริ่มแล้ว — ปิดหน้าสำเร็จทันที
        setPaidFlash(null);
      }
      setSnapshot(next);
      const activityKey = customerDisplayActivityKey(next);
      if (activityKey !== activityKeyRef.current) {
        activityKeyRef.current = activityKey;
        markActivity();
      }
    });
  }, [markActivity, source]);

  // หน้า "ชำระเงินสำเร็จ" ปิดเองหลัง 5 วิ
  useEffect(() => {
    if (!paidFlash) return;
    const timer = window.setTimeout(() => setPaidFlash(null), CUSTOMER_DISPLAY_PAID_FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [paidFlash]);


  const items = snapshot?.items ?? [];
  // รายการยาวเกินกรอบ → เลื่อนให้เห็นรายการล่าสุดเสมอ (จอลูกค้าไม่มีคนเลื่อนเอง)
  const listRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [items.length, snapshot?.total]);
  // QR ยังโชว์ต่อแม้ POS ส่ง checkout ซ้ำโดยไม่มี QR (ยอดเท่าเดิม)
  const payment = snapshot?.status === "checkout" ? (snapshot.payment ?? pendingPayment ?? undefined) : undefined;
  const idleAdEligible = Boolean(fullscreenSlot) && !payment && !paidFlash && canEnterCustomerDisplayIdleAd(snapshot);
  const showIdleAd = idleAdActive && idleAdEligible;

  useEffect(() => {
    if (!idleAdEligible) return;
    const timer = window.setTimeout(() => setIdleAdActive(true), idleAdMs);
    return () => window.clearTimeout(timer);
  }, [idleAdEligible, activityTick, idleAdMs]);

  // ลูกค้า/พนักงานแตะจอระหว่างโฆษณาเต็มจอ = กลับหน้ารายการและเริ่มนับใหม่
  useEffect(() => {
    if (!showIdleAd) return;
    const onPointer = () => markActivity();
    window.addEventListener("pointerdown", onPointer);
    return () => window.removeEventListener("pointerdown", onPointer);
  }, [showIdleAd, markActivity]);
  const customer = snapshot?.customer ?? (snapshot?.customerName ? { name: snapshot.customerName } : undefined);
  const hasCustomerPoints = customer?.pointsEarned !== undefined || customer?.pointsBalance !== undefined;
  const statusText = useMemo(() => {
    switch (snapshot?.status) {
      case "checkout":
        return "ตรวจสอบยอดชำระ";
      case "paid":
        return "ชำระเงินแล้ว";
      case "scanning":
        return "กำลังสแกนสินค้า";
      default:
        return "พร้อมรับรายการ";
    }
  }, [snapshot?.status]);

  return (
    <main className="customer-display">
      <section className={`customer-display-layout ${showAdPanel ? "" : "customer-display-layout--no-ad"}`}>
        <div className="customer-display-main">
          <section className="customer-display-total" aria-live="polite">
            <div>
              <p>{statusText}</p>
              <h1>{money(snapshot?.total ?? 0)}</h1>
            </div>
            {customer ? (
              <aside className="customer-display-customer" aria-label="ข้อมูลลูกค้า">
                <span>ลูกค้า</span>
                {customer.name ? <strong>{customer.name}</strong> : null}
                {hasCustomerPoints ? (
                  <div className="customer-display-points">
                    {customer.pointsEarned !== undefined ? <b>ได้รับ +{points(customer.pointsEarned)}</b> : null}
                    {customer.pointsBalance !== undefined ? <b>คงเหลือ {points(customer.pointsBalance)}</b> : null}
                  </div>
                ) : null}
              </aside>
            ) : null}
          </section>

          <section ref={listRef} className="customer-display-list">
            {items.length === 0 ? <p className="customer-display-empty">ยังไม่มีสินค้า</p> : null}
            {items.map((item, index) => (
              <div className="customer-display-item" key={`${item.name}-${index}`}>
                <div>
                  <strong>{item.name}</strong>
                  {item.variantName ? <span>{item.variantName}</span> : null}
                  {item.options.length > 0 ? (
                    <ul className="customer-display-options" aria-label="ตัวเลือกสินค้า">
                      {item.options.map((option) => (
                        <li key={option}>{option}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <b>x{item.quantity}</b>
                <span>{money(item.totalPrice)}</span>
              </div>
            ))}
          </section>

          <footer className="customer-display-summary">
            <span>ยอดสินค้า {money(snapshot?.subtotal ?? 0)}</span>
            <span>ส่วนลด {money(snapshot?.discount ?? 0)}</span>
          </footer>
        </div>

        {showAdPanel ? (
          <aside
            className={`customer-display-ad-panel ${
              effectiveAdSettings.adLayout === "split" ? "customer-display-ad-split" : ""
            }`}
            aria-label="โฆษณา"
          >
            {adSlots.map((slot) => (
              <CustomerDisplayAdRotator
                // โฆษณาชุดใหม่ = เริ่มรอบสไลด์ใหม่จากสไลด์แรก
                key={`${slot.key}:${adSignature}`}
                slot={slot}
                intervalSeconds={effectiveAdSettings.slideIntervalSeconds}
                onMediaError={handleMediaError}
              />
            ))}
          </aside>
        ) : null}
      </section>

      {showIdleAd && fullscreenSlot ? (
        <section className="customer-display-idle-ad" aria-label="โฆษณาเต็มจอ">
          <CustomerDisplayAdRotator
            key={`idle:${adSignature}`}
            slot={fullscreenSlot}
            intervalSeconds={effectiveAdSettings.slideIntervalSeconds}
            onMediaError={handleMediaError}
          />
        </section>
      ) : null}

      {payment ? (
        <section
          className="customer-display-qr-layer"
          aria-label={payment.method === "truemoney" ? "QR ชำระเงิน" : "QR พร้อมเพย์ล็อกยอด"}
          role="dialog"
        >
          <div className="customer-display-qr-dialog">
            {payment.method === "truemoney" ? null : (
              <p className="customer-display-qr-kicker">QR พร้อมเพย์ล็อกยอด</p>
            )}
            {isCustomerDisplayQrImage(payment.imageUri) && !payment.promptPayPayload.trim() ? (
              <img src={payment.imageUri} alt="QR ชำระเงิน" width={280} height={280} />
            ) : (
              <QrCode value={payment.promptPayPayload} size={280} />
            )}
            <div>
              {payment.method === "truemoney" ? null : <span>ยอดที่ต้องจ่าย</span>}
              <strong>{money(payment.amount)}</strong>
            </div>
          </div>
        </section>
      ) : null}

      {paidFlash && !payment ? (
        <section className="customer-display-qr-layer" aria-label="ชำระเงินสำเร็จ" role="dialog" aria-live="assertive">
          <div className="customer-display-qr-dialog customer-display-paid-dialog">
            <div className="customer-display-paid-check" aria-hidden="true">
              <svg viewBox="0 0 52 52" width="96" height="96">
                <circle cx="26" cy="26" r="24" fill="none" strokeWidth="4" />
                <path d="M15 27l7 7 15-16" fill="none" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <p className="customer-display-paid-title">ชำระเงินสำเร็จ</p>
            <div>
              <span>ได้รับเงินแล้ว</span>
              <strong>{money(paidFlash.amount)}</strong>
            </div>
            {paidFlash.pointsEarned !== undefined ? (
              <p className="customer-display-paid-points">ได้รับแต้ม +{points(paidFlash.pointsEarned)}</p>
            ) : null}
            <p className="customer-display-paid-thanks">ขอบคุณที่ใช้บริการ</p>
            <div className="customer-display-paid-timer" aria-hidden="true">
              <i style={{ animationDuration: `${CUSTOMER_DISPLAY_PAID_FLASH_MS}ms` }} />
            </div>
          </div>
        </section>
      ) : null}

      <style jsx>{`
        .customer-display {
          /* จอลูกค้าห้ามเลื่อนทั้งหน้า: สูงเท่าจอพอดี รายการสินค้าเลื่อนในกรอบเอง (ยอดรวม/โฆษณาไม่หลุดจอ) */
          height: 100vh;
          height: 100dvh;
          overflow: hidden;
          box-sizing: border-box;
          background: var(--color-bg);
          color: var(--color-text-primary);
          padding: 24px;
        }
        .customer-display-layout {
          height: 100%;
          min-height: 0;
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(280px, 32vw);
          grid-template-rows: minmax(0, 1fr);
          gap: 24px;
        }
        .customer-display-layout--no-ad {
          grid-template-columns: 1fr;
        }
        .customer-display-main {
          min-height: 0;
          display: grid;
          grid-template-rows: auto minmax(0, 1fr) auto;
          gap: 24px;
        }
        .customer-display-total {
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: var(--radius-lg);
          box-shadow: var(--shadow-xs);
          display: flex;
          justify-content: space-between;
          gap: 20px;
          padding: 24px;
        }
        .customer-display-total p,
        .customer-display-total h1 {
          margin: 0;
        }
        .customer-display-total p {
          color: var(--color-brand);
          font-weight: 800;
          font-size: 22px;
        }
        .customer-display-total h1 {
          font-size: 72px;
          line-height: 1;
          margin-top: 10px;
        }
        .customer-display-customer {
          min-width: min(260px, 38%);
          border: 1px solid var(--color-border);
          border-radius: var(--radius-md);
          background: var(--color-bg);
          padding: 16px;
          text-align: right;
        }
        .customer-display-customer span {
          display: block;
          color: var(--color-text-secondary);
          font-size: 14px;
          font-weight: 700;
        }
        .customer-display-customer strong {
          display: block;
          margin-top: 4px;
          color: var(--color-success);
          font-size: 22px;
          overflow-wrap: anywhere;
        }
        .customer-display-customer small {
          display: block;
          margin-top: 2px;
          color: var(--color-text-secondary);
        }
        .customer-display-points {
          display: flex;
          flex-wrap: wrap;
          justify-content: flex-end;
          gap: 8px;
          margin-top: 12px;
        }
        .customer-display-points b {
          border: 1px solid var(--color-border);
          border-radius: 999px;
          background: var(--color-surface);
          color: var(--color-text-primary);
          font-size: 16px;
          padding: 5px 10px;
        }
        .customer-display-list {
          display: grid;
          align-content: start;
          gap: 14px;
          overflow: auto;
          background: var(--color-surface);
          border: 1px solid var(--color-border);
          border-radius: var(--radius-lg);
          box-shadow: var(--shadow-xs);
          padding: 20px;
        }
        .customer-display-item {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto auto;
          gap: 18px;
          align-items: center;
          border-bottom: 1px solid var(--color-border);
          padding-bottom: 14px;
          font-size: 24px;
        }
        .customer-display-item strong {
          display: block;
          overflow-wrap: anywhere;
        }
        .customer-display-item span,
        .customer-display-empty,
        .customer-display-summary {
          color: var(--color-text-secondary);
        }
        .customer-display-item div span {
          display: block;
          font-size: 18px;
          margin-top: 2px;
        }
        .customer-display-options {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          list-style: none;
          margin: 10px 0 0;
          padding: 0;
        }
        .customer-display-options li {
          border: 1px solid var(--color-border);
          border-radius: 999px;
          background: var(--color-bg);
          color: var(--color-text-secondary);
          font-size: 15px;
          line-height: 1.2;
          padding: 5px 9px;
        }
        .customer-display-summary {
          display: flex;
          justify-content: space-between;
          gap: 16px;
          font-size: 20px;
        }
        .customer-display-ad-panel {
          position: relative;
          overflow: hidden;
          display: grid;
          align-content: stretch;
          gap: 12px;
          min-height: 100%;
          border: 1px solid color-mix(in srgb, var(--color-brand) 40%, var(--color-border));
          border-radius: var(--radius-lg);
          background:
            linear-gradient(155deg, color-mix(in srgb, var(--color-brand) 72%, #0f172a) 0%, #1f2937 58%, #111827 100%);
          box-shadow: var(--shadow-xs);
          color: #ffffff;
          padding: 12px;
        }
        .customer-display-ad-split {
          grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
        }
        .customer-display :global(.customer-display-ad-slot) {
          position: relative;
          display: grid;
          align-content: end;
          min-height: 0;
          overflow: hidden;
          border-radius: calc(var(--radius-lg) - 6px);
          background:
            linear-gradient(155deg, color-mix(in srgb, var(--color-brand) 72%, #0f172a) 0%, #1f2937 58%, #111827 100%);
          padding: 24px;
        }
        .customer-display :global(.customer-display-ad-slot::before) {
          content: "";
          position: absolute;
          inset: 18px 18px auto auto;
          width: 90px;
          aspect-ratio: 1;
          border: 1px solid color-mix(in srgb, #ffffff 35%, transparent);
          border-radius: 50%;
        }
        .customer-display :global(.customer-display-ad-media) {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          background: #111827;
        }
        .customer-display :global(.customer-display-ad-media--cover) {
          object-fit: cover;
        }
        .customer-display :global(.customer-display-ad-media--contain) {
          object-fit: contain;
        }
        .customer-display :global(.customer-display-ad-content) {
          position: relative;
          z-index: 1;
          display: grid;
          gap: 12px;
        }
        .customer-display :global(.customer-display-ad-content--overlay) {
          border-radius: var(--radius-md);
          background: color-mix(in srgb, #000000 42%, transparent);
          padding: 14px;
          backdrop-filter: blur(4px);
        }
        .customer-display :global(.customer-display-ad-content span) {
          color: color-mix(in srgb, #ffffff 78%, var(--color-brand));
          font-size: 18px;
          font-weight: 800;
        }
        .customer-display :global(.customer-display-ad-content strong) {
          max-width: 12ch;
          font-size: 44px;
          line-height: 1.05;
        }
        .customer-display :global(.customer-display-ad-content p) {
          max-width: 28ch;
          margin: 0;
          color: color-mix(in srgb, #ffffff 82%, var(--color-brand));
          font-size: 20px;
        }
        .customer-display-idle-ad {
          position: fixed;
          inset: 0;
          z-index: 15;
          display: grid;
          background: #000000;
          animation: customer-display-idle-in 400ms ease-out;
        }
        .customer-display-idle-ad :global(.customer-display-ad-slot) {
          border-radius: 0;
          padding: 40px;
        }
        @keyframes customer-display-idle-in {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }
        .customer-display-qr-layer {
          position: fixed;
          inset: 0;
          z-index: 20;
          display: grid;
          place-items: center;
          background: color-mix(in srgb, var(--color-bg) 74%, transparent);
          padding: 28px;
        }
        .customer-display-qr-dialog {
          display: grid;
          justify-items: center;
          gap: 18px;
          width: min(420px, 100%);
          border: 1px solid var(--color-border);
          border-radius: var(--radius-lg);
          background: var(--color-surface);
          box-shadow: var(--shadow-lg);
          padding: 28px;
          text-align: center;
        }
        .customer-display-qr-kicker {
          margin: 0;
          color: var(--color-brand);
          font-size: 22px;
          font-weight: 800;
        }
        .customer-display-qr-dialog span {
          display: block;
          color: var(--color-text-secondary);
          font-size: 18px;
        }
        .customer-display-qr-dialog strong {
          display: block;
          margin-top: 4px;
          color: var(--color-text-primary);
          font-size: 48px;
          line-height: 1;
        }
        .customer-display-paid-dialog {
          gap: 14px;
          animation: customer-display-paid-pop 260ms ease-out;
        }
        .customer-display-paid-check svg {
          display: block;
          stroke: var(--color-success);
        }
        .customer-display-paid-check circle {
          fill: color-mix(in srgb, var(--color-success) 12%, transparent);
        }
        .customer-display-paid-title {
          margin: 0;
          color: var(--color-success);
          font-size: 30px;
          font-weight: 800;
        }
        .customer-display-paid-points {
          margin: 0;
          border-radius: 999px;
          background: color-mix(in srgb, var(--color-success) 12%, transparent);
          color: var(--color-success);
          font-size: 18px;
          font-weight: 700;
          padding: 6px 14px;
        }
        .customer-display-paid-thanks {
          margin: 0;
          color: var(--color-text-secondary);
          font-size: 18px;
        }
        .customer-display-paid-timer {
          width: 100%;
          height: 4px;
          overflow: hidden;
          border-radius: 999px;
          background: var(--color-border);
        }
        .customer-display-paid-timer i {
          display: block;
          height: 100%;
          background: var(--color-success);
          transform-origin: left center;
          animation-name: customer-display-paid-countdown;
          animation-timing-function: linear;
          animation-fill-mode: forwards;
        }
        /* ขยายอย่างเดียว ไม่ไล่ opacity — ถ้าเบราว์เซอร์จอลูกค้าหยุด animation กล่องยังมองเห็น */
        @keyframes customer-display-paid-pop {
          from {
            transform: scale(0.94);
          }
          to {
            transform: scale(1);
          }
        }
        @keyframes customer-display-paid-countdown {
          from {
            transform: scaleX(1);
          }
          to {
            transform: scaleX(0);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .customer-display-paid-dialog,
          .customer-display-paid-timer i {
            animation: none;
          }
        }
        @media (max-width: 960px) {
          .customer-display-layout {
            grid-template-columns: 1fr;
            grid-template-rows: minmax(0, 1fr) auto;
          }
          .customer-display-layout--no-ad {
            grid-template-rows: minmax(0, 1fr);
          }
          .customer-display-ad-panel {
            height: clamp(150px, 28dvh, 300px);
            min-height: 0;
          }
          /* จอแนวตั้ง: กรอบโฆษณากว้างแต่เตี้ย → วางสองช่องเคียงกัน + แสดงรูปทั้งภาพ (QR ในโฆษณาไม่ถูกตัด)
             ตั้งใจ override fit=cover ทุกกรณีบนจอ < 960px (cover ในกรอบเตี้ยจะตัดหัว/ท้ายโปสเตอร์) — แอปทำแบบเดียวกัน */
          .customer-display-ad-split {
            grid-template-rows: minmax(0, 1fr);
            grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          }
          .customer-display :global(.customer-display-ad-media) {
            object-fit: contain;
          }
          .customer-display :global(.customer-display-ad-content strong) {
            max-width: 18ch;
            font-size: 36px;
          }
        }
        @media (max-width: 720px) {
          .customer-display {
            padding: 20px;
          }
          .customer-display-main {
            gap: 14px;
          }
          .customer-display-layout {
            gap: 14px;
          }
          .customer-display-total {
            display: grid;
          }
          .customer-display-total h1 {
            font-size: 48px;
          }
          .customer-display-customer {
            min-width: 0;
            text-align: left;
          }
          .customer-display-points {
            justify-content: flex-start;
          }
          .customer-display-item {
            font-size: 20px;
            grid-template-columns: minmax(0, 1fr) auto;
          }
          .customer-display-item > span {
            grid-column: 1 / -1;
            justify-self: end;
          }
          .customer-display-ad-panel {
            padding: 10px;
          }
          .customer-display :global(.customer-display-ad-slot) {
            padding: 18px;
          }
          .customer-display-qr-dialog {
            padding: 22px;
          }
          .customer-display-qr-dialog strong {
            font-size: 38px;
          }
        }
        @media (max-height: 560px) and (orientation: landscape) {
          .customer-display {
            padding: 12px;
          }
          .customer-display-layout {
            grid-template-columns: minmax(0, 1fr) minmax(200px, 34vw);
            grid-template-rows: minmax(0, 1fr);
            gap: 12px;
          }
          .customer-display-layout--no-ad {
            grid-template-columns: 1fr;
          }
          .customer-display-ad-panel {
            height: auto;
          }
          /* คอลัมน์โฆษณาแคบด้านข้าง → ซ้อนบน-ล่างตามเดิม */
          .customer-display-ad-split {
            grid-template-columns: minmax(0, 1fr);
            grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
          }
          /* QR ล็อกยอด: วาง QR ซ้าย ยอดขวา และย่อ QR ตามความสูงจอ (ไม่ให้ยอดหลุดล่างจอ) */
          .customer-display-qr-layer {
            padding: 10px;
          }
          .customer-display-qr-dialog:not(.customer-display-paid-dialog) {
            width: auto;
            max-width: 100%;
            grid-template-columns: auto auto;
            align-items: center;
            column-gap: 24px;
            row-gap: 8px;
            padding: 14px 20px;
          }
          .customer-display-qr-kicker {
            grid-column: 1 / -1;
            font-size: 18px;
          }
          .customer-display-qr-dialog > :global(img) {
            width: min(280px, calc(100dvh - 110px));
            height: auto;
          }
          .customer-display-qr-dialog strong {
            font-size: 36px;
          }
          .customer-display-main {
            gap: 10px;
          }
          .customer-display-total {
            padding: 12px 16px;
          }
          .customer-display-total p {
            font-size: 16px;
          }
          .customer-display-total h1 {
            font-size: 40px;
            margin-top: 4px;
          }
          .customer-display-list {
            padding: 12px;
            gap: 10px;
          }
          .customer-display-item {
            font-size: 18px;
          }
        }
      `}</style>
    </main>
  );
}
