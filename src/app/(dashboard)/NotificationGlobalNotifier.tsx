"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { requestPosLeave } from "@/shared/pos/leave-pos";
import { getSupabaseBrowserClient } from "@/server/integrations/supabase/client";
import { managedRealtimeSubscription } from "@/shared/realtime/realtime-client";
import {
  alertPatternForTypes,
  ensureAudioUnlocked,
  ORDER_ALERT_TYPES,
  playAlertOrSpeak,
  usePosLongAlert,
  useRepeatingAlert,
} from "@/shared/notifications/alert-sound";
import { usesLongAlert } from "@/shared/notifications/long-alert-types";
import { primeVoices } from "@/shared/notifications/announce";
import { toastAnnouncement } from "@/shared/notifications/announcement-text";
import { metaFor } from "./notifications/NotificationCenter";
import {
  listNewNotificationsAction,
  type NewNotificationItem,
} from "./notifications/actions";
import { onlineOrderIdFromMetadata } from "@/modules/notifications/online-order-link";
import { ONLINE_ORDER_AWAITING_EVENT, ONLINE_ORDER_REFRESH_EVENT } from "@/app/pos/online-order-events";
import {
  dropAlertsNotAwaiting,
  dropResolvedOnlineAlerts,
  trackedOnlineOrderIds,
  type AwaitingOnlineSnapshot,
} from "@/shared/notifications/online-order-alert";
import type { Database } from "@/server/integrations/supabase/database.types";

type NotificationRow = Database["public"]["Tables"]["notifications"]["Row"];

/** ประเภทที่มี dialog + เสียงของตัวเองอยู่แล้ว (QrOrderGlobalNotifier) — ข้ามเมื่อ realtime ทำงาน */
// ชนิดที่มี dialog + เสียงซ้ำของตัวเอง (QrOrderGlobalNotifier / DeliveryGlobalNotifier)
const QR_DIALOG_TYPES = new Set(["new_qr_order", "new_buffet_order", "new_delivery_order"]);

const POLL_INTERVAL_MS = 25_000;
/** รวม UPDATE หลายแถวที่มาติดกัน (เช่น กด "รับทราบทั้งหมด") เป็นการเช็กครั้งเดียว */
const RESOLVE_CHECK_DELAY_MS = 300;
const TOAST_TTL_MS = 10_000;
const MAX_TOASTS = 4;

interface Toast extends NewNotificationItem {
  shownAt: number;
}

interface Props {
  storeId: string;
  /** stores.notification_voice_enabled — อ่านออกเสียงแทน beep */
  voiceEnabled?: boolean;
}

/**
 * ตัวเด้งแจ้งเตือนกลางของแดชบอร์ด: toast + เสียง + สั่น เมื่อมีการแจ้งเตือนใหม่
 * (เรียกพนักงาน, ชำระเงิน, สต็อก ฯลฯ) — ฟัง realtime และ **มี polling fallback**
 * เผื่อ realtime ใช้ไม่ได้ (เน็ตร้านบล็อก WebSocket ฯลฯ) จะเด้งช้าสุด ~25 วินาที
 */
