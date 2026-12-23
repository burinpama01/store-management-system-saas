"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { Button, ModalDialog } from "@/shared/components/ui";
import { connectionErrorText } from "@/shared/utils/connection-error";
import { SERVICE_BUTTON_EMOJI, type ServiceButtonConfig, type ServiceRequestType } from "@/modules/qr-ordering/types";
import { getTableOrdersAction, requestServiceAction, type CustomerServiceRequest } from "./actions";

export interface ServiceNotice {
  text: string;
  isError: boolean;
}

function timeText(iso: string): string {
  return new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
}

/** คำขอที่ส่งไปแล้วและร้านยังไม่ปิด + บอกว่าต้องไปจ่ายที่ไหนเมื่อขอบิล */
export function PendingRequests({ requests, tableLabel }: { requests: readonly CustomerServiceRequest[]; tableLabel: string }) {
  if (requests.length === 0) return null;
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3" role="status">
      <p className="text-sm font-semibold text-amber-900">ส่งคำขอแล้ว รอพนักงาน</p>
      <ul className="mt-1 space-y-1 text-sm text-amber-900">
        {requests.map((request) => (
          <li key={request.type} className="flex justify-between gap-3">
            <span>{SERVICE_BUTTON_EMOJI[request.type]} {request.label}</span>
            <span className="tabular-nums">{timeText(request.createdAt)} น.</span>
          </li>
        ))}
      </ul>
      {requests.some((request) => request.type === "request_bill") && (
        <p className="mt-2 border-t border-amber-200 pt-2 text-sm text-amber-900">
          รอพนักงานที่โต๊ะ หรือไปจ่ายที่เคาน์เตอร์แล้วแจ้งว่า “โต๊ะ {tableLabel}”
        </p>
      )}
    </div>
  );
}

export function ThankYouCard() {
  return (
    <div className="rounded-xl border border-green-200 bg-green-50 p-5 text-center" role="status">
      <p className="text-3xl" aria-hidden="true">🙏</p>
      <p className="mt-2 text-lg font-bold text-green-800">ชำระเงินเรียบร้อยแล้ว</p>
      <p className="mt-1 text-sm text-green-800">ขอบคุณที่มาอุดหนุน แล้วพบกันใหม่</p>
    </div>
  );
}

/** ปุ่มเดียวเปิดกล่องตัวเลือกกลางจอ — เดิมตัวเลือกไปต่อท้ายหน้าจนมองไม่เห็นบนมือถือ */
export function ServiceSheetButton({
  buttons,
  requests,
  pending,
  onService,
}: {
  buttons: readonly ServiceButtonConfig[];
  requests: readonly CustomerServiceRequest[];
  pending: boolean;
  onService: (type: ServiceRequestType, reason: string, okMsg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const enabled = buttons.filter((button) => button.enabled);
  if (enabled.length === 0) return null;
  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        loading={pending}
        className="min-h-12 w-full rounded-xl bg-amber-500 py-3 text-base font-semibold text-gray-950 disabled:opacity-50"
      >
        🔔 เรียกพนักงาน / ขอเช็คบิล
      </Button>
      <ModalDialog open={open} title="ต้องการให้ช่วยอะไร" size="sm" closeLabel="ปิด" onClose={() => setOpen(false)}>
          <div className="space-y-2">
            {enabled.map((button) => {
              const sent = requests.find((request) => request.type === button.key);
              return (
                <button
                  key={button.key}
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setOpen(false);
                    onService(button.key, button.label, `ส่งคำขอ “${button.label}” แล้ว`);
                  }}
                  className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 text-left text-base font-semibold text-gray-900 active:bg-gray-50 disabled:opacity-50"
                >
                  <span>{SERVICE_BUTTON_EMOJI[button.key]} {button.label}</span>
                  {sent && <span className="text-sm font-medium text-amber-800">ส่งแล้ว {timeText(sent.createdAt)} กดเพื่อย้ำ</span>}
                </button>
              );
            })}
          </div>
      </ModalDialog>
    </>
  );
}

