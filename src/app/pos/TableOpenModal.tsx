"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { getTableQrSlipAction, listTablesForOpenAction, openTableAction, closeTableAction, type OpenTableStatus } from "./actions";
import { selectHubReceiptPrinter } from "@/modules/printing/receipt-printer";
import { enqueueReceiptPrintJob } from "@/modules/printing/network-print-client";
import { buildTableQrReceiptData } from "@/modules/printing/table-qr-slip";
import { Button, useConfirm } from "@/shared/components/ui";
import type { SavedOrderTicket } from "@/modules/pos/types";
import { FloorPlanView } from "@/modules/floor-plan/FloorPlanView";
import { usePosFloorPlan } from "./usePosFloorPlan";
import { tableDisplayName } from "@/shared/utils/table-name";

interface Props {
  storeId?: string;
  initialTableId?: string | null;
  onQuickPrint?: (tableId:string,tableLabel:string)=>void;
  onClose: () => void;
  onSelectTable?: (table: OpenTableStatus) => void;
  /** เปิดบิลรวมของโต๊ะ (QR order + ตั๋ว POS) ใน POS */
  onOpenBill?: (tableId: string, tableLabel: string) => void;
  /** เพิ่มรายการเข้าโต๊ะทันที (ส่งครัว) — ใช้ได้แม้โต๊ะยังไม่มีบิล เช่น ลูกค้าไม่สะดวกสแกน QR */
  onAddItems?: (tableId: string, tableLabel: string) => void;
  /** โต๊ะเปิดแล้ว + ระบบเปิดตั๋วของโต๊ะรอไว้ (ร้านเปิด table_open_auto_ticket) */
  onTicketOpened?: (ticket: SavedOrderTicket) => void;
  /** ปิดโต๊ะแล้ว — ตั๋วว่างของโต๊ะถูกลบฝั่ง server */
  onTableClosed?: (tableId: string) => void;
}

function remaining(expiresAt: string | null): string {
  if (!expiresAt) return "";
  const mins = Math.round((Date.parse(expiresAt) - Date.now()) / 60000);
  if (mins <= 0) return "หมดเวลา";
  return `เหลือ ${mins} นาที`;
}

