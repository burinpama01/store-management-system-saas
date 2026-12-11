"use client";

import { bytesToBase64 } from "./print-job-base64";
import { buildReceiptPrinterBytes } from "./receipt-printer-bytes";
import { isDirectPrintAvailable, isDirectUsbAvailable, printDirect, type DirectPrintOutcome } from "./launcher-direct-print";
import type { DirectPrinterRef } from "./direct-print-target";
import { prependKitchenBackupBanner, shouldUseKitchenFailover } from "./kitchen-failover";
import { pushLocalPrintAlert } from "./local-print-alerts";
import { applyTicketLayoutBase64 } from "./printer-layout";
import {
  buildStationTicketJobs,
  type StationRoutingItem,
  type StationRoutingStation,
  type StationTicketJob,
} from "./station-routing";

export interface StationPrintResult {
  /** ส่งเข้าคิวใหม่ (รวมงานเดิมที่ failed แล้วถูกส่งกลับเข้าคิว) — ยังไม่ใช่ "พิมพ์ออกแล้ว" */
  queued: number;
  /** พิมพ์ตรงจากโปรแกรม StoreOS POS สำเร็จแล้ว (ร้านโหมดพิมพ์ตรง) */
  printedDirect?: number;
  /** เครื่องพิมพ์ของสถานีไม่ตอบ — พิมพ์ที่เครื่องพิมพ์หลักแทนแล้ว (ครัวสำรอง R3b) ต้องบอกพนักงานให้ส่งตั๋วเข้าครัว */
  failoverStations?: string[];
  /**
   * ร้านโหมดพิมพ์ตรง แต่เครื่องนี้ไม่ใช่โปรแกรม StoreOS POS — เครื่องนี้พิมพ์เข้าเครื่องพิมพ์ IP ของสถานีไม่ได้
   * และโปรแกรมบนเครื่องอื่นไม่รู้จักออเดอร์ที่สั่งจากเครื่องนี้ ⇒ ตั๋วอาจไม่ออก ต้องเตือนพนักงาน
   * (ยกเว้นออเดอร์ QR ที่โปรแกรมเห็นเองผ่านตัวแจ้งเตือน) (Print Hub Reduction v1 — R2)
   */
  leftToLauncher?: number;
  /** จอ/ช่องทางอื่นส่งไปแล้ว และงานนั้นรอพิมพ์/กำลังพิมพ์/พิมพ์แล้ว */
  alreadyQueued: number;
  /** งานเดิมสถานะ unknown — ไม่รู้ว่าออกไหม ไม่ส่งซ้ำให้อัตโนมัติ ต้องตรวจที่เครื่อง */
  uncertain: Array<{ stationName: string }>;
  failed: Array<{ stationName: string; error: string }>;
}

interface EnqueueResponseBody {
  error?: string;
  jobStatus?: "pending" | "claimed" | "printed" | "failed" | "unknown";
  deduped?: boolean;
  requeued?: boolean;
  skipped?: string;
}

/**
 * Renders each station ticket to raster bytes in the browser and enqueues it to
 * that station's network printer via the Print Hub (`/api/print/enqueue`). The
 * Hub agent on the LAN claims the job and prints it, so multiple stations
 * (bar, hot kitchen, …) print to their own printers in parallel.
 *
 * ตั๋วที่มี sourceKey (ออเดอร์+สถานี) ถูก dedupe ฝั่ง server — เปิดกี่จอก็ออกใบเดียว
 * และ server เลือกเครื่องพิมพ์ของสถานีเอง (printerId ที่ส่งไปเป็นแค่ค่าอ้างอิง)
 */
interface DirectClaimBody {
  mode?: "hub" | "direct";
  claim?: "mine" | "taken" | "skip";
  status?: string;
  printer?: DirectPrinterRef;
  /** ครัวสำรอง (R3b) — มีเฉพาะเมื่อร้านเปิดและมีเครื่องหลักที่พิมพ์ตรงได้ (IP หรือ USB) */
  fallbackPrinter?: DirectPrinterRef;
  error?: string;
}

export const USB_NEEDS_UPDATE_MESSAGE = "เครื่องพิมพ์ USB ต้องใช้โปรแกรม StoreOS POS รุ่น 1.3.0 ขึ้นไป — อัปเดตโปรแกรมก่อน";

