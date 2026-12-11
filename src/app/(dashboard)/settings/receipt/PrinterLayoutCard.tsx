"use client";

import { useActionState } from "react";
import type { Printer } from "@/modules/stores/types";
import { MAX_FEED_LINES, MAX_TICKET_COPIES } from "@/modules/printing/printer-layout";
import { savePrinterLayoutAction } from "./actions";

type State = { error: string | null; saved?: boolean };
const INITIAL: State = { error: null };

/**
 * การ์ด "ปรับการพิมพ์ต่อเครื่อง" (แผน Print Hub Reduction v1 — R3d)
 * บรรทัดว่างก่อนตัด: บางรุ่นตัดชิดบรรทัดสุดท้ายจนข้อความขาด / จำนวนสำเนาตั๋วครัว: ครัวที่ต้องการใบติดจาน + ใบเก็บ
 */
export function PrinterLayoutCard({ printers, canEdit }: { printers: Printer[]; canEdit: boolean }) {
  if (printers.length === 0) return null;
  return (
    <section className="card mb-4">
      <h2 className="text-base font-bold text-gray-900">ปรับการพิมพ์ต่อเครื่อง</h2>
      <p className="mt-1 text-sm text-gray-600">
        ใช้ตอนพิมพ์ตรงจากโปรแกรม StoreOS POS และเครื่องที่เชื่อมจากเบราว์เซอร์ · สำเนาตั๋วครัวใช้กับตั๋วครัวเท่านั้น — จำนวนสำเนาใบเสร็จตั้งที่การ์ดใบเสร็จด้านบน
      </p>
      <ul className="mt-3 space-y-2">
        {printers.map((printer) => (
          <PrinterLayoutRow key={printer.id} printer={printer} canEdit={canEdit} />
        ))}
      </ul>
      {!canEdit && <p className="mt-2 text-xs text-gray-500">ต้องมีสิทธิ์ตั้งค่าเครื่องพิมพ์จึงจะเปลี่ยนได้</p>}
    </section>
  );
}

function PrinterLayoutRow({ printer, canEdit }: { printer: Printer; canEdit: boolean }) {
  const [state, action, pending] = useActionState(savePrinterLayoutAction, INITIAL);
  const feedOptions = Array.from({ length: MAX_FEED_LINES + 1 }, (_, i) => i);
  const copyOptions = Array.from({ length: MAX_TICKET_COPIES }, (_, i) => i + 1);

  return (
    <li className="rounded-lg border border-gray-200 p-3">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="printerId" value={printer.id} />
        <p className="min-w-[8rem] flex-1 text-sm font-semibold text-gray-900">
          {printer.name}
          {printer.isDefault && <span className="ml-1 text-xs font-normal text-gray-500">(เครื่องหลัก)</span>}
        </p>
        <label className="text-xs text-gray-600">
          บรรทัดว่างเพิ่มก่อนตัด
          <select
            name="feedLines"
            defaultValue={String(printer.feedLines ?? 0)}
            disabled={!canEdit || pending}
            className="input mt-1 block min-h-11 w-28"
            style={{ fontSize: 16 }}
          >
            {feedOptions.map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "ไม่เพิ่ม" : `+${n} บรรทัด`}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-gray-600">
          สำเนาตั๋วครัว
          <select
            name="ticketCopies"
            defaultValue={String(printer.ticketCopies ?? 1)}
            disabled={!canEdit || pending}
            className="input mt-1 block min-h-11 w-24"
            style={{ fontSize: 16 }}
          >
            {copyOptions.map((n) => (
              <option key={n} value={n}>
                {n} ใบ
              </option>
            ))}
          </select>
        </label>
        {canEdit && (
          <button type="submit" disabled={pending} className="btn-secondary min-h-11 px-3 text-sm">
            {pending ? "กำลังบันทึก…" : "บันทึก"}
          </button>
        )}
      </form>
      {state.saved && <p className="mt-1 text-xs text-emerald-700">บันทึกแล้ว</p>}
      {state.error && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {state.error}
        </p>
      )}
    </li>
  );
}
