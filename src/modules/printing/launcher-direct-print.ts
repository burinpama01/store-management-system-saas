// พิมพ์ตรงผ่าน StoreOS POS Launcher (แผน POS Launcher Direct IP Printing v2 — เฟส D1)
//
// ต้องตรงกับ windows/StoreOS.Printing/PosBridgeProtocol.cs (ช่อง "storeos.pos")
// หน้าเดียวกันเปิดได้ทั้งในเบราว์เซอร์ / iPad / Launcher เดิม / POS Launcher:
//   * ไม่มี chrome.webview หรือไม่ตอบ hello ภายใน 1.5 วิ → ไม่ใช่ POS Launcher → ใช้ทางเดิม (Print Hub)
//   * ตอบ hello พร้อม capability "print.direct" → ส่งไบต์ใบเสร็จให้โปรแกรมยิง TCP เข้าเครื่องพิมพ์เอง
//     ไม่ผ่านคิวบนคลาวด์ (ตัดเวลารอคิว + ดาวน์โหลดงาน + แจ้งผลกลับ)

import type { Printer } from "@/modules/stores/types";
import type { DirectPrintTarget, DirectUsbTarget } from "./direct-print-target";
import { pushLocalPrintAlert, type LocalPrintAlertKind } from "./local-print-alerts";

export const POS_CHANNEL = "storeos.pos";
export const DIRECT_PRINT_CAPABILITY = "print.direct";
/** โปรแกรม 1.3.0+ พิมพ์ USB ผ่านคิวเครื่องพิมพ์ของ Windows ได้ (R3a) */
export const USB_PRINT_CAPABILITY = "print.usb";
/** โปรแกรมเล่นเสียงยาวเอง (ไฟล์ ~29 วิของ JDC) — ออเดอร์ออนไลน์ + QR (เจ้าของกำหนด 2026-12-19) */
export const LONG_ALERT_CAPABILITY = "alert.long";
/** ส่ง start ซ้ำทุกเท่านี้ระหว่างที่ยังมีผู้ถือเสียง — โปรแกรมหยุดเองถ้าเงียบเกิน 60 วิ (หน้าเว็บค้าง/ปิด) */
export const LONG_ALERT_HEARTBEAT_MS = 20_000;
export const POS_HELLO_TIMEOUT_MS = 1500;
/** โปรแกรมลองใหม่เองได้สูงสุด 3 ครั้ง (2+5 วิ) + ส่ง 30 วิ — รอเกินนี้ถือว่าไม่แน่ใจ */
export const DIRECT_PRINT_RESULT_TIMEOUT_MS = 60_000;

export type DirectPrintKind = "receipt" | "kitchen" | "test" | "table" | "other";

export interface DirectPrintOutcome {
  /** printed | failed (ยังไม่ได้ส่งอะไร กดซ้ำได้) | unknown (ส่งไปบางส่วน อาจออกกระดาษแล้ว) */
  readonly outcome: "printed" | "failed" | "unknown";
  readonly error: string | null;
  readonly attempts: number;
  readonly elapsedMs: number;
}

export interface DirectPrintRequest {
  readonly printerId?: string | null;
  /** IP เครื่องพิมพ์ — ไม่ใช้เมื่อส่ง usb */
  readonly host?: string | null;
  readonly port?: number | null;
  /** พิมพ์ USB ผ่านคิวเครื่องพิมพ์ของ Windows แทน TCP */
  readonly usb?: DirectUsbTarget | null;
  readonly bytesBase64: string;
  readonly kind: DirectPrintKind;
  readonly label?: string | null;
  /**
   * ใบเสร็จ/บิลโต๊ะที่พิมพ์ไม่ออกจะขึ้นการ์ดแจ้งเตือนพร้อมปุ่มพิมพ์ใหม่ให้เอง (R3e) — false = ผู้เรียกจัดการเอง
   * (ตั๋วครัวต้องจองใหม่ก่อนพิมพ์ซ้ำ จึงแจ้งเตือนเองใน station-print-client)
   */
  readonly alertOnFail?: boolean;
}

interface WebViewLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
}

type Pending = (message: Record<string, unknown>) => void;

let webview: WebViewLike | null | undefined;
let helloPromise: Promise<readonly string[] | null> | null = null;
/** hello ไม่มีคำตอบ (เช่นโปรแกรมยังโหลดไม่เสร็จตอนเปิดเครื่อง) — ถามใหม่ได้หลังเวลานี้ ไม่ต้องรีเฟรชหน้า */
let helloFailedAt = 0;
export const POS_HELLO_RETRY_MS = 10_000;
const pending = new Map<string, Pending>();
let listening = false;

