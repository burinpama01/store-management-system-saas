"use client";

import { useCallback,useEffect,useRef,useState } from "react";
import { createPortal } from "react-dom";
import { loadTableQuickPrintAction,loadTableKitchenCopyAction,type TableQuickPrintSnapshot } from "./table-quick-print-actions";
import { autoPrintReceipt } from "@/modules/printing/receipt-printer";
import { tablePrintFingerprint,tableQuickPrintMessage } from "@/modules/printing/table-quick-print";
import { Button } from "@/shared/components/ui";

interface Props {storeId:string;tableId:string;tableLabel:string;preferredPrinterId?:string|null;onClose:()=>void;onPaidHistory?:()=>void}
export function TableQuickPrintModal({storeId,tableId,tableLabel,preferredPrinterId,onClose,onPaidHistory}:Props) {
 const [snapshot,setSnapshot]=useState<TableQuickPrintSnapshot|null>(null);
 const [loading,setLoading]=useState(true);
 const [message,setMessage]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const [blocked,setBlocked]=useState(false);
 const [copyOrder,setCopyOrder]=useState("");
 const guard=useRef(false);
 const sequence=useRef(0);
 const closeRef=useRef<HTMLButtonElement|null>(null);
 const refresh=useCallback(async()=>{
   const request=++sequence.current;setLoading(true);setMessage(null);setSnapshot(null);
   try {const r=await loadTableQuickPrintAction({storeId,tableId});if(sequence.current!==request)return;if(r.ok)setSnapshot(r.snapshot);else setMessage(r.error);}catch{if(sequence.current===request)setMessage("โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่");}finally{if(sequence.current===request)setLoading(false);}
 },[storeId,tableId]);
 useEffect(()=>{void refresh();closeRef.current?.focus();return()=>{sequence.current++;};},[refresh]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!guard.current){e.stopPropagation();onClose();}};document.addEventListener("keydown",key);return()=>document.removeEventListener("keydown",key);},[onClose]);
 async function print(kind:"qr"|"unpaid") {
   if (guard.current||blocked||!snapshot?.[kind])return;
   guard.current=true;setBusy(true);setMessage(null);const request=++sequence.current;
   try{
     const next=await loadTableQuickPrintAction({storeId,tableId});if(sequence.current!==request)return;
     if(!next.ok){setSnapshot(null);setMessage(next.error);return;}
     setSnapshot(next.snapshot);
     const doc=next.snapshot[kind];
     if(!doc || snapshot.fingerprint!==next.snapshot.fingerprint || snapshot.sessionStartedAt!==next.snapshot.sessionStartedAt || tablePrintFingerprint(snapshot[kind])!==tablePrintFingerprint(doc)) {setMessage("ข้อมูลรอบโต๊ะหรือยอดเปลี่ยนแล้ว ตรวจรายการใหม่ก่อนกดพิมพ์อีกครั้ง");return;}
     // Route เดิม (Hub / direct / native BLE / local / browser). ไม่ยิงซ้ำเมื่อผลไม่ชัดเจน
     const result=await autoPrintReceipt({printers:next.snapshot.printers,preferredPrinterId,escpos:doc,browser:doc});
     if(sequence.current===request){setMessage(tableQuickPrintMessage(result));if(result.hubOnline===false)setBlocked(true);}
   }catch{if(sequence.current===request){setBlocked(true);setMessage("ยังยืนยันผลพิมพ์ไม่ได้ ตรวจเครื่องพิมพ์และกระดาษก่อนกดพิมพ์ซ้ำ");}}
   finally{guard.current=false;setBusy(false);}
 }
 async function printKitchenCopy(){
   if(guard.current||blocked||!snapshot||!copyOrder)return;
   guard.current=true;setBusy(true);setMessage(null);const request=++sequence.current;
   try{const r=await loadTableKitchenCopyAction({storeId,tableId,orderId:copyOrder});if(sequence.current!==request)return;if(!r.ok){setMessage(r.error);return;}const result=await autoPrintReceipt({printers:r.printers,preferredPrinterId,escpos:r.data,browser:r.data});if(sequence.current===request){setMessage(tableQuickPrintMessage(result));if(result.hubOnline===false)setBlocked(true);}}catch{if(sequence.current===request){setBlocked(true);setMessage("ยังยืนยันผลพิมพ์ไม่ได้ ตรวจเครื่องพิมพ์ก่อนพิมพ์ซ้ำ");}}finally{guard.current=false;setBusy(false);}
 }
 return createPortal(<div className="fixed inset-0 z-[60] flex items-center justify-center p-4"><div className="absolute inset-0 bg-black/40" onClick={busy?undefined:onClose}/><section role="dialog" aria-modal="true" aria-label={`พิมพ์จากโต๊ะ ${snapshot?.tableLabel??tableLabel}`} className="relative w-full max-w-md rounded-xl bg-white p-4 shadow-xl"><header className="flex items-center justify-between gap-2"><h2 className="text-base font-bold">พิมพ์จากโต๊ะ {snapshot?.tableLabel??tableLabel}</h2><button ref={closeRef} type="button" aria-label="ปิด" className="min-h-11 min-w-11" disabled={busy} onClick={onClose}>✕</button></header><p className="mt-2 text-xs text-gray-600">พิมพ์อย่างเดียว ไม่รับชำระหรือเปลี่ยนสถานะโต๊ะ</p>{loading&&<p role="status" className="py-4">กำลังตรวจข้อมูลล่าสุด…</p>}{message&&<p role="status" className="my-2 rounded bg-sky-50 p-2 text-sm text-sky-900">{message}</p>}<div className="mt-3 grid gap-2">{snapshot?.qr&&<Button variant="secondary" disabled={busy||blocked} onClick={()=>void print("qr")} className="min-h-11">พิมพ์ QR สั่งอาหาร</Button>}{snapshot?.unpaid&&<Button variant="primary" disabled={busy||blocked} loading={busy} onClick={()=>void print("unpaid")} className="min-h-11">{snapshot.unpaid.showQrPayment&&snapshot.unpaid.promptpayId?"พิมพ์ใบแจ้งยอด":"พิมพ์ใบตรวจรายการ"} · ฿{snapshot.unpaid.total.toLocaleString("th-TH",{minimumFractionDigits:2})}</Button>}{(snapshot?.kitchenCopies?.length??0)>0&&<div className="rounded-lg border p-2"><label className="text-xs font-semibold">สำเนาทั้งออเดอร์ (ทุกสถานี) · ไม่สั่งทำใหม่<select aria-label="เลือกออเดอร์สำหรับสำเนาครัว" className="my-1 min-h-11 w-full rounded border px-2" value={copyOrder} disabled={busy} onChange={e=>setCopyOrder(e.target.value)}><option value="">เลือกออเดอร์</option>{snapshot?.kitchenCopies.map(o=><option key={o.orderId} value={o.orderId}>#{o.orderNumber}</option>)}</select></label><Button variant="secondary" disabled={!copyOrder||busy||blocked} onClick={()=>void printKitchenCopy()} className="min-h-11 w-full">พิมพ์สำเนาไปยังเครื่องพิมพ์ใบเสร็จ</Button></div>}{!loading&&snapshot&&!snapshot.qr&&!snapshot.unpaid&&<p className="text-sm text-gray-500">ยังไม่มีรอบ QR หรือบิลค้างที่พิมพ์ได้</p>}{blocked&&<Button variant="secondary" disabled={busy} onClick={()=>{setBlocked(false);void refresh();}}>ตรวจเครื่องพิมพ์และคิวแล้ว · เปิดให้พิมพ์อีกครั้ง</Button>}<Button variant="secondary" disabled={busy||loading||blocked} onClick={()=>void refresh()} className="min-h-11">โหลดข้อมูลล่าสุด</Button>{onPaidHistory&&<Button variant="secondary" disabled={busy} onClick={onPaidHistory} className="min-h-11">ใบเสร็จที่ชำระแล้ว · ดูบิลวันนี้</Button>}</div></section></div>,document.body);
}
