// ปลายทางพิมพ์ตรงของเครื่องพิมพ์หนึ่งเครื่อง (ใช้ได้ทั้ง client และ server)
// แผน Print Hub Reduction R3a: เพิ่ม USB ผ่านคิวเครื่องพิมพ์ของ Windows ในโปรแกรม StoreOS POS 1.3.0+
import type { Printer } from "@/modules/stores/types";

export interface DirectUsbTarget {
  /** ชื่อเครื่องพิมพ์ใน Windows ที่ร้านผูกไว้ — null = ตรวจจับเอง */
  readonly name: string | null;
  /** false = ร้านตั้งให้เลือกเอง ห้ามเดาเครื่อง (policy manual/confirm_multi) */
  readonly auto: boolean;
}

export type DirectPrintTarget =
  | { readonly kind: "ip"; readonly host: string; readonly port: number }
  | { readonly kind: "usb"; readonly usb: DirectUsbTarget };

type PrinterLike = Pick<Printer, "type" | "ipAddress" | "port" | "hubUsbEnabled" | "hubUsbName" | "hubUsbBindingPolicy">;

/** เครื่องพิมพ์ USB ที่เสียบกับพีซี Windows (ตั้งไว้ให้พิมพ์ผ่าน spooler — เดิมผ่าน Print Hub) */
export function isDirectUsbPrinter(printer: Partial<PrinterLike> | null | undefined): boolean {
  return Boolean(printer && printer.type === "usb" && printer.hubUsbEnabled === true);
}

export function directTargetForPrinter(printer: Partial<PrinterLike> | null | undefined): DirectPrintTarget | null {
  if (!printer) return null;
  if ((printer.type === "ip" || printer.type === "escpos") && printer.ipAddress) {
    return { kind: "ip", host: printer.ipAddress, port: printer.port ?? 9100 };
  }
  if (isDirectUsbPrinter(printer)) {
    return {
      kind: "usb",
      usb: {
        name: printer.hubUsbName?.trim() || null,
        auto: (printer.hubUsbBindingPolicy ?? "auto_single") === "auto_single",
      },
    };
  }
  return null;
}

/** เครื่องพิมพ์ที่ server ส่งให้จอพิมพ์ตรง (direct-claim / ครัวสำรอง / หน้าขายรวม) — IP หรือ USB อย่างใดอย่างหนึ่ง */
export interface DirectPrinterRef {
  readonly id: string;
  readonly host?: string;
  readonly port?: number;
  readonly usb?: DirectUsbTarget;
  /** R3d — ตั้งค่าต่อเครื่องพิมพ์ (มีเฉพาะเมื่อร้านตั้งไว้) */
  readonly feedLines?: number;
  readonly ticketCopies?: number;
}

export function toDirectPrinterRef(
  id: string,
  target: DirectPrintTarget,
  layout?: { feedLines?: number | null; ticketCopies?: number | null } | null,
): DirectPrinterRef {
  const base: DirectPrinterRef = target.kind === "usb" ? { id, usb: target.usb } : { id, host: target.host, port: target.port };
  const feedLines = layout?.feedLines ?? null;
  const ticketCopies = layout?.ticketCopies ?? null;
  return {
    ...base,
    ...(feedLines !== null && feedLines > 0 ? { feedLines } : {}),
    ...(ticketCopies !== null && ticketCopies > 1 ? { ticketCopies } : {}),
  };
}

/** แถว printers จากฐานข้อมูล (snake_case) → ปลายทางพิมพ์ตรง */
export function directTargetForPrinterRow(row: {
  type: string | null;
  ip_address?: string | null;
  port?: number | null;
  hub_usb_enabled?: boolean | null;
  hub_usb_name?: string | null;
  hub_usb_binding_policy?: string | null;
}): DirectPrintTarget | null {
  return directTargetForPrinter({
    type: row.type as Printer["type"],
    ipAddress: row.ip_address ?? undefined,
    port: row.port ?? undefined,
    hubUsbEnabled: row.hub_usb_enabled === true,
    hubUsbName: row.hub_usb_name ?? undefined,
    hubUsbBindingPolicy: (row.hub_usb_binding_policy ?? "auto_single") as Printer["hubUsbBindingPolicy"],
  });
}
