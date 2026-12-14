"use client";

import { useSyncExternalStore } from "react";
import {
  dismissLocalPrintAlert,
  getLocalPrintAlerts,
  getServerLocalPrintAlerts,
  localPrintAlertKindLabel,
  retryLocalPrintAlert,
  subscribeLocalPrintAlerts,
  type LocalPrintAlert as LocalPrintAlertItem,
} from "./local-print-alerts";

/**
 * การ์ด "พิมพ์ไม่ออก" ในเครื่อง (แผน Print Hub Reduction v1 — R3e) — แทน PrintQueueAlert ของร้านโหมดพิมพ์ตรง
 *
 * ไม่โพลอะไรเลย: ขึ้นทันทีที่โปรแกรม StoreOS POS ตอบว่าพิมพ์ไม่ออก
 *   ยังไม่ได้ส่ง (failed)   → ปุ่ม "พิมพ์ใหม่" อันเดียว
 *   ไม่แน่ใจ (unknown)      → ให้ดูกระดาษก่อน: "ออกแล้ว" / "ยังไม่ออก พิมพ์ใหม่" — ระบบไม่พิมพ์ซ้ำเองเพื่อไม่ให้ได้ใบซ้ำ
 *
 * การ์ดลอยมุมล่างซ้าย (fixed) ไม่แทรก layout เพราะหน้าขายต้องไม่เลื่อนทั้งหน้า
 */
export function LocalPrintAlert() {
  const alerts = useSyncExternalStore(subscribeLocalPrintAlerts, getLocalPrintAlerts, getServerLocalPrintAlerts);
  if (alerts.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[60] w-[min(92vw,22rem)] rounded-[var(--radius-md)] border border-red-300 bg-red-50 p-3 shadow-lg"
    >
      <p className="text-sm font-semibold text-red-900">🖨️ พิมพ์ไม่ออก ({alerts.length})</p>
      <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">
        {alerts.map((alert) => (
          <AlertRow key={alert.id} alert={alert} />
        ))}
      </ul>
    </div>
  );
}

function AlertRow({ alert }: { alert: LocalPrintAlertItem }) {
  const unknown = alert.outcome === "unknown";
  const time = new Date(alert.createdAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
  const title = alert.label === localPrintAlertKindLabel(alert.kind) ? alert.label : `${localPrintAlertKindLabel(alert.kind)} ${alert.label}`;

  return (
    <li className="rounded-[var(--radius-md)] border border-red-200 bg-white px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-semibold text-[var(--ink)]">{title}</p>
        {!unknown && (
          <button
            type="button"
            disabled={alert.retrying}
            onClick={() => dismissLocalPrintAlert(alert.id, "closed")}
            aria-label="ปิดการแจ้งเตือนนี้"
            className="min-h-8 min-w-8 shrink-0 rounded text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-40"
          >
            ✕
          </button>
        )}
      </div>
      <p className="text-[11px] text-[var(--muted)]">
        {time}
        {alert.retryCount > 0 ? ` · กดพิมพ์ใหม่แล้ว ${alert.retryCount} ครั้ง` : ""}
      </p>
      <p className="mt-1 text-[11px] text-red-800">
        {unknown
          ? "ส่งไปแล้วแต่ไม่รู้ว่าออกไหม — ดูที่เครื่องพิมพ์ก่อน"
          : "ยังไม่ได้ส่งไปที่เครื่องพิมพ์ — ตรวจสาย/ไฟ/กระดาษ แล้วกดพิมพ์ใหม่"}
        {alert.error ? ` (${alert.error})` : ""}
      </p>
      <div className="mt-2 flex gap-2">
        {unknown && (
          <button
            type="button"
            disabled={alert.retrying}
            onClick={() => dismissLocalPrintAlert(alert.id, "confirmed")}
            className="btn-secondary min-h-11 flex-1 px-2 text-xs disabled:opacity-40"
          >
            ออกแล้ว
          </button>
        )}
        <button
          type="button"
          disabled={alert.retrying}
          onClick={() => void retryLocalPrintAlert(alert.id)}
          className="btn-primary min-h-11 flex-1 px-2 text-xs disabled:opacity-40"
        >
          {alert.retrying ? "กำลังพิมพ์…" : unknown ? "ยังไม่ออก พิมพ์ใหม่" : "พิมพ์ใหม่"}
        </button>
      </div>
    </li>
  );
}