/**
 * โต๊ะยังไม่เปิด / หมดเวลา / QR หมดอายุ — ลูกค้าต้องมีทางไปต่อเสมอ
 * ถ้าเครื่องนี้เพิ่งจ่ายบิลของโต๊ะนี้ (โต๊ะถูกปิดหลังเก็บเงิน) ขึ้นขอบคุณแทนข้อความว่าโต๊ะยังไม่เปิด
 */
export function TableClosedNotice({
  storeId,
  tableId,
  tableLabel,
  icon,
  title,
  message,
  serviceButtons,
  onMusic,
}: {
  storeId: string;
  tableId: string;
  tableLabel: string;
  icon: string;
  title: string;
  message: string;
  serviceButtons: readonly ServiceButtonConfig[];
  onMusic?: () => void;
}) {
  const [requests, setRequests] = useState<CustomerServiceRequest[]>([]);
  const [paid, setPaid] = useState(false);
  const [notice, setNotice] = useState<ServiceNotice | null>(null);
  const [pending, startTransition] = useTransition();

  const refresh = useCallback(async () => {
    let ids: string[] = [];
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(`qr-orders:${storeId}:${tableId}`) ?? "[]");
      if (Array.isArray(saved)) ids = saved.filter((id): id is string => typeof id === "string");
    } catch {
      /* ignore */
    }
    const res = await getTableOrdersAction(storeId, tableId, ids).catch(() => null);
    if (!res || res.error) return;
    setRequests(res.requests);
    setPaid(res.paid);
  }, [storeId, tableId]);

  useEffect(() => {
    startTransition(refresh);
  }, [refresh]);

  // ปุ่มเรียกพนักงานใช้ได้เสมอ แม้ร้านปิดปุ่มอื่น — เป็นทางเดียวที่จะได้เริ่มสั่ง
  const callStaff = serviceButtons.find((button) => button.key === "call_staff");
  const callLabel = callStaff?.label ?? "เรียกพนักงาน";
  const alreadyCalled = requests.some((request) => request.type === "call_staff");

  function call() {
    setNotice(null);
    startTransition(async () => {
      try {
        const res = await requestServiceAction(storeId, tableId, "call_staff", callLabel);
        if (res.error) {
          setNotice({ text: "แจ้งพนักงานไม่สำเร็จ ลองอีกครั้ง หรือเรียกพนักงานที่ร้าน", isError: true });
          return;
        }
        setNotice({ text: "แจ้งพนักงานแล้ว กำลังไปหาคุณ", isError: false });
        await refresh();
      } catch (e) {
        setNotice({ text: connectionErrorText(e, "เชื่อมต่อไม่ได้ ยังไม่ยืนยันว่าแจ้งพนักงานแล้ว ลองอีกครั้ง"), isError: true });
      }
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      {paid ? (
        <div className="w-full"><ThankYouCard /></div>
      ) : (
        <div>
          <p className="mb-3 text-4xl" aria-hidden="true">{icon}</p>
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <p className="mt-2 text-base text-gray-600">{message}</p>
        </div>
      )}
      <div className="w-full space-y-2">
        <PendingRequests requests={requests} tableLabel={tableLabel} />
        {notice && (
          <p role={notice.isError ? "alert" : "status"} className={`text-sm ${notice.isError ? "text-red-700" : "text-green-700"}`}>
            {notice.text}
          </p>
        )}
        <Button onClick={call} loading={pending} variant={paid ? "secondary" : "primary"} className="min-h-12 w-full text-base">
          🔔 {alreadyCalled ? "เรียกพนักงานอีกครั้ง" : callLabel}
        </Button>
        {onMusic && !paid && (
          <button type="button" onClick={onMusic} className="btn-secondary min-h-12 w-full text-base">
            🎵 ขอเพลงระหว่างรอ
          </button>
        )}
        <button type="button" onClick={() => window.location.reload()} className="min-h-11 w-full text-sm font-semibold text-gray-600">
          {paid ? "โหลดหน้าใหม่" : "พนักงานเปิดโต๊ะแล้ว โหลดใหม่"}
        </button>
      </div>
    </div>
  );
}
