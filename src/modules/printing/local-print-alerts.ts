// แจ้งพิมพ์ไม่ออกในเครื่องทันที (แผน Print Hub Reduction v1 — R3e)
//
// เดิมร้านรู้ว่างานพิมพ์มีปัญหาผ่าน PrintQueueAlert ที่โพล /api/print/queue-health — ใช้ได้เฉพาะคิว Hub
// โหมดพิมพ์ตรงรู้ผลทันทีที่โปรแกรม StoreOS POS ตอบกลับ จึงเก็บงานที่ล้มไว้ในหน่วยความจำของหน้านี้
// แล้วให้การ์ดลอย (LocalPrintAlert) แสดงพร้อมปุ่ม "พิมพ์ใหม่" — ไม่มีการโพล ไม่มีคำขอไป server ตอนปกติ
//
// failed  = ยังไม่ได้ส่งอะไรไปที่เครื่องพิมพ์ → กดพิมพ์ใหม่ได้เลย
// unknown = อาจออกกระดาษไปแล้ว → ให้คนดูกระดาษก่อน ("ออกแล้ว" / "ยังไม่ออก พิมพ์ใหม่") ระบบไม่พิมพ์ซ้ำเอง

import type { DirectPrintOutcome } from "./launcher-direct-print";

export type LocalPrintAlertKind = "receipt" | "kitchen" | "table" | "other";

export interface LocalPrintAlert {
  readonly id: string;
  readonly kind: LocalPrintAlertKind;
  readonly label: string;
  readonly outcome: "failed" | "unknown";
  readonly error: string | null;
  readonly createdAt: number;
  readonly retrying: boolean;
  /** กดพิมพ์ใหม่ไปแล้วกี่ครั้ง (ยังไม่ออก) */
  readonly retryCount: number;
}

export interface PushLocalPrintAlertInput {
  readonly kind: LocalPrintAlertKind;
  readonly label?: string | null;
  readonly outcome: "failed" | "unknown";
  readonly error?: string | null;
  /** พิมพ์งานเดิมอีกครั้ง — ห้ามสร้างการแจ้งเตือนซ้อน (ผู้เรียกต้องปิด alert ของรอบลองใหม่เอง) */
  readonly retry: () => Promise<Pick<DirectPrintOutcome, "outcome" | "error">>;
}

/**
 * เก็บไม่เกินนี้ — งานเก่าสุดหลุดออกก่อน กันการ์ดยาวจนบังหน้าขาย
 * retries เก็บ closure ที่ถือไบต์งานพิมพ์ไว้ด้วย (ใบเสร็จรูปภาพราว 100 KB/ใบ) — เพิ่มค่านี้ต้องคิดเรื่องหน่วยความจำ
 */
export const LOCAL_PRINT_ALERT_LIMIT = 8;

const KIND_LABEL: Record<LocalPrintAlertKind, string> = {
  receipt: "ใบเสร็จ",
  kitchen: "ตั๋วครัว",
  table: "บิลโต๊ะ",
  other: "งานพิมพ์",
};

export function localPrintAlertKindLabel(kind: LocalPrintAlertKind): string {
  return KIND_LABEL[kind];
}

let alerts: readonly LocalPrintAlert[] = [];
const retries = new Map<string, PushLocalPrintAlertInput["retry"]>();
const listeners = new Set<() => void>();
let seq = 0;

function emit(next: readonly LocalPrintAlert[]) {
  alerts = next;
  for (const listener of listeners) listener();
}

export function subscribeLocalPrintAlerts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLocalPrintAlerts(): readonly LocalPrintAlert[] {
  return alerts;
}

const EMPTY: readonly LocalPrintAlert[] = [];
/** ฝั่ง server ไม่มีงานพิมพ์ — คืนค่าคงที่ให้ useSyncExternalStore */
export function getServerLocalPrintAlerts(): readonly LocalPrintAlert[] {
  return EMPTY;
}