export function TableOpenModal({ storeId,initialTableId,onQuickPrint,onClose, onSelectTable, onOpenBill, onAddItems, onTicketOpened, onTableClosed }: Props) {
  const {snapshot:floor,stale:floorStale}=usePosFloorPlan(storeId);
  const [mapMode,setMapMode]=useState(Boolean(initialTableId));
  const [mapSelection,setMapSelection]=useState<string|null>(initialTableId??null);
  const showMap=mapMode&&!!floor?.plan.zones.length;
  const selectedId=mapSelection??initialTableId??null;
  const [tables, setTables] = useState<OpenTableStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const [notice, setNotice] = useState<string | null>(null);
  const [noExpiry, setNoExpiry] = useState(false);
  const [isPending, startTransition] = useTransition();

  const load = useCallback(() => {
    startTransition(async () => {
      setLoading(true);
      const res = await listTablesForOpenAction();
      if (res.error) setError(res.error);
      else {
        setTables(res.tables);
        setNoExpiry(res.noExpiryDefault);
      }
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function open(t: OpenTableStatus) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const res = await openTableAction(t.id, { noExpiry });
      if (res.error) {
        setError(res.error);
        return;
      }
      const label = tableDisplayName(t);
      if (res.ticket) onTicketOpened?.(res.ticket);
      const ticketNote = res.ticket ? ` · เปิดตั๋ว ${res.ticket.ticketNumber} รอไว้` : "";
      try {
        const slipRes = await getTableQrSlipAction(t.id);
        const hubPrinter = slipRes.slip ? selectHubReceiptPrinter(slipRes.printers) : null;
        if (hubPrinter && slipRes.slip) {
          // Print the table QR on the thermal printer via the Print Hub (iPad-safe).
          const receipt = buildTableQrReceiptData({ ...slipRes.slip, paperWidth: hubPrinter.paperWidth });
          const { hubOnline, direct } = await enqueueReceiptPrintJob(hubPrinter.id, receipt, {
            printer: hubPrinter,
            kind: "table",
          });
          setNotice(
            direct
              ? `เปิดโต๊ะ ${label} + พิมพ์ QR แล้ว${ticketNote}`
              : hubOnline === false
              ? `เปิดโต๊ะ ${label} แล้ว${ticketNote} · ส่ง QR เข้าคิว แต่ Hub ออฟไลน์ จะพิมพ์เมื่อเปิดเครื่องแคชเชียร์`
              : `เปิดโต๊ะ ${label} + พิมพ์ QR ผ่าน Hub แล้ว${ticketNote}`,
          );
        } else {
          if (ticketNote) setNotice(`เปิดโต๊ะ ${label} แล้ว${ticketNote}`);
          // No Hub printer configured — open the printable page (browser print).
          window.open(`/table-receipt?tableId=${t.id}`, "_blank", "noopener,noreferrer");
        }
      } catch (e) {
        // The table is open; printing failed — offer the browser printable page.
        setError(e instanceof Error ? e.message : "พิมพ์ QR ไม่สำเร็จ");
        window.open(`/table-receipt?tableId=${t.id}`, "_blank", "noopener,noreferrer");
      }
      load();
    });
  }

  async function close(t: OpenTableStatus) {
    setError(null);
    // 1 โต๊ะ = 1 บิล: ปิดโต๊ะได้เมื่อเช็คบิลแล้วเท่านั้น (server ตรวจซ้ำรวมถึงตั๋วที่มีรายการ)
    if (t.unpaidCount > 0) {
      setError(`โต๊ะ ${tableDisplayName(t)} ยังมีบิลค้าง ${t.unpaidCount} รายการ — กด "เปิดบิล/เพิ่มรายการ" แล้วชำระเงินทั้งโต๊ะก่อนปิด`);
      return;
    }
    const ok = await confirm({
      title: `ปิดโต๊ะ ${tableDisplayName(t)}`,
      message: "ปิดโต๊ะและคืนโต๊ะว่าง?",
      confirmLabel: "ปิดโต๊ะ",
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await closeTableAction(t.id);
      if (res.error) setError(res.error);
      else {
        onTableClosed?.(t.id);
        load();
      }
    });
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={isPending ? undefined : onClose} />
      <div className={`relative flex max-h-[90vh] w-full ${showMap?"max-w-5xl":"max-w-md"} flex-col rounded-2xl bg-white shadow-xl`}>
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
          <h2 className="text-base font-bold text-gray-900">เปิดโต๊ะ (à la carte)</h2>
          <button onClick={onClose} className="min-h-9 min-w-9 text-gray-400">✕</button>
        </div>
        <div className="border-b border-gray-100 px-4 py-2">
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={noExpiry}
              onChange={(e) => setNoExpiry(e.target.checked)}
              className="h-4 w-4 rounded border-gray-300"
            />
            เปิดโต๊ะแบบไม่จับเวลา (ไม่ตั้งเวลาหมดอายุ)
          </label>
        </div>
        {floor?.plan.zones.length ? <div className="flex items-center gap-2 border-b px-4 py-2" aria-label="มุมมองโต๊ะ"><button type="button" className="btn-secondary min-h-11 px-3" aria-pressed={!showMap} onClick={()=>setMapMode(false)}>รายชื่อ</button><button type="button" className="btn-secondary min-h-11 px-3" aria-pressed={showMap} onClick={()=>setMapMode(true)}>ผังร้าน</button></div> : null}
        <div className="flex-1 overflow-y-auto p-4">
          {showMap&&floor&&(floorStale||floor.billDataStale)&&<p role="status" className="mb-2 rounded bg-amber-50 p-2 text-xs text-amber-900">ข้อมูลผังหรือยอดอาจไม่ล่าสุด กรุณาตรวจบิลก่อนดำเนินการ</p>}
          {showMap&&floor&&<FloorPlanView plan={floor.plan} tables={floor.tables} selectedTableId={selectedId} onSelectTable={setMapSelection} {...(onQuickPrint?{onQuickPrint:(id:string)=>{const t=floor.tables.find(x=>x.id===id);if(t)onQuickPrint(id,tableDisplayName({number:t.number??id,label:t.label}));}}:{})}/>}
          {showMap&&!selectedId&&<p className="mt-2 text-sm text-gray-600">เลือกโต๊ะบนผังเพื่อเปิดโต๊ะหรือดูบิล</p>}

          {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
          {notice && <p className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}
          {loading ? (
            <p className="py-8 text-center text-sm text-gray-400">กำลังโหลด...</p>
          ) : tables.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-400">ยังไม่มีโต๊ะ (เพิ่มได้ที่ ตั้งค่า › โต๊ะ &amp; QR)</p>
          ) : (
            <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {tables.filter(t=>!showMap||t.id===selectedId||!floor?.plan.zones.some(z=>z.objects.some(o=>o.kind==="table"&&o.tableId===t.id))).map((t) => (
                <li key={t.id} className={`rounded-xl border p-3 ${t.occupied ? "border-amber-200 bg-amber-50" : "border-gray-200"}`}>
                  <p className="text-sm font-bold text-gray-900">โต๊ะ {tableDisplayName(t)}</p>
                  {onQuickPrint&&<button type="button" className="btn-secondary mt-2 min-h-11 w-full px-2 text-xs" disabled={isPending} onClick={()=>onQuickPrint(t.id,tableDisplayName(t))}>พิมพ์เร็ว</button>}
                  {t.occupied ? (
                    <>
                      <p className="text-xs text-amber-700">เปิดอยู่ · {t.noExpiry ? "ไม่จับเวลา" : remaining(t.expiresAt)}</p>
                      {t.unpaidCount > 0 && (
                        <p className="text-xs font-semibold text-red-600">
                          บิลค้าง {t.unpaidCount} รายการ · ฿{new Intl.NumberFormat("th-TH").format(t.unpaidTotal)}
                        </p>
                      )}
                      {(onOpenBill || onAddItems) && (
                        <div className="mt-2 flex gap-1">
                          {onOpenBill && (
                            <button
                              onClick={() => onOpenBill(t.id, tableDisplayName(t))}
                              disabled={isPending}
                              className="min-h-9 flex-1 rounded-md border border-teal-300 bg-teal-50 px-2 text-xs font-semibold text-teal-700 hover:bg-teal-100 disabled:opacity-50"
                            >
                              เปิดบิล
                            </button>
                          )}
                          {onAddItems && (
                            <button
                              onClick={() => onAddItems(t.id, tableDisplayName(t))}
                              disabled={isPending}
                              className="min-h-9 flex-1 rounded-md border border-orange-300 bg-orange-50 px-2 text-xs font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
                            >
                              ➕ เพิ่มรายการ
                            </button>
                          )}
                        </div>
                      )}
                      <div className="mt-2 flex gap-1">
                        <a
                          href={`/table-receipt?tableId=${t.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-secondary min-h-9 flex-1 text-center text-xs"
                        >
                          ใบ/QR
                        </a>
                        {onSelectTable && (
                          <button
                            onClick={() => {
                              onSelectTable(t);
                              onClose();
                            }}
                            disabled={isPending}
                            className="min-h-9 px-2 text-xs text-teal-600"
                          >
                            ใช้กับตั๋ว
                          </button>
                        )}
                        <Button onClick={() => close(t)} loading={isPending} className="min-h-9 px-2 text-xs text-red-600">ปิด</Button>
                      </div>
                    </>
                  ) : (
                    <Button variant="primary" onClick={() => open(t)} loading={isPending} className="mt-2 min-h-9 w-full text-xs">
                      เปิดโต๊ะ + พิมพ์ QR
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {confirmDialog}
    </div>,
    document.body,
  );
}