/** พิมพ์ไปที่เครื่องพิมพ์ที่ server ส่งมา — USB แต่โปรแกรมรุ่นเก่า = failed (ยังไม่ได้ส่ง ปล่อยการจองให้ลองใหม่ได้) */
async function printToRef(ref: DirectPrinterRef, ticketBase64: string, label: string): Promise<DirectPrintOutcome> {
  // R3d: บรรทัดว่าง/จำนวนสำเนาตามเครื่องพิมพ์ปลายทาง — ใส่ตรงนี้จุดเดียว (ตั๋วจริง/ครัวสำรอง/พิมพ์ใหม่จากการ์ด)
  const bytesBase64 = applyTicketLayoutBase64(ticketBase64, ref);
  if (ref.usb) {
    if (!(await isDirectUsbAvailable())) return { outcome: "failed", error: USB_NEEDS_UPDATE_MESSAGE, attempts: 0, elapsedMs: 0 };
    return printDirect({ printerId: ref.id, usb: ref.usb, bytesBase64, kind: "kitchen", label });
  }
  return printDirect({ printerId: ref.id, host: ref.host, port: ref.port, bytesBase64, kind: "kitchen", label });
}

/** ตั๋วที่พิมพ์ตรงได้ — ทั้งจาก StationTicketJob (หน้าขายหลัก) และไบต์ที่ server สร้าง (หน้าขายรวม) */
export interface DirectStationTicket {
  readonly sourceKey: string;
  readonly stationName: string;
  readonly label: string;
}

/**
 * ตั๋วครัวที่พิมพ์ไม่ออก → การ์ดแจ้งเตือนพร้อมปุ่มพิมพ์ใหม่ (R3e)
 *   failed  = การจองถูกปล่อยแล้ว → พิมพ์ใหม่ = จองใหม่ก่อน (จออื่นพิมพ์ไปแล้วก็ไม่ซ้ำ)
 *   unknown = การจองค้างไว้กันพิมพ์ซ้ำอัตโนมัติ → คนดูกระดาษแล้วกดเอง = ยิงเครื่องเดิมตรง ๆ แล้วแจ้ง server ไว้ใน log
 */
function alertStationTicket(job: DirectStationTicket, printJobBase64: string, attempt: StationAttempt): void {
  if (attempt.status !== "failed" && attempt.status !== "unknown") return;
  // พิมพ์ใหม่รอบก่อนได้ unknown → รอบถัดไป (คนยืนยันว่ายังไม่ออก) ต้องยิงเครื่องเดิมตรง ๆ ไม่จองใหม่
  let manual = attempt.status === "unknown" ? attempt.manual : undefined;
  pushLocalPrintAlert({
    kind: "kitchen",
    label: job.label,
    outcome: attempt.status,
    error: attempt.error ?? null,
    retry: async () => {
      if (manual) {
        const target = manual;
        const printed = await printToRef(target.ref, target.bytesBase64, `${job.label} (พิมพ์ใหม่)`);
        void fetch("/api/print/direct-result", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sourceKey: job.sourceKey, outcome: printed.outcome, error: printed.error, manualRetry: true }),
        }).catch(() => undefined);
        return printed;
      }
      const again = await printStationTicketDirect(job, printJobBase64, emptyStationResult());
      if (again === "hub") return { outcome: "failed" as const, error: "ร้านเปลี่ยนเป็นโหมด Print Hub — สั่งพิมพ์จากหน้าขายใหม่" };
      if (again.status === "taken") {
        // จออื่นพิมพ์ไปแล้ว = ไม่ต้องพิมพ์ซ้ำ / กำลังพิมพ์อยู่ = รอแล้วลองใหม่ / ไม่แน่ใจ = ให้ดูกระดาษ
        if (again.claimStatus === "printed") return { outcome: "printed" as const, error: null };
        if (again.claimStatus === "unknown") return { outcome: "unknown" as const, error: "อีกจอส่งตั๋วนี้ไปแล้วแต่ไม่รู้ผล — ดูที่ครัวก่อน" };
        return { outcome: "failed" as const, error: "อีกจอกำลังพิมพ์ตั๋วนี้อยู่ — รอสักครู่แล้วดูที่ครัว" };
      }
      if (again.status === "printed" || again.status === "skip") return { outcome: "printed" as const, error: null };
      if (again.status === "unknown") manual = again.manual;
      return { outcome: again.status, error: again.error ?? null };
    },
  });
}

function emptyStationResult(): StationPrintResult {
  return { queued: 0, alreadyQueued: 0, uncertain: [], failed: [] };
}

