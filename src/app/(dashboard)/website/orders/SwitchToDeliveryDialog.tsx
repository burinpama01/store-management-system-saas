"use client";

// ลูกค้าเลือก "รับที่ร้าน" ผิด → ผจก./เจ้าของเปลี่ยนเป็น "ส่งถึงบ้าน" (กรอกที่อยู่ + พิกัดถ้ามี)

import { useState } from "react";
import { parseLatLngText } from "@/modules/online-orders/core";

export function SwitchToDeliveryDialog({
  orderCode,
  customerName,
  customerPhone,
  statusIsReady,
  busy,
  onSubmit,
  onClose,
}: {
  orderCode: string;
  customerName: string;
  customerPhone: string;
  statusIsReady: boolean;
  busy: boolean;
  onSubmit: (input: { address: string; addressNote: string; location: string }) => void;
  onClose: () => void;
}) {
  const [address, setAddress] = useState("");
  const [addressNote, setAddressNote] = useState("");
  const [location, setLocation] = useState("");
  const point = location.trim() ? parseLatLngText(location) : null;
  const locationBad = location.trim() !== "" && !point;
  const canSubmit = address.trim().length >= 5 && !locationBad && !busy;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`เปลี่ยน ${orderCode} เป็นส่งถึงบ้าน`}>
      <div className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-base font-bold text-gray-900">🛵 เปลี่ยน {orderCode} เป็นส่งถึงบ้าน</p>
            <p className="text-xs text-gray-500">
              {customerName} · {customerPhone}
            </p>
          </div>
          <button type="button" onClick={onClose} className="min-h-11 min-w-11 rounded-lg text-xl text-gray-500" aria-label="ปิด">
            ×
          </button>
        </div>

        <label className="mt-3 block text-sm font-semibold text-gray-800">
          ที่อยู่จัดส่ง *
          <textarea
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            rows={2}
            maxLength={300}
            className="input mt-1 w-full"
            placeholder="บ้านเลขที่ ซอย ถนน จุดสังเกต"
          />
        </label>
        <label className="mt-2 block text-sm font-semibold text-gray-800">
          หมายเหตุถึงคนส่ง
          <input value={addressNote} onChange={(e) => setAddressNote(e.target.value)} maxLength={200} className="input mt-1 w-full" placeholder="เช่น ฝากป้อมยาม" />
        </label>
        <label className="mt-2 block text-sm font-semibold text-gray-800">
          พิกัด (ไม่ใส่ก็ได้)
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="input mt-1 w-full"
            placeholder="วางลิงก์ Google Maps หรือ 13.7563, 100.5018"
          />
        </label>
        {locationBad && <p className="mt-1 text-xs text-red-700">อ่านพิกัดไม่ได้ — ลิงก์ย่อ (maps.app.goo.gl) ใช้ไม่ได้ ให้เปิดลิงก์แล้วคัดลอกพิกัดมาแทน</p>}
        {point && <p className="mt-1 text-xs text-emerald-700">พิกัด {point.lat.toFixed(5)}, {point.lng.toFixed(5)} — คนส่งกดนำทางได้</p>}
        {!location.trim() && <p className="mt-1 text-xs text-gray-500">ไม่มีพิกัด = คนส่งไม่มีปุ่มนำทาง ต้องโทรถามลูกค้า</p>}

        <ul className="mt-3 space-y-1 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
          <li>• ค่าส่งไม่เปลี่ยน — ลูกค้าจ่ายไปแล้ว ถ้าจะเก็บค่าส่งเพิ่มให้คุยกับลูกค้าเอง</li>
          {statusIsReady && <li>• สถานะ “พร้อมรับที่ร้าน” จะกลับเป็น “กำลังทำ” เพื่อให้คนส่งกดรับงานได้</li>}
          <li>• โทรแจ้งลูกค้าด้วยว่าเปลี่ยนเป็นส่งถึงบ้าน (ระบบไม่แจ้งเอง)</li>
          <li>• เปลี่ยนกลับเป็นรับที่ร้านในระบบไม่ได้</li>
        </ul>

        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onClose} className="btn-secondary flex-1">
            ยกเลิก
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => onSubmit({ address: address.trim(), addressNote: addressNote.trim(), location: location.trim() })}
            className="btn-primary flex-1 disabled:opacity-50"
          >
            {busy ? "กำลังบันทึก..." : "เปลี่ยนเป็นส่งถึงบ้าน"}
          </button>
        </div>
      </div>
    </div>
  );
}