/** ส่ง log แบบไม่รอผล — ล้มก็ไม่กระทบหน้าขาย (เกิดเฉพาะตอนพิมพ์ล้ม ไม่ใช่ทุกงาน) */
function logAlertEvent(event: "shown" | "retry" | "dismissed", alert: LocalPrintAlert, result?: string) {
  if (typeof fetch !== "function" || typeof window === "undefined") return;
  void fetch("/api/print/local-alert", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event,
      kind: alert.kind,
      outcome: alert.outcome,
      label: alert.label.slice(0, 80),
      error: alert.error?.slice(0, 200) ?? null,
      retryCount: alert.retryCount,
      ...(result ? { result } : {}),
    }),
    keepalive: true,
  }).catch(() => undefined);
}

export function pushLocalPrintAlert(input: PushLocalPrintAlertInput): string {
  // ฝั่ง server ไม่มีเครื่องพิมพ์ — ห้ามเขียน state ของ module ที่แชร์ข้ามทุกคำขอ
  if (typeof window === "undefined") return "";
  seq += 1;
  const id = `lpa-${Date.now().toString(36)}-${seq}`;
  const alert: LocalPrintAlert = {
    id,
    kind: input.kind,
    label: input.label?.trim() || KIND_LABEL[input.kind],
    outcome: input.outcome,
    error: input.error ?? null,
    createdAt: Date.now(),
    retrying: false,
    retryCount: 0,
  };
  retries.set(id, input.retry);
  const next = [...alerts, alert];
  while (next.length > LOCAL_PRINT_ALERT_LIMIT) {
    const dropped = next.shift();
    if (dropped) retries.delete(dropped.id);
  }
  emit(next);
  logAlertEvent("shown", alert);
  return id;
}

/** "ออกแล้ว" / ปิด — ไม่พิมพ์อะไร */
export function dismissLocalPrintAlert(id: string, reason: "confirmed" | "closed" = "closed"): void {
  const alert = alerts.find((item) => item.id === id);
  if (!alert) return;
  retries.delete(id);
  emit(alerts.filter((item) => item.id !== id));
  logAlertEvent("dismissed", alert, reason);
}

/**
 * กดพิมพ์ใหม่ — พิมพ์ออก = เอาการ์ดออก / ยังไม่ออก = คงการ์ดไว้พร้อมข้อความล่าสุด
 * กดซ้ำระหว่างกำลังพิมพ์ไม่มีผล (กันใบซ้ำจากการกดรัว)
 */
export async function retryLocalPrintAlert(id: string): Promise<"printed" | "failed" | "unknown" | "missing"> {
  const alert = alerts.find((item) => item.id === id);
  const retry = retries.get(id);
  if (!alert || !retry || alert.retrying) return "missing";
  emit(alerts.map((item) => (item.id === id ? { ...item, retrying: true } : item)));
  let result: Pick<DirectPrintOutcome, "outcome" | "error">;
  try {
    result = await retry();
  } catch (error) {
    result = { outcome: "failed", error: error instanceof Error ? error.message : "พิมพ์ไม่สำเร็จ" };
  }
  const current = alerts.find((item) => item.id === id);
  if (result.outcome === "printed") {
    retries.delete(id);
    emit(alerts.filter((item) => item.id !== id));
  } else if (current) {
    emit(
      alerts.map((item) =>
        item.id === id
          ? { ...item, retrying: false, outcome: result.outcome as "failed" | "unknown", error: result.error ?? null, retryCount: item.retryCount + 1 }
          : item,
      ),
    );
  }
  logAlertEvent("retry", { ...alert, retryCount: alert.retryCount + 1 }, result.outcome);
  return result.outcome;
}

/** เฉพาะเทสต์ */
export function __resetLocalPrintAlertsForTests(): void {
  alerts = [];
  retries.clear();
  listeners.clear();
  seq = 0;
}