type StationAttempt =
  | { status: "printed" | "skip"; error?: undefined }
  | { status: "taken"; claimStatus?: string; error?: undefined }
  | { status: "failed"; error: string }
  | { status: "unknown"; error?: string | null; manual?: { ref: DirectPrinterRef; bytesBase64: string } };

/** จอง + พิมพ์ตั๋วครัว 1 ใบ แล้วเติมผลลง result — ไม่ออกขึ้นการ์ดพิมพ์ใหม่ (ปุ่มบนการ์ดเรียก printStationTicketDirect ตรง จึงไม่ซ้อนการ์ด) */
async function printStationTicketWithAlert(
  job: DirectStationTicket,
  printJobBase64: string,
  result: StationPrintResult,
): Promise<"done" | "hub"> {
  let attempt: StationAttempt | "hub";
  try {
    attempt = await printStationTicketDirect(job, printJobBase64, result);
  } catch (error) {
    // เน็ตหลุดตอนจอง — ยังไม่ได้ส่งอะไรไปที่เครื่องพิมพ์ ให้กดพิมพ์ใหม่ได้ (ผู้เรียกบันทึกลง failed เอง)
    alertStationTicket(job, printJobBase64, { status: "failed", error: error instanceof Error ? error.message : "จองตั๋วครัวไม่สำเร็จ" });
    throw error;
  }
  if (attempt === "hub") return "hub";
  alertStationTicket(job, printJobBase64, attempt);
  return "done";
}

/**
 * เฟส D3 — ร้านโหมดพิมพ์ตรง + เปิดในโปรแกรม StoreOS POS: จองตั๋วที่ server (กันซ้ำข้ามจอ) แล้วยิงตรงเข้า
 * เครื่องพิมพ์ของสถานี คืน null = ร้านยังโหมด hub (ให้ไปทางคิวเดิม)
 */
async function printStationTicketDirect(
  job: DirectStationTicket,
  printJobBase64: string,
  result: StationPrintResult,
): Promise<StationAttempt | "hub"> {
  const claimRes = await fetch("/api/print/direct-claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sourceKey: job.sourceKey }),
  });
  const claim = (await claimRes.json().catch(() => ({}))) as DirectClaimBody;
  if (claimRes.ok && claim.mode === "hub") return "hub";
  if (!claimRes.ok) {
    const error = claim.error ?? `HTTP ${claimRes.status}`;
    result.failed.push({ stationName: job.stationName, error });
    return { status: "failed", error };
  }
  if (claim.claim === "skip") return { status: "skip" };
  if (claim.claim === "taken") {
    // จออื่นได้ผล unknown ไว้ — จอนี้ไม่รู้ว่าเครื่องไหน ไม่ขึ้นการ์ด (จอที่พิมพ์ขึ้นของมันเองแล้ว)
    if (claim.status === "unknown") result.uncertain.push({ stationName: job.stationName });
    else result.alreadyQueued += 1;
    return { status: "taken", claimStatus: claim.status };
  }
  if (claim.claim !== "mine" || !claim.printer) {
    result.failed.push({ stationName: job.stationName, error: "จองตั๋วครัวไม่สำเร็จ" });
    return { status: "failed", error: "จองตั๋วครัวไม่สำเร็จ" };
  }
  let printed = await printToRef(claim.printer, printJobBase64, job.label);
  let lastRef = claim.printer;
  let lastBytes = printJobBase64;
  // ครัวสำรอง: เครื่องของสถานีเชื่อมต่อไม่ได้ (ยังไม่ได้ส่งอะไร) → เครื่องพิมพ์หลักแทน พร้อมป้าย KITCHEN BACKUP
  let failover = false;
  if (claim.fallbackPrinter && shouldUseKitchenFailover(printed.outcome, true)) {
    const primaryError = printed.error;
    lastRef = claim.fallbackPrinter;
    lastBytes = prependKitchenBackupBanner(printJobBase64);
    printed = await printToRef(lastRef, lastBytes, `${job.label} (สำรอง)`);
    failover = true;
    if (printed.outcome !== "printed") {
      printed = { ...printed, error: `เครื่องครัว: ${primaryError ?? "-"} · เครื่องสำรอง: ${printed.error ?? "-"}` };
    }
  }
  // รายงานผลให้ server — failed = ปล่อยการจองให้ลองใหม่ได้ / printed, unknown = กันพิมพ์ซ้ำ
  // ลองซ้ำ 3 ครั้ง: ถ้าไม่ถึงเลย การจองค้าง "claimed" แล้วอีก 2 นาทีจออื่นจองต่อได้ = เสี่ยงตั๋วซ้ำ
  let reported = false;
  for (let attempt = 0; attempt < 3 && !reported; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    reported = await fetch("/api/print/direct-result", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sourceKey: job.sourceKey, outcome: printed.outcome, error: printed.error, failover }),
    }).then((res) => res.ok, () => false);
  }
  if (!reported) console.warn("[direct-print] รายงานผลตั๋วครัวไม่ถึง server", job.sourceKey, printed.outcome);
  if (printed.outcome === "printed") {
    result.printedDirect = (result.printedDirect ?? 0) + 1;
    if (failover) result.failoverStations = [...(result.failoverStations ?? []), job.stationName];
    return { status: "printed" };
  }
  if (printed.outcome === "unknown") {
    result.uncertain.push({ stationName: job.stationName });
    return { status: "unknown", error: printed.error, manual: { ref: lastRef, bytesBase64: lastBytes } };
  }
  const error = printed.error ?? "พิมพ์ไม่สำเร็จ";
  result.failed.push({ stationName: job.stationName, error });
  return { status: "failed", error };
}

