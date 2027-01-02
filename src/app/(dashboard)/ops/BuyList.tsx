"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  BUY_PAY_LABELS,
  buyPhotoRequired,
  buyTotal,
  waitingText,
  type BuyItem,
  type BuyPay,
} from "@/modules/inventory/buy-list";
import { toPurchaseUnits } from "@/modules/inventory/math";
import { stockQty } from "@/modules/inventory/restock-message";
import { BUY_SIDE_LABELS } from "@/modules/inventory/restock-types";
import { submitBuyListAction } from "../costing/purchase-actions";
import { BillPhotoPicker, type PickedPhoto } from "../costing/purchases/BillPhotoPicker";
import type { NamedBought } from "./shared";

type Draft = { qty: string; unit: "purchase" | "usage"; baht: string };
const inputClass = "min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 text-[16px] text-gray-900";
const num = (text: string) => (text.trim() === "" ? NaN : Number(text.replace(/,/g, "")));

/** ของที่ต้องออกไปซื้อใกล้ร้าน: ติ๊กหลายอย่างพร้อมกันได้ บันทึกครั้งเดียวเป็นบิลซื้อใบเดียว */
export function BuyList({ items, bought }: { items: BuyItem[]; bought: NamedBought[] }) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [pay, setPay] = useState<BuyPay>("cash");
  const [shop, setShop] = useState("");
  const [handwritten, setHandwritten] = useState(false);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  // เลขคำขอเปลี่ยนเมื่อแก้สิ่งที่จะส่ง: กดซ้ำหลังเน็ตหลุดจึงได้บิลเดิม
  const [requestId, setRequestId] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, startSaving] = useTransition();

  const changed = () => {
    setRequestId(null);
    setWarnings([]);
    setMessage(null);
  };
  const edit = (id: string, patch: Partial<Draft>) => {
    changed();
    setDrafts((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  };
  const toggle = (item: BuyItem) => {
    changed();
    setDrafts((all) => {
      if (all[item.itemId]) return Object.fromEntries(Object.entries(all).filter(([id]) => id !== item.itemId));
      return { ...all, [item.itemId]: { qty: String(toPurchaseUnits(item.qty, item.usagePerPurchase)), unit: "purchase", baht: "" } };
    });
  };

  const picked = items.filter((item) => drafts[item.itemId]);
  const lines = picked.map((item) => {
    const draft = drafts[item.itemId];
    return { itemId: item.itemId, qty: num(draft.qty), unit: draft.unit, baht: num(draft.baht) };
  });
  const complete = lines.length > 0 && lines.every((line) => line.qty > 0 && line.baht > 0);
  const total = complete ? buyTotal(lines) : 0;
  const needsPhoto = handwritten || buyPhotoRequired(total);

  function submit(confirmedWarnings: string[]) {
    const id = requestId ?? crypto.randomUUID();
    setRequestId(id);
    setMessage(null);
    startSaving(async () => {
      const result = await submitBuyListAction({ requestId: id, pay, handwritten, shop, imageIds: photos.map((photo) => photo.id), lines, confirmedWarnings }).catch(() => ({
        error: "เชื่อมต่อไม่สำเร็จ กดบันทึกอีกครั้งได้ ระบบไม่สร้างบิลซ้ำ",
        warnings: undefined,
        status: undefined,
      }));
      if (result.error) {
        setMessage({ ok: false, text: result.error });
      } else if (result.warnings) {
        setWarnings(result.warnings);
        return;
      } else {
        setDrafts({});
        setPhotos([]);
        setShop("");
        setHandwritten(false);
        setRequestId(null);
        setWarnings([]);
        setMessage({ ok: true, text: result.status === "posted" ? "บันทึกแล้ว ยอดเข้าสต็อกแล้ว" : "บันทึกแล้ว รอผู้จัดการอนุมัติบิล" });
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/50 p-4">
      <p className="font-semibold text-gray-900">{items.length > 0 ? `ออกไปซื้อ ${items.length} อย่าง` : "ซื้อครบแล้ว"}</p>
      {message && (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {message.text}
        </p>
      )}
      <ul className="divide-y divide-amber-200">
        {items.map((item) => {
          const draft = drafts[item.itemId];
          const waiting = waitingText(item);
          return (
            <li key={item.itemId} className="space-y-2 py-2">
              <label className="flex min-h-11 items-start gap-3">
                <input type="checkbox" className="mt-1 h-6 w-6 shrink-0" checked={Boolean(draft)} disabled={saving} onChange={() => toggle(item)} />
                <span className="min-w-0">
                  <span className="font-semibold text-gray-900">
                    {item.name} {stockQty(item.qty, item)}
                  </span>
                  <span className="block text-xs text-gray-600">
                    {[BUY_SIDE_LABELS[item.side], item.kind === "backup" ? "ของที่สั่งไว้มาไม่ทัน" : null, item.note].filter(Boolean).join(" · ")}
                    {waiting && <span className="ml-1 font-semibold text-red-700">{waiting}</span>}
                    {item.returned && <span className="ml-1 font-semibold text-red-700">บิลก่อนหน้าไม่ผ่าน</span>}
                  </span>
                </span>
              </label>
              {draft && (
                <div className="grid grid-cols-[1fr_auto_1fr] gap-2 pl-9">
                  <input className={inputClass} inputMode="decimal" aria-label={`จำนวนที่ซื้อจริง ${item.name}`} placeholder="จำนวน" value={draft.qty} onChange={(e) => edit(item.itemId, { qty: e.target.value })} />
                  {item.usagePerPurchase === 1 ? (
                    <span className="self-center text-sm text-gray-700">{item.purchaseUnit}</span>
                  ) : (
                    <select className={inputClass} aria-label={`หน่วย ${item.name}`} value={draft.unit} onChange={(e) => edit(item.itemId, { unit: e.target.value as Draft["unit"], qty: "" })}>
                      <option value="purchase">{item.purchaseUnit}</option>
                      <option value="usage">{item.usageUnit}</option>
                    </select>
                  )}
                  <input className={inputClass} inputMode="decimal" aria-label={`จ่ายไปกี่บาท ${item.name}`} placeholder="บาท" value={draft.baht} onChange={(e) => edit(item.itemId, { baht: e.target.value })} />
                </div>
              )}
            </li>
          );
        })}
        {bought.map((item) => (
          <li key={item.itemId} className="py-2 text-sm text-gray-600">
            <span className="line-through">
              {item.name} {stockQty(item.qty, item)}
            </span>{" "}
            {item.approved ? "ซื้อแล้ว เข้าสต็อกแล้ว" : "ซื้อแล้ว รออนุมัติ"}
            {item.mine && " · คุณซื้อ"}
          </li>
        ))}
      </ul>
      {picked.length > 0 && (
        <div className="space-y-3 border-t border-amber-200 pt-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-sm text-gray-700">
              จ่ายด้วย
              <select
                className={inputClass}
                value={pay}
                onChange={(e) => {
                  changed();
                  setPay(e.target.value as BuyPay);
                }}
              >
                {Object.entries(BUY_PAY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm text-gray-700">
              ร้านที่ซื้อ (ไม่บังคับ)
              <input
                className={inputClass}
                maxLength={120}
                value={shop}
                onChange={(e) => {
                  changed();
                  setShop(e.target.value);
                }}
              />
            </label>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={handwritten}
              onChange={(e) => {
                changed();
                setHandwritten(e.target.checked);
              }}
            />
            เป็นบิลเขียนมือ
          </label>
          <BillPhotoPicker
            photos={photos}
            required={needsPhoto}
            onChange={(next) => {
              changed();
              setPhotos(next);
            }}
          />
          {warnings.length > 0 && (
            <ul role="alert" className="space-y-1 rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="btn-primary min-h-11 w-full"
            disabled={saving || !complete || (needsPhoto && photos.length === 0)}
            onClick={() => submit(warnings)}
          >
            {saving ? "กำลังบันทึก…" : warnings.length > 0 ? "ตรวจแล้ว บันทึกเลย" : `ซื้อแล้ว ${picked.length} อย่าง${complete ? ` รวม ${total.toLocaleString("th-TH")} บาท` : ""}`}
          </button>
        </div>
      )}
    </div>
  );
}
