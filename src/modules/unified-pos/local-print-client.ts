"use client";

// หน้าขายรวม (unified POS) ร้านโหมดพิมพ์ตรง — พิมพ์ไบต์ที่ server สร้างจากเครื่องนี้ (แผน Print Hub Reduction v1 — R3)
// เปิดในโปรแกรม StoreOS POS → ยิงตรงเข้าเครื่องพิมพ์ IP / เครื่องอื่น → บอกตามจริงว่าเครื่องนี้พิมพ์ไม่ได้

import { isDirectPrintAvailable, printDirect } from "@/modules/printing/launcher-direct-print";
import {
  describeStationPrintResult,
  printServerBuiltStationTickets,
  stationPrintNeedsAttention,
} from "@/modules/printing/station-print-client";
import type { UnifiedLocalPrint } from "./print-intent";

export interface UnifiedLocalPrintOutcome {
  readonly message: string | null;
  readonly needsAttention: boolean;
}

export async function printUnifiedLocal(localPrint: UnifiedLocalPrint, label: string): Promise<UnifiedLocalPrintOutcome> {
  const parts: string[] = [];
  let needsAttention = false;
  const direct = await isDirectPrintAvailable();

  if (localPrint.receipt) {
    if (!direct) {
      parts.push("ใบเสร็จยังไม่ได้พิมพ์ — เครื่องนี้ไม่ใช่โปรแกรม StoreOS POS (พิมพ์จากหน้าขายหลักหรือเครื่องแคชเชียร์)");
      needsAttention = true;
    } else {
      const printed = await printDirect({
        printerId: localPrint.receipt.printer.id,
        host: localPrint.receipt.printer.host,
        port: localPrint.receipt.printer.port,
        bytesBase64: localPrint.receipt.payloadB64,
        kind: "receipt",
        label,
      });
      if (printed.outcome === "printed") parts.push("พิมพ์ใบเสร็จแล้ว");
      else {
        needsAttention = true;
        parts.push(
          printed.outcome === "unknown"
            ? "ใบเสร็จส่งไปแล้วแต่ไม่รู้ผล — ดูที่เครื่องพิมพ์ก่อนพิมพ์ซ้ำ"
            : `พิมพ์ใบเสร็จไม่สำเร็จ: ${printed.error ?? "เชื่อมต่อเครื่องพิมพ์ไม่ได้"}`,
        );
      }
    }
  }

  if (localPrint.stations.length > 0) {
    const res = await printServerBuiltStationTickets(localPrint.stations);
    const text = describeStationPrintResult(res);
    if (text) parts.push(text);
    if (stationPrintNeedsAttention(res)) needsAttention = true;
  }

  return { message: parts.length > 0 ? parts.join(" · ") : null, needsAttention };
}