export async function enqueueStationTickets(jobs: StationTicketJob[]): Promise<StationPrintResult> {
  const result: StationPrintResult = { queued: 0, alreadyQueued: 0, uncertain: [], failed: [] };
  const direct = await isDirectPrintAvailable();
  for (const job of jobs) {
    try {
      const printJobBase64 = bytesToBase64(await buildReceiptPrinterBytes(job.receipt, job.receipt));
      if (
        direct &&
        job.sourceKey &&
        (await printStationTicketWithAlert(
          { sourceKey: job.sourceKey, stationName: job.stationName, label: `${job.stationName} ${job.receipt.orderNumber ?? ""}`.trim() },
          printJobBase64,
          result,
        )) === "done"
      )
        continue;
      const res = await fetch("/api/print/enqueue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ printerId: job.printerId, printJobBase64, sourceKey: job.sourceKey }),
      });
      const body = (await res.json().catch(() => ({}))) as EnqueueResponseBody & { printMode?: string };
      if (res.status === 409 && body.printMode === "direct") {
        // ทั้งร้านโหมดเดียวกัน — ตั๋วที่เหลือก็จะโดนปฏิเสธเหมือนกัน ไม่ต้องยิงต่อ
        result.leftToLauncher = (result.leftToLauncher ?? 0) + (jobs.length - jobs.indexOf(job));
        break;
      }
      if (!res.ok) {
        result.failed.push({ stationName: job.stationName, error: body.error ?? `HTTP ${res.status}` });
      } else if (body.deduped && body.jobStatus === "unknown") {
        result.uncertain.push({ stationName: job.stationName });
      } else if (body.deduped) {
        result.alreadyQueued += 1;
      } else {
        result.queued += 1;
      }
    } catch (e) {
      result.failed.push({
        stationName: job.stationName,
        error: e instanceof Error ? e.message : "ส่งตั๋วครัวไม่สำเร็จ",
      });
    }
  }
  return result;
}

/**
 * หน้าขายรวม (unified POS) โหมดพิมพ์ตรง: server สร้างไบต์ตั๋วต่อ (ออเดอร์, สถานี) มาให้ — เครื่องที่เปิดโปรแกรม
 * StoreOS POS จอง (กันซ้ำกับหน้าขายหลัก/จออื่นด้วยคีย์เดียวกัน) แล้วพิมพ์ตรง; เครื่องอื่น = leftToLauncher
 */
export async function printServerBuiltStationTickets(
  tickets: ReadonlyArray<DirectStationTicket & { readonly payloadB64: string }>,
): Promise<StationPrintResult> {
  const result: StationPrintResult = { queued: 0, alreadyQueued: 0, uncertain: [], failed: [] };
  if (tickets.length === 0) return result;
  if (!(await isDirectPrintAvailable())) {
    result.leftToLauncher = tickets.length;
    return result;
  }
  for (const ticket of tickets) {
    try {
      const outcome = await printStationTicketWithAlert(ticket, ticket.payloadB64, result);
      if (outcome === "hub") {
        // ร้านเพิ่งเปลี่ยนกลับเป็นโหมด hub ระหว่างทาง — ทั้งร้านโหมดเดียวกัน ตั๋วที่เหลือไม่ต้องถามซ้ำ
        for (const rest of tickets.slice(tickets.indexOf(ticket))) {
          result.failed.push({ stationName: rest.stationName, error: "ร้านเปลี่ยนเป็นโหมด Print Hub — สั่งพิมพ์ใหม่" });
        }
        break;
      }
    } catch (e) {
      result.failed.push({ stationName: ticket.stationName, error: e instanceof Error ? e.message : "พิมพ์ตั๋วครัวไม่สำเร็จ" });
    }
  }
  return result;
}