export function NotificationGlobalNotifier({ storeId, voiceEnabled = false }: Props) {
  const router = useRouter();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seenIds = useRef(new Set<string>());
  // สนใจเฉพาะแจ้งเตือนที่เกิดหลังเปิดหน้า — ของเก่าดูได้ที่ /notifications
  const mountedAtIso = useRef(new Date().toISOString());

  // ref: ค่าจาก props ไม่ควรทำให้ pushToasts (และ subscription ที่ผูกกับมัน) สร้างใหม่
  const voiceEnabledRef = useRef(voiceEnabled);
  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);

  const pushToasts = useCallback((items: NewNotificationItem[], source: "realtime" | "poll") => {
    const fresh = items.filter((item) => {
      if (seenIds.current.has(item.id)) return false;
      if (item.createdAt < mountedAtIso.current) return false;
      // ออร์เดอร์ QR/บุฟเฟต์มี dialog + เสียงซ้ำของตัวเองเมื่อ realtime ทำงาน —
      // แต่ถ้ามาจาก polling แปลว่า realtime ล่ม ให้เด้งที่นี่แทน
      if (source === "realtime" && QR_DIALOG_TYPES.has(item.type)) {
        seenIds.current.add(item.id);
        return false;
      }
      return true;
    });
    if (fresh.length === 0) return;
    for (const item of fresh) seenIds.current.add(item.id);
    // ตั๋วออนไลน์ใน POS โหลดใหม่ทันที (ไม่ต้องรอรอบ polling ของมัน)
    if (fresh.some((item) => item.type === "new_online_order")) {
      window.dispatchEvent(new Event(ONLINE_ORDER_REFRESH_EVENT));
    }
    setToasts((prev) => [...prev, ...fresh.map((item) => ({ ...item, shownAt: Date.now() }))].slice(-MAX_TOASTS));
    // ออเดอร์ใหม่ดังซ้ำผ่าน useRepeatingAlert ด้านล่างจนกว่าจะปิด toast — ไม่ต้องเล่นซ้อนตรงนี้
    if (fresh.some((item) => ORDER_ALERT_TYPES.has(item.type))) return;
    playAlertOrSpeak(
      alertPatternForTypes(fresh.map((item) => item.type)),
      toastAnnouncement(metaFor(fresh[0].type).label, fresh.length),
      voiceEnabledRef.current,
    );
    try {
      navigator.vibrate?.([150, 80, 150]);
    } catch {
      /* บางเบราว์เซอร์ไม่รองรับ */
    }
  }, []);

  // ref: รอบถามอ่านเตือนที่ค้างล่าสุดได้โดยไม่ต้องตั้ง interval/subscription ใหม่
  const toastsRef = useRef<Toast[]>([]);
  useEffect(() => {
    toastsRef.current = toasts;
  }, [toasts]);

  // ถามแจ้งเตือนใหม่ + ออเดอร์ออนไลน์ที่ยังร้องอยู่ถูกรับ/ยกเลิกแล้วหรือยัง (คำขอเดียวกัน)
  // เน็ตหลุด/ถามไม่สำเร็จ = ไม่แตะเตือนที่ค้าง ร้องต่อ
  const poll = useCallback(async () => {
    const res = await listNewNotificationsAction(trackedOnlineOrderIds(toastsRef.current)).catch(() => null);
    if (!res || res.error) return;
    if (res.resolvedOnlineOrderIds.length > 0) {
      setToasts((prev) => dropResolvedOnlineAlerts(prev, res.resolvedOnlineOrderIds));
    }
    pushToasts(res.notifications, "poll");
  }, [pushToasts]);

  // หน้า POS ถามรายการรอรับทุก 15 วิอยู่แล้ว — ใช้ผลนั้นหยุดเสียงด้วย ไม่ต้องรอรอบ 25 วิ
  useEffect(() => {
    const onAwaiting = (event: Event) => {
      const snapshot = (event as CustomEvent<AwaitingOnlineSnapshot>).detail;
      setToasts((prev) => dropAlertsNotAwaiting(prev, snapshot));
    };
    window.addEventListener(ONLINE_ORDER_AWAITING_EVENT, onAwaiting);
    return () => window.removeEventListener(ONLINE_ORDER_AWAITING_EVENT, onAwaiting);
  }, []);

  // ปลดล็อกเสียงตั้งแต่ mount (ดังได้หลัง user แตะหน้าจอครั้งแรก)
  useEffect(() => {
    ensureAudioUnlocked();
    primeVoices();
  }, []);

  // Realtime: เด้งทันทีเมื่อ dispatcher บันทึกแจ้งเตือนใหม่
  useEffect(() => {
    const client = getSupabaseBrowserClient();
    let checkTimer: number | undefined;
    const unsubscribe = managedRealtimeSubscription<NotificationRow>({
      client,
      table: "notifications",
      filter: `store_id=eq.${storeId}`,
      onEvent: (payload) => {
        if (!payload.new) return;
        const row = payload.new;
        // แจ้งเตือนออเดอร์ออนไลน์ถูกปิด = อาจมีเครื่องอื่นรับแล้ว → เช็กสถานะจริงทันที
        // (ไม่เชื่อ UPDATE ตรง ๆ: กด "รับทราบ" ในศูนย์แจ้งเตือนไม่ใช่การรับออเดอร์ ต้องร้องต่อ)
        if (payload.eventType === "UPDATE" && row.type === "new_online_order" && row.status === "acknowledged") {
          window.clearTimeout(checkTimer);
          checkTimer = window.setTimeout(() => {
            window.dispatchEvent(new Event(ONLINE_ORDER_REFRESH_EVENT));
            if (trackedOnlineOrderIds(toastsRef.current).length > 0) void poll();
          }, RESOLVE_CHECK_DELAY_MS);
          return;
        }
        if (payload.eventType !== "INSERT") return;
        pushToasts(
          [{
            id: row.id,
            type: row.type,
            title: row.title,
            message: row.message,
            createdAt: row.created_at,
            onlineOrderId: onlineOrderIdFromMetadata(row.metadata),
          }],
          "realtime",
        );
      },
    });
    return () => {
      window.clearTimeout(checkTimer);
      unsubscribe();
    };
  }, [storeId, pushToasts, poll]);

  // Polling fallback: realtime ล่มก็ยังเด้ง (ช้าสุด ~25s)
  useEffect(() => {
    const id = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [poll]);

  // ออเดอร์ใหม่ที่เด้งทาง polling (realtime ล่ม) ต้องดังวนเหมือน dialog จนกว่าจะมีคนกดปิด/กดดู
  // ไม่งั้นดังครั้งเดียวแล้วเงียบ พนักงานพลาดออเดอร์ได้
  // ออเดอร์ออนไลน์/QR ในโปรแกรม StoreOS POS (Windows): โปรแกรมเล่นเสียงยาวของ JDC เอง — หน้าเว็บไม่ดังซ้อน
  const longAlertMode = usePosLongAlert(toasts.some((toast) => usesLongAlert(toast.type)));
  const orderToast = toasts.find(
    (toast) => ORDER_ALERT_TYPES.has(toast.type) && (!usesLongAlert(toast.type) || longAlertMode === "web"),
  );
  useRepeatingAlert(Boolean(orderToast), "order", {
    announcement: orderToast ? toastAnnouncement(metaFor(orderToast.type).label, 1) : null,
    voiceEnabledByStore: voiceEnabled,
  });

  // Auto-dismiss toast ที่ค้างเกินอายุ (ยกเว้นออเดอร์ใหม่ — ค้างจนกว่าจะปิดเอง หรือออเดอร์ออนไลน์ถูกรับ/ยกเลิกแล้ว)
  useEffect(() => {
    if (toasts.length === 0) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setToasts((prev) =>
        prev.filter((toast) => ORDER_ALERT_TYPES.has(toast.type) || now - toast.shownAt < TOAST_TTL_MS),
      );
    }, 1_000);
    return () => window.clearInterval(id);
  }, [toasts.length]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-16 right-3 z-50 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-2">
      {toasts.map((toast) => {
        const meta = metaFor(toast.type);
        return (
          <div
            key={toast.id}
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-gray-200 bg-white p-3 shadow-lg"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gray-50 text-lg">
              {meta.emoji}
            </span>
            <button
              className="min-w-0 flex-1 text-left"
              onClick={async () => {
                // ออเดอร์ออนไลน์ → เปิดตั๋วนั้นใน POS (R1) · อื่น ๆ → หน้าแจ้งเตือนเหมือนเดิม
                const onlineHref =
                  toast.type === "new_online_order" && toast.onlineOrderId ? `/pos?online=${toast.onlineOrderId}` : null;
                if (!onlineHref && !(await requestPosLeave())) return;
                setToasts([]);
                router.push(onlineHref ?? "/notifications");
              }}
            >
              <p className="truncate text-sm font-bold text-gray-900">
                {toast.title ?? meta.label}
              </p>
              <p className="line-clamp-2 text-xs text-gray-600">{toast.message}</p>
            </button>
            <button
              aria-label="ปิดแจ้งเตือน"
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              className="shrink-0 px-1 text-gray-300 hover:text-gray-500"
            >
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}