function detectWebView(): WebViewLike | null {
  if (typeof window === "undefined") return null;
  const candidate = (window as unknown as { chrome?: { webview?: unknown } }).chrome?.webview as
    | Partial<WebViewLike>
    | undefined;
  if (!candidate || typeof candidate.postMessage !== "function" || typeof candidate.addEventListener !== "function") {
    return null;
  }
  return candidate as WebViewLike;
}

function getWebView(): WebViewLike | null {
  if (webview === undefined) webview = detectWebView();
  if (webview && !listening) {
    listening = true;
    webview.addEventListener("message", (event) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      const message = data as Record<string, unknown>;
      if (message.channel !== POS_CHANNEL) return;
      const key =
        message.type === "hello"
          ? "hello"
          : typeof message.jobId === "string"
            ? `job:${message.jobId}`
            : typeof message.requestId === "string"
              ? `req:${message.requestId}`
              : null;
      if (!key) return;
      const resolve = pending.get(key);
      if (resolve) {
        pending.delete(key);
        resolve(message);
      }
    });
  }
  return webview;
}

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `j${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function waitFor(key: string, timeoutMs: number): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(key);
      resolve(null);
    }, timeoutMs);
    pending.set(key, (message) => {
      clearTimeout(timer);
      resolve(message);
    });
  });
}

/** capability ของ POS Launcher (null = ไม่ได้เปิดใน POS Launcher) — ถามครั้งเดียวต่อหน้า */
export function getPosLauncherCapabilities(): Promise<readonly string[] | null> {
  if (helloPromise && !(helloFailedAt && Date.now() - helloFailedAt >= POS_HELLO_RETRY_MS)) return helloPromise;
  helloFailedAt = 0;
  const view = getWebView();
  if (!view) {
    helloPromise = Promise.resolve(null);
    return helloPromise;
  }
  helloPromise = (async () => {
    const reply = waitFor("hello", POS_HELLO_TIMEOUT_MS);
    try {
      view.postMessage({ channel: POS_CHANNEL, type: "hello.request" });
    } catch {
      return null;
    }
    const message = await reply;
    if (!message) {
      helloFailedAt = Date.now();
      return null;
    }
    return Array.isArray(message.capabilities)
      ? message.capabilities.filter((c): c is string => typeof c === "string").slice(0, 20)
      : [];
  })();
  return helloPromise;
}

export async function isDirectPrintAvailable(): Promise<boolean> {
  const capabilities = await getPosLauncherCapabilities();
  return Boolean(capabilities?.includes(DIRECT_PRINT_CAPABILITY));
}

export async function isDirectUsbAvailable(): Promise<boolean> {
  const capabilities = await getPosLauncherCapabilities();
  return Boolean(capabilities?.includes(USB_PRINT_CAPABILITY));
}

/** โปรแกรมบนเครื่องนี้พิมพ์ปลายทางนี้ได้ไหม (USB ต้องโปรแกรม 1.3.0+) */
export async function isDirectTargetAvailable(target: DirectPrintTarget | null | undefined): Promise<boolean> {
  if (!target) return false;
  return target.kind === "usb" ? isDirectUsbAvailable() : isDirectPrintAvailable();
}

/** แปลงปลายทางเป็นฟิลด์ของคำขอพิมพ์ */
export function directRequestTarget(target: DirectPrintTarget): Pick<DirectPrintRequest, "host" | "port" | "usb"> {
  return target.kind === "usb" ? { usb: target.usb } : { host: target.host, port: target.port };
}

export interface LauncherUsbPrinter {
  readonly name: string;
  readonly port: string;
  readonly offline: boolean;
  readonly candidate: boolean;
}

/** รายชื่อเครื่องพิมพ์ใน Windows ของเครื่องนี้ (null = ไม่ใช่โปรแกรม 1.3.0+) — ใช้ในหน้าตั้งค่า */
export async function listLauncherUsbPrinters(): Promise<{ printers: LauncherUsbPrinter[]; auto: string | null } | null> {
  if (!(await isDirectUsbAvailable())) return null;
  const view = getWebView();
  if (!view) return null;
  const requestId = newId().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60);
  const reply = waitFor(`req:${requestId}`, 10_000);
  try {
    view.postMessage({ channel: POS_CHANNEL, type: "printers.usb", requestId });
  } catch {
    pending.delete(`req:${requestId}`);
    return null;
  }
  const message = await reply;
  if (!message || !Array.isArray(message.printers)) return null;
  const printers = message.printers
    .filter((p): p is Record<string, unknown> => Boolean(p) && typeof p === "object" && typeof (p as Record<string, unknown>).name === "string")
    .slice(0, 50)
    .map((p) => ({
      name: String(p.name).slice(0, 128),
      port: typeof p.port === "string" ? p.port.slice(0, 64) : "",
      offline: p.offline === true,
      candidate: p.candidate === true,
    }));
  return { printers, auto: typeof message.auto === "string" ? message.auto : null };
}

/** เครื่องพิมพ์ที่พิมพ์ตรงได้ = เครื่องพิมพ์ IP/WiFi ที่ตั้ง IP ไว้ */
export function isDirectPrintablePrinter(printer: Pick<Printer, "type" | "ipAddress"> | null | undefined): boolean {
  return Boolean(printer && (printer.type === "ip" || printer.type === "escpos") && printer.ipAddress);
}

/** อ่านผลจากโปรแกรม — ข้อมูลเท่านั้น รูปทรงผิด = ไม่แน่ใจ */
export function parseDirectPrintResult(message: Record<string, unknown> | null): DirectPrintOutcome {
  if (!message) {
    // ไม่รู้ว่าโปรแกรมส่งไปถึงไหนแล้ว (อาจปิด/รีสตาร์ตกลางทาง) — คงเป็น unknown กันใบซ้ำ
    // แต่บอกวิธีเช็กให้ชัด: ดูกระดาษ หรือแท็บเครื่องพิมพ์ในโปรแกรมที่มีประวัติทุกงาน
    return {
      outcome: "unknown",
      error: "ไม่ได้รับผลจาก POS Launcher — ดูกระดาษหรือประวัติในแท็บเครื่องพิมพ์ก่อนกดพิมพ์ซ้ำ",
      attempts: 0,
      elapsedMs: 0,
    };
  }
  const outcome = message.outcome === "printed" || message.outcome === "failed" ? message.outcome : "unknown";
  return {
    outcome,
    error: typeof message.error === "string" ? message.error : outcome === "printed" ? null : "พิมพ์ไม่สำเร็จ",
    attempts: typeof message.attempts === "number" ? message.attempts : 0,
    elapsedMs: typeof message.elapsedMs === "number" ? message.elapsedMs : 0,
  };
}

/** งานที่แจ้งเตือนพร้อมปุ่มพิมพ์ใหม่ให้เองเมื่อพิมพ์ไม่ออก — ทดสอบพิมพ์/ตั๋วครัวไม่นับ */
const AUTO_ALERT_KINDS: Partial<Record<DirectPrintKind, LocalPrintAlertKind>> = {
  receipt: "receipt",
  table: "table",
  other: "other",
};

export async function printDirect(request: DirectPrintRequest): Promise<DirectPrintOutcome> {
  const result = await sendDirectPrint(request);
  const alertKind = AUTO_ALERT_KINDS[request.kind];
  // ไม่ได้เปิดในโปรแกรมเลย (ไม่มี webview) = ผู้เรียกใช้ผิดทาง ไม่ใช่เครื่องพิมพ์มีปัญหา
  if (result.outcome !== "printed" && alertKind && request.alertOnFail !== false && getWebView()) {
    pushLocalPrintAlert({
      kind: alertKind,
      label: request.label,
      outcome: result.outcome,
      error: result.error,
      retry: () => sendDirectPrint(request),
    });
  }
  return result;
}

async function sendDirectPrint(request: DirectPrintRequest): Promise<DirectPrintOutcome> {
  const view = getWebView();
  if (!view) return { outcome: "failed", error: "ไม่ได้เปิดใน StoreOS POS Launcher", attempts: 0, elapsedMs: 0 };
  const jobId = newId();
  const reply = waitFor(`job:${jobId}`, DIRECT_PRINT_RESULT_TIMEOUT_MS);
  try {
    view.postMessage({
      channel: POS_CHANNEL,
      type: "print.job",
      jobId,
      printerId: request.printerId ?? null,
      ...(request.usb
        ? { target: "usb", usbName: request.usb.name, usbAuto: request.usb.auto }
        : { host: request.host ?? "", port: request.port ?? 9100 }),
      bytesBase64: request.bytesBase64,
      kind: request.kind,
      label: request.label ? request.label.slice(0, 80) : null,
    });
  } catch {
    pending.delete(`job:${jobId}`);
    return { outcome: "failed", error: "ส่งงานให้ POS Launcher ไม่สำเร็จ", attempts: 0, elapsedMs: 0 };
  }
  return parseDirectPrintResult(await reply);
}

/** โยน error ภาษาไทยตามผล — ไม่ส่งต่อเข้า Hub เพราะ "unknown" อาจออกกระดาษไปแล้ว (กันใบซ้ำ) */
export function assertDirectPrinted(result: DirectPrintOutcome): void {
  if (result.outcome === "printed") return;
  if (result.outcome === "unknown") {
    // attempts 0 = ไม่ได้ผลกลับเลย ข้อความอธิบายในตัวแล้ว / >0 = ส่งไปบางส่วนแล้วหลุด
    throw new DirectPrintFailedError(
      "unknown",
      result.attempts === 0
        ? (result.error ?? "ไม่ได้รับผลการพิมพ์")
        : `${result.error ?? "ส่งไม่ครบ"} — อาจพิมพ์ออกไปแล้วบางส่วน ตรวจกระดาษก่อนกดพิมพ์ซ้ำ`,
    );
  }
  throw new DirectPrintFailedError("failed", result.error ?? "พิมพ์ไม่สำเร็จ");
}

/**
 * พิมพ์ตรงจากโปรแกรม StoreOS POS ไม่ออก — การ์ดแจ้งเตือนพร้อมปุ่มพิมพ์ใหม่ขึ้นแล้ว (R3e)
 * ผู้เรียกต้องไม่ส่งต่อไปช่องทางอื่น (หน้าพิมพ์ของเบราว์เซอร์/Bluetooth): "unknown" อาจออกกระดาษไปแล้ว = ใบซ้ำ
 * และ "failed" ในโปรแกรม = หน้าพิมพ์เบราว์เซอร์เด้งกลางหน้าขาย ทั้งที่กดพิมพ์ใหม่ที่การ์ดได้
 */
export class DirectPrintFailedError extends Error {
  readonly outcome: "failed" | "unknown";
  constructor(outcome: "failed" | "unknown", message: string) {
    super(message);
    this.name = "DirectPrintFailedError";
    this.outcome = outcome;
  }
}

export function isDirectPrintFailedError(error: unknown): error is DirectPrintFailedError {
  return error instanceof Error && error.name === "DirectPrintFailedError";
}

export const DIRECT_PRINT_SEE_ALERT_MESSAGE = "พิมพ์ไม่ออก — ดูการ์ดมุมล่างซ้ายแล้วกดพิมพ์ใหม่";

/** ข้อความสั้นใต้ปุ่มพิมพ์: พิมพ์ตรงไม่ออก = ชี้ไปที่การ์ด (มีปุ่มพิมพ์ใหม่แล้ว) ไม่ทวนรายละเอียดซ้ำสองที่ */
export function describePrintError(error: unknown, fallback: string): string {
  if (isDirectPrintFailedError(error)) return DIRECT_PRINT_SEE_ALERT_MESSAGE;
  return error instanceof Error ? error.message : fallback;
}

/** เฉพาะเทสต์ */
export function __resetPosLauncherForTests(): void {
  webview = undefined;
  helloPromise = null;
  helloFailedAt = 0;
  pending.clear();
  listening = false;
  longAlertHolders.clear();
  if (longAlertHeartbeat !== undefined) clearInterval(longAlertHeartbeat);
  longAlertHeartbeat = undefined;
}

// หลายจุดในหน้าเดียวกันอาจต้องการเสียงพร้อมกัน (ตั๋วออนไลน์ใน POS, dialog QR, toast แจ้งเตือน)
// แต่โปรแกรมมีตัวเล่นตัวเดียว → นับผู้ถือ: start เมื่อมีคนแรก, stop เมื่อคนสุดท้ายปล่อย (ไม่ให้จุดหนึ่งปิดเสียงของอีกจุด)
const longAlertHolders = new Set<symbol>();
let longAlertHeartbeat: ReturnType<typeof setInterval> | undefined;

function postLongAlert(type: "alert.long.start" | "alert.long.stop"): void {
  try {
    getWebView()?.postMessage({ channel: POS_CHANNEL, type });
  } catch {
    /* โปรแกรมปิดไปแล้ว — โปรแกรมหยุดเสียงเองเมื่อไม่มี heartbeat */
  }
}

/**
 * ขอให้โปรแกรม StoreOS POS เล่นเสียงยาว (วนจนกว่าจะปล่อยครบทุกจุด) — คืนฟังก์ชันปล่อย
 * คืน null ถ้าไม่ได้เปิดในโปรแกรมที่รองรับ (เบราว์เซอร์ / iPad / Launcher เดิม / โปรแกรมรุ่นเก่า)
 * → ผู้เรียกเล่นเสียงของหน้าเว็บเองตามเดิม
 */
export async function holdPosLongAlert(): Promise<(() => void) | null> {
  const capabilities = await getPosLauncherCapabilities();
  if (!capabilities?.includes(LONG_ALERT_CAPABILITY) || !getWebView()) return null;
  const token = Symbol("long-alert");
  longAlertHolders.add(token);
  postLongAlert("alert.long.start");
  longAlertHeartbeat ??= setInterval(() => postLongAlert("alert.long.start"), LONG_ALERT_HEARTBEAT_MS);
  return () => {
    if (!longAlertHolders.delete(token) || longAlertHolders.size > 0) return;
    if (longAlertHeartbeat !== undefined) clearInterval(longAlertHeartbeat);
    longAlertHeartbeat = undefined;
    postLongAlert("alert.long.stop");
  };
}