export interface DispatchOrderStationTicketsInput {
  orderId: string;
  orderNumber: string;
  tableNumber?: string;
  paperWidth: "58mm" | "80mm";
  items: StationRoutingItem[];
  stations: StationRoutingStation[];
}

/**
 * แตกออเดอร์ 1 รอบเป็นตั๋วต่อสถานีแล้วส่งเข้า Hub — ใช้ร่วมกันทุกช่องทาง
 * (QR เข้า, POS จ่ายทันที, POS ส่งเข้าครัว) คีย์ผูก orderId จึงไม่ซ้ำแม้หลายจอยิงพร้อมกัน
 * คืน null เมื่อไม่มีตั๋วให้พิมพ์ (ไม่มีสถานีที่ผูกเครื่องพิมพ์)
 */
export async function dispatchOrderStationTickets(
  input: DispatchOrderStationTicketsInput,
): Promise<(StationPrintResult & { unroutedItemCount: number }) | null> {
  const { jobs, unroutedItemCount } = buildStationTicketJobs({
    orderId: input.orderId,
    orderNumber: input.orderNumber,
    tableNumber: input.tableNumber,
    paperWidth: input.paperWidth,
    printedAt: new Date().toISOString(),
    items: input.items,
    stations: input.stations,
  });
  if (jobs.length === 0) return null;
  const res = await enqueueStationTickets(jobs);
  return { ...res, unroutedItemCount };
}

/** ข้อความสั้นสำหรับแถบสถานะ — บอกตามจริง: ส่งเข้าคิว ≠ พิมพ์ออก, unknown/ล้มเหลว ต้องแจ้ง */
export function describeStationPrintResult(res: StationPrintResult): string {
  const parts: string[] = [];
  if ((res.printedDirect ?? 0) > 0) parts.push(`พิมพ์ตั๋วครัวแล้ว ${res.printedDirect} สถานี`);
  if ((res.failoverStations ?? []).length > 0) {
    parts.push(`เครื่องพิมพ์ ${res.failoverStations!.join(", ")} ไม่ตอบ — ตั๋วออกที่เครื่องหน้าร้านแทน ส่งเข้าครัวด้วย`);
  }
  if (res.queued > 0) parts.push(`ส่งตั๋วครัวเข้าคิว ${res.queued} สถานี`);
  if (res.alreadyQueued > 0) {
    parts.push(res.queued > 0 ? `อีก ${res.alreadyQueued} สถานีจออื่นส่งแล้ว` : "ตั๋วครัวถูกส่งจากอีกจอแล้ว");
  }
  if (res.uncertain.length > 0) {
    parts.push(
      `ตั๋ว ${res.uncertain.map((u) => u.stationName).join(", ")} สถานะไม่แน่ชัด — ตรวจที่เครื่องพิมพ์/แถบคิวพิมพ์`,
    );
  }
  if ((res.leftToLauncher ?? 0) > 0) {
    parts.push(`ตั๋วครัว ${res.leftToLauncher} สถานียังไม่ได้พิมพ์จากเครื่องนี้ — ตรวจที่เครื่องที่เปิดโปรแกรม StoreOS POS`);
  }
  if (res.failed.length > 0) {
    parts.push(`ส่งตั๋วไม่สำเร็จ ${res.failed.length} สถานี (${res.failed.map((f) => f.stationName).join(", ")})`);
  }
  return parts.join(" · ");
}

/** ต้องให้พนักงานเห็นไหม (ล้มเหลว/ไม่แน่ชัด) — เส้นทางที่ไม่อยากรบกวนตอนสำเร็จใช้ตัวนี้ */
export function stationPrintNeedsAttention(res: StationPrintResult): boolean {
  return (
    res.failed.length > 0 ||
    res.uncertain.length > 0 ||
    (res.leftToLauncher ?? 0) > 0 ||
    (res.failoverStations ?? []).length > 0
  );
}
