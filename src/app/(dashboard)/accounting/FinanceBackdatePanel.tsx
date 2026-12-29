"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { FinanceBackdateRequest } from "@/modules/accounting/backdate-requests";
import { decideFinanceBackdateAction } from "./actions";

export function FinanceBackdatePanel({rows,error,canApprove}:{rows:FinanceBackdateRequest[];error:string|null;canApprove:boolean}) {
  const router=useRouter();
  const [busy,start]=useTransition();
  const [message,setMessage]=useState("");
  const [selected,setSelected]=useState<{id:string;decision:"approve"|"reject"}|null>(null);
  const [note,setNote]=useState("");
  const [cashEffect,setCashEffect]=useState<"current"|"historical"|undefined>();
  if (!rows.length && !error) return null;
  function submit() {
    if (!selected) return;
    start(async()=>{
      const r=await decideFinanceBackdateAction(selected.id,selected.decision,note,cashEffect);
      setMessage(r.error ?? (selected.decision==="approve"?"อนุมัติและลงบัญชีแล้ว":"ปฏิเสธคำขอแล้ว"));
      if (!r.error) {setSelected(null);setNote("");setCashEffect(undefined);router.refresh();}
    });
  }
  return <section className="rounded-xl border p-4 space-y-3">
    <h2 className="font-bold text-lg">คำขอรายรับรายจ่ายย้อนหลังตั้งแต่ 1 วัน</h2>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {message && <p role="status">{message}</p>}
    {rows.map(r=><div key={r.id} className="border-t pt-3 text-sm space-y-1">
      <p className="font-semibold">{r.type==="income"?"รายรับ":"รายจ่าย"} · {r.category_name} · {Number(r.amount).toLocaleString("th-TH")} บาท · {r.date}</p>
      <p>{r.payment_method==="cash"?"เงินสด":"โอน"} · {r.note || "ไม่มีหมายเหตุ"}</p><p>ผู้ขอ: {r.requesterName || 'ผู้ส่งคำขอ'} · เหตุผล: {r.reason}</p>
      <p className="font-medium">{r.status==="pending"?"รออนุมัติ — ยังไม่ลงบัญชี":r.status==="approved"?"อนุมัติแล้ว":"ถูกปฏิเสธ"}{r.decision_note ? " · "+r.decision_note : ""}{r.cash_effect==="historical"?" · เงินสดจ่าย/รับแล้วในอดีต":r.cash_effect==="current"?" · ปรับเงินสดปัจจุบัน":""}</p>
      {canApprove&&r.status==="pending"&&<div className="flex gap-2">
        <button type="button" disabled={busy} className="rounded border px-3 py-2 text-green-700" onClick={()=>{setSelected({id:r.id,decision:"approve"});setNote("");setCashEffect(undefined);}}>อนุมัติ</button>
        <button type="button" disabled={busy} className="rounded border px-3 py-2 text-red-700" onClick={()=>{setSelected({id:r.id,decision:"reject"});setNote("");setCashEffect(undefined);}}>ปฏิเสธ</button>
      </div>}
      {selected?.id===r.id&&<div className="rounded bg-gray-100 p-3 space-y-2">
        <p>{selected.decision==="approve"?"ยืนยันลงบัญชีจริงตามวันที่รายการ":"ยืนยันปฏิเสธ จะไม่มีการลงบัญชี"}</p>
        {selected.decision==="approve"&&r.payment_method==="cash"&&<fieldset className="space-y-2"><legend>กรณีพิเศษ: ผลต่อเงินสด (ต้องเลือก)</legend><label className="block"><input type="radio" name="cashEffect" checked={cashEffect==="historical"} onChange={()=>setCashEffect("historical")}/> รับ/จ่ายเงินสดไปแล้วในอดีต (ไม่ปรับลิ้นชักปัจจุบัน)</label><label className="block"><input type="radio" name="cashEffect" checked={cashEffect==="current"} onChange={()=>setCashEffect("current")}/> รับ/จ่ายเงินสดจริงตอนอนุมัติ (ปรับลิ้นชักปัจจุบัน)</label></fieldset>}
        <input value={note} onChange={e=>setNote(e.target.value)} maxLength={200} placeholder="หมายเหตุผู้อนุมัติ (ไม่บังคับ)" className="block w-full border rounded p-2" />
        <button type="button" disabled={busy||(selected.decision==="approve"&&r.payment_method==="cash"&&!cashEffect)} onClick={submit} className="rounded bg-green-700 text-white px-3 py-2">ยืนยัน</button>{" "}
        <button type="button" disabled={busy} onClick={()=>setSelected(null)} className="rounded border px-3 py-2">ยกเลิก</button>
      </div>}
    </div>)}
  </section>;
}
