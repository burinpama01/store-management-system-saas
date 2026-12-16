"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Printer } from "@/modules/stores/types";
import { useConfirm } from "@/shared/components/ui/useConfirm";
import { STATUS_LABEL, beamBillPending, canSwitchToDelivery, codRiderKey, nextStatuses, riderSettleMessage, undoStatus, type CodCollectMethod, type OnlineOrderStatus } from "@/modules/online-orders/core";
import { printKitchenForOrder, type StationPrinter } from "../../delivery/print-kitchen";
import { RiderPicker } from "./RiderPicker";
import { SwitchToDeliveryDialog } from "./SwitchToDeliveryDialog";
import { CodBeamQrPanel, CodCollectPicker, CodFailButton } from "./CodControls";
import {
  acceptOnlineOrderAction,
  switchOnlineOrderToDeliveryAction,
  checkCodQrAction,
  listOnlineOrdersAction,
  settleCodCashAction,
  settleRiderCodCashAction,
  startCodQrAction,
  updateOnlineOrderStatusAction,
  type OnlineOrderVM,
} from "./actions";

const baht = (n: number) => `฿${n.toLocaleString("th-TH", { maximumFractionDigits: 2 })}`;
const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }) : "-";

const COLOR: Partial<Record<OnlineOrderStatus, string>> = {
  paid: "bg-orange-100 text-orange-800",
  accepted: "bg-blue-100 text-blue-800",
  preparing: "bg-indigo-100 text-indigo-800",
  ready: "bg-green-100 text-green-800",
  out_for_delivery: "bg-green-100 text-green-800",
  completed: "bg-gray-100 text-gray-700",
  refund_pending: "bg-red-100 text-red-800",
  refunded: "bg-gray-100 text-gray-700",
};

const BUTTON_LABEL: Partial<Record<OnlineOrderStatus, string>> = {
  preparing: "กำลังทำ",
  ready: "พร้อมรับ",
  out_for_delivery: "ออกไปส่ง",
  completed: "สำเร็จ",
  refund_pending: "ยกเลิก (คืนเงิน)",
  refunded: "คืนเงินแล้ว",
};

export function OnlineOrdersBoard(props: {
  initialOrders: OnlineOrderVM[];
  canCancel: boolean;
  storeName: string;
  stationPrinters: StationPrinter[];
  paperWidth: "58mm" | "80mm";
  printers: Printer[];
  /** ผจก./เจ้าของ: เปลี่ยนรับที่ร้าน → ส่งถึงบ้าน */
  canSwitchFulfillment?: boolean;
}) {
  const [orders, setOrders] = useState(props.initialOrders);
  const [filter, setFilter] = useState<"active" | "done">("active");
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const { confirm, confirmDialog } = useConfirm();
  const router = useRouter();
  const [cancelling, setCancelling] = useState<{ id: string; reason: string } | null>(null);
  /** R2: ออเดอร์ที่กำลังเลือกคนส่ง */
  const [ridingFor, setRidingFor] = useState<OnlineOrderVM | null>(null);
  /** R3: ออเดอร์เก็บปลายทางที่กำลังเลือกวิธีรับเงิน */
  const [collectingFor, setCollectingFor] = useState<OnlineOrderVM | null>(null);
  /** R3b: QR Beam เก็บปลายทาง */
  const [beamFor, setBeamFor] = useState<OnlineOrderVM | null>(null);
  /** รับที่ร้าน → ส่งถึงบ้าน */
  const [switchingFor, setSwitchingFor] = useState<OnlineOrderVM | null>(null);

  const reload = useCallback(async () => {
    const res = await listOnlineOrdersAction();
    if (!res.error) setOrders(res.orders);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, 15000);
    return () => window.clearInterval(id);
  }, [reload]);

  // เงินสดเก็บปลายทางที่ยังไม่คืนร้าน = ยังต้องจัดการ (อยู่ในแท็บกำลังดำเนินการ)
  // จ่าย Beam แต่บิลยังไม่ปิด (แม้สถานะ "สำเร็จ") = ยังต้องจัดการ — ยอดขายยังไม่เข้า POS
  const isDone = (o: OnlineOrderVM) =>
    ["completed", "refunded", "delivery_failed"].includes(o.status) && !o.codCashPending && !beamBillPending(o);
  const active = orders.filter((o) => !isDone(o));
  const shown = filter === "active" ? active : orders.filter(isDone);
  const waiting = orders.filter((o) => o.status === "paid" || o.status === "cod_pending").length;

  const accept = (o: OnlineOrderVM) => {
    setBusyId(o.id);
    setMessage(null);
    startTransition(async () => {
      const res = await acceptOnlineOrderAction(o.id);
      if (!res.ok || !res.orderId) {
        setMessage(res.error ?? "รับออเดอร์ไม่สำเร็จ");
      } else {
        const printed = await printKitchenForOrder(res.orderId, {
          storeName: props.storeName,
          stationPrinters: props.stationPrinters,
          paperWidth: props.paperWidth,
          billNumber: res.orderNumber ?? o.orderCode,
          printers: props.printers,
          fulfillment: o.fulfillment,
        }).catch(() => "พิมพ์ตั๋วครัวไม่สำเร็จ");
        setMessage(`รับออเดอร์ ${o.orderCode} แล้ว · ${printed}`);
        // R1: รับแล้วเด้งเข้าตั๋วออนไลน์ในหน้าขาย (ค้างจนส่งเสร็จ)
        setBusyId(null);
        router.push(`/pos?online=${o.id}`);
        return;
      }
      setBusyId(null);
      await reload();
    });
  };

  // ปิดบิลที่ค้างของออเดอร์ที่เลยขั้นรับไปแล้ว — ไม่พิมพ์ตั๋วครัวซ้ำ ไม่เปลี่ยนสถานะ
  const closeBill = (o: OnlineOrderVM) => {
    setBusyId(o.id);
    setMessage(null);
    startTransition(async () => {
      const res = await acceptOnlineOrderAction(o.id);
      setMessage(res.ok ? `ปิดบิล ${o.orderCode} แล้ว — ยอดขายเข้า POS` : (res.error ?? "ปิดบิลไม่สำเร็จ"));
      setBusyId(null);
      await reload();
    });
  };

  const move = async (o: OnlineOrderVM, to: OnlineOrderStatus, reason?: string, riderUserId?: string, codMethod?: CodCollectMethod) => {
    if (to === "out_for_delivery" && o.fulfillment === "delivery" && !riderUserId) {
      setRidingFor(o);
      return;
    }
    if (to === "completed" && o.paymentMethod === "cod" && !codMethod) {
      setCollectingFor(o);
      return;
    }
    setRidingFor(null);
    setCollectingFor(null);
    if (to === "completed" && codMethod === "beam") {
      setBeamFor(o);
      return;
    }
    if (to === "refund_pending" && reason === undefined) {
      setCancelling({ id: o.id, reason: "ของหมด" });
      return;
    }
    if (
      to === "refunded" &&
      !(await confirm({ title: "ยืนยันคืนเงิน", message: `โอนคืน ${baht(o.total)} ให้ ${o.customerName} แล้วใช่ไหม?`, confirmLabel: "คืนเงินแล้ว", cancelLabel: "ยัง" }))
    ) {
      return;
    }
    setBusyId(o.id);
    setMessage(null);
    setCancelling(null);
    startTransition(async () => {
      const res = await updateOnlineOrderStatusAction(o.id, to, reason, riderUserId, codMethod);
      if (!res.ok || res.error) setMessage(res.error);
      setBusyId(null);
      await reload();
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setFilter("active")} className={filter === "active" ? "btn-primary" : "btn-secondary"}>
          กำลังดำเนินการ ({active.length})
        </button>
        <button type="button" onClick={() => setFilter("done")} className={filter === "done" ? "btn-primary" : "btn-secondary"}>
          เสร็จแล้ว
        </button>
        <button type="button" onClick={() => void reload()} className="btn-secondary">โหลดใหม่</button>
        {waiting > 0 && <span className="rounded-full bg-orange-600 px-3 py-1 text-sm font-semibold text-white">รอรับ {waiting}</span>}
      </div>
      {message && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{message}</p>}
      {shown.length === 0 && <div className="panel p-6 text-center text-sm text-[var(--muted)]">ยังไม่มีออเดอร์ออนไลน์</div>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((o) => (
          <article key={o.id} className="panel space-y-2 p-4 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-lg font-bold">{o.orderCode}</p>
                <p className="text-xs text-[var(--muted)]">
                  {o.fulfillment === "pickup" ? `รับที่ร้าน · นัด ${time(o.pickupAt)}` : `ส่งถึงบ้าน${o.distanceKm !== null ? ` · ${o.distanceKm.toFixed(1)} กม.` : ""}`} · จ่าย {time(o.paidAt)}
                </p>
              </div>
              <span className={`rounded-full px-2 py-1 text-xs ${COLOR[o.status] ?? ""}`}>{STATUS_LABEL[o.status]}</span>
            </div>
            <div>
              <p className="font-medium">
                {o.customerName} · <a href={`tel:${o.customerPhone}`} className="text-blue-700 underline">{o.customerPhone}</a>
              </p>
              {o.address && <p className="text-[var(--muted)]">{o.address}{o.addressNote ? ` (${o.addressNote})` : ""}</p>}
              {o.mapUrl && (
                <a href={o.mapUrl} target="_blank" rel="noreferrer" className="text-blue-700 underline">นำทาง (Google Maps)</a>
              )}
              {o.riderName && (
                <p className="text-sky-800">
                  🛵 คนส่ง: {o.riderName}
                  {o.riderPayAmount ? ` · รายได้พิเศษ ${baht(o.riderPayAmount)}` : ""}
                </p>
              )}
            </div>
            <ul className="divide-y rounded-lg border">
              {o.items.map((item, i) => (
                <li key={i} className="flex justify-between gap-2 px-2 py-1">
                  <span>
                    {item.quantity}× {item.name}
                    {item.detail && <span className="block text-xs text-[var(--muted)]">{item.detail}</span>}
                  </span>
                  <span>{baht(item.totalPrice)}</span>
                </li>
              ))}
            </ul>
            {o.note && <p className="rounded bg-yellow-50 px-2 py-1">📝 {o.note}</p>}
            {o.discount > 0 && (
              <p className="flex justify-between text-emerald-700">
                <span>คูปอง {o.couponCode ?? ""}</span>
                <span>−{baht(o.discount)}</span>
              </p>
            )}
            {o.deliveryDiscount > 0 && (
              <p className="flex justify-between text-emerald-700">
                <span>
                  {o.deliveryDiscount >= o.deliveryFee ? "ส่งฟรี" : "ลดค่าส่ง"} · คูปอง {o.couponCode ?? ""}
                </span>
                <span>−{baht(o.deliveryDiscount)}</span>
              </p>
            )}
            <p className="flex justify-between font-semibold">
              <span>รวม{o.deliveryFee > 0 ? ` (ค่าส่ง ${baht(o.deliveryFee)})` : ""}</span>
              <span>{baht(o.total)}</span>
            </p>
            {o.paymentMethod === "cod" && (
              <p className="rounded bg-amber-50 px-2 py-1 text-amber-900">
                {o.codCashPending
                  ? `💵 เงินสดค้างที่คนส่ง ${baht(o.codCashPending)} — ยังไม่เข้าลิ้นชัก`
                  : o.status === "completed"
                    ? `เก็บเงินปลายทางแล้ว (${o.codCollectedMethod === "bank_transfer" ? "โอน" : "เงินสด"})`
                    : o.status === "delivery_failed"
                      ? `ส่งไม่สำเร็จ: ${o.failureReason ?? "-"}`
                      : `💵 เก็บเงินปลายทาง ${baht(o.total)}`}
              </p>
            )}
            {beamBillPending(o) && o.status !== "accepted" && (
              <p className="rounded bg-red-50 px-2 py-1 text-xs text-red-700">⚠️ บิลยังไม่ปิด — ยอดขาย/เงิน Beam ยังไม่เข้า POS กด “ปิดบิลอีกครั้ง”</p>
            )}
            <div className="flex flex-wrap gap-2">
              {o.status === "paid" || o.status === "cod_pending" || (o.status === "accepted" && beamBillPending(o)) ? (
                <button type="button" disabled={busyId === o.id} onClick={() => accept(o)} className="btn-primary">
                  {busyId === o.id ? "กำลังรับ..." : o.status === "accepted" ? "ปิดบิลอีกครั้ง" : "รับออเดอร์"}
                </button>
              ) : null}
              {beamBillPending(o) && o.status !== "accepted" ? (
                <button type="button" disabled={busyId === o.id} onClick={() => closeBill(o)} className="btn-primary">
                  {busyId === o.id ? "กำลังปิดบิล..." : "ปิดบิลอีกครั้ง"}
                </button>
              ) : null}
              {o.codCashPending ? (
                <button
                  type="button"
                  disabled={busyId === o.id}
                  className="btn-primary"
                  onClick={() => {
                    setBusyId(o.id);
                    startTransition(async () => {
                      const res = await settleCodCashAction(o.id);
                      setMessage(res.ok ? `รับเงินสด ${o.orderCode} คืนแล้ว — ปิดบิลเข้าลิ้นชัก` : res.error);
                      setBusyId(null);
                      await reload();
                    });
                  }}
                >
                  รับเงินคืน {baht(o.codCashPending)}
                </button>
              ) : null}
              {(() => {
                // คนส่งคนเดียวกันค้างเงินสดหลายออเดอร์ → รับคืนทีเดียว (server หารายการเอง)
                if (!o.codCashPending) return null;
                const key = codRiderKey(o);
                const same = orders.filter((x) => x.codCashPending && codRiderKey(x) === key);
                // ปุ่มเดียวต่อคนส่ง — อยู่ที่การ์ดแรกของกลุ่ม
                if (same.length < 2 || same[0].id !== o.id) return null;
                const label = o.riderName?.trim() || "คนส่ง";
                return (
                  <button
                    type="button"
                    disabled={busyId !== null}
                    className="btn-secondary"
                    data-testid="cod-board-settle-rider-all"
                    onClick={() => {
                      setBusyId(o.id);
                      startTransition(async () => {
                        const res = await settleRiderCodCashAction(o.id);
                        setMessage(riderSettleMessage(res, label, baht).text);
                        setBusyId(null);
                        await reload();
                      });
                    }}
                  >
                    รับทั้งหมดของ {label} ({same.length} ออเดอร์ {baht(same.reduce((sum, x) => sum + (x.codCashPending ?? 0), 0))})
                  </button>
                );
              })()}
              {(beamBillPending(o) ? [] : nextStatuses(o.status, o.fulfillment, o.paymentMethod))
                .filter((to) => to !== "accepted" && to !== "delivery_failed")
                .filter((to) => props.canCancel || to !== "refund_pending")
                .map((to) => (
                  <button
                    key={to}
                    type="button"
                    disabled={busyId === o.id}
                    onClick={() => void move(o, to)}
                    className={to === "refund_pending" ? "btn-secondary text-red-700" : "btn-secondary"}
                  >
                    {BUTTON_LABEL[to] ?? STATUS_LABEL[to]}
                  </button>
                ))}
              {(() => {
                // กด "พร้อมรับ" เร็วไป → ย้อนกลับเป็น "กำลังทำ" (ไม่แตะเงิน/บิล)
                // บิล Beam ยังไม่ปิด = ห้ามขยับสถานะ (เหมือน POS) — เก็บปลายทางบิลเปิดค้างได้ตามปกติ
                const back = beamBillPending(o) ? null : undoStatus(o.status, o.fulfillment);
                return back ? (
                  <button type="button" disabled={busyId === o.id} onClick={() => void move(o, back)} className="btn-secondary">
                    ↩ ย้อนเป็น{STATUS_LABEL[back]}
                  </button>
                ) : null;
              })()}
              {props.canSwitchFulfillment && canSwitchToDelivery(o) && (
                <button type="button" disabled={busyId === o.id} onClick={() => setSwitchingFor(o)} className="btn-secondary">
                  🛵 เปลี่ยนเป็นส่งถึงบ้าน
                </button>
              )}
              {nextStatuses(o.status, o.fulfillment, o.paymentMethod).includes("delivery_failed") && (
                <CodFailButton
                  busy={busyId === o.id}
                  label={o.status === "cod_pending" ? "ปฏิเสธออเดอร์" : "ส่งไม่สำเร็จ"}
                  onConfirm={(reason) => void move(o, "delivery_failed", reason)}
                />
              )}
            </div>
            {cancelling?.id === o.id && (
              <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-2">
                <p className="text-red-800">ยกเลิก {o.orderCode} — ลูกค้าจ่ายแล้ว {baht(o.total)} ร้านต้องโอนคืนเอง</p>
                <input
                  className="input w-full"
                  maxLength={200}
                  value={cancelling.reason}
                  onChange={(e) => setCancelling({ id: o.id, reason: e.target.value })}
                  placeholder="เหตุผล"
                  aria-label="เหตุผลที่ยกเลิก"
                />
                <div className="flex gap-2">
                  <button type="button" className="btn-secondary text-red-700" onClick={() => void move(o, "refund_pending", cancelling.reason)}>
                    ยืนยันยกเลิก
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setCancelling(null)}>
                    ไม่ยกเลิก
                  </button>
                </div>
              </div>
            )}
          </article>
        ))}
      </div>
      {confirmDialog}
      {beamFor && (
        <CodBeamQrPanel
          orderCode={beamFor.orderCode}
          total={beamFor.total}
          start={() => startCodQrAction(beamFor.id)}
          check={(gw) => checkCodQrAction(beamFor.id, gw)}
          onDone={() => {
            setMessage(`ได้รับเงิน Beam ${beamFor.orderCode} แล้ว — ปิดบิลและส่งสำเร็จ`);
            setBeamFor(null);
            void reload();
          }}
          onClose={() => setBeamFor(null)}
        />
      )}
      {collectingFor && (
        <CodCollectPicker
          orderCode={collectingFor.orderCode}
          total={collectingFor.total}
          busy={busyId === collectingFor.id}
          onPick={(method) => void move(collectingFor, "completed", undefined, undefined, method)}
          onClose={() => setCollectingFor(null)}
        />
      )}
      {switchingFor && (
        <SwitchToDeliveryDialog
          orderCode={switchingFor.orderCode}
          customerName={switchingFor.customerName}
          customerPhone={switchingFor.customerPhone}
          statusIsReady={switchingFor.status === "ready"}
          busy={busyId === switchingFor.id}
          onClose={() => setSwitchingFor(null)}
          onSubmit={(input) => {
            const o = switchingFor;
            setBusyId(o.id);
            setMessage(null);
            startTransition(async () => {
              const res = await switchOnlineOrderToDeliveryAction(o.id, input);
              setBusyId(null);
              if (res.ok) {
                setSwitchingFor(null);
                // คนส่งกดรับได้หลังร้านรับออเดอร์เท่านั้น (จ่ายแล้ว = เห็นแบบรอร้าน, เก็บปลายทางรอรับ = ยังไม่เห็น)
                const ready = o.status === "accepted" || o.status === "preparing" || o.status === "ready";
                setMessage(
                  `${o.orderCode} เปลี่ยนเป็นส่งถึงบ้านแล้ว — ${ready ? "คนส่งกดรับงานได้ในหน้าคนส่ง" : "กด “รับออเดอร์” ก่อน คนส่งจึงรับงานได้"}`,
                );
              } else {
                setMessage(res.error ?? "เปลี่ยนไม่สำเร็จ");
              }
              await reload();
            });
          }}
        />
      )}
      {ridingFor && (
        <RiderPicker
          orderCode={ridingFor.orderCode}
          subtotal={ridingFor.subtotal}
          deliveryFee={ridingFor.deliveryFee}
          busy={busyId === ridingFor.id}
          onPick={(riderUserId) => void move(ridingFor, "out_for_delivery", undefined, riderUserId)}
          onClose={() => setRidingFor(null)}
        />
      )}
    </div>
  );
}
