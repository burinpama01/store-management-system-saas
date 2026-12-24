"use client";

import { useState } from "react";
import type { InventoryItem } from "@/modules/inventory/types";
import { billCostFactor, isPriceJump, newPurchasePrices } from "@/modules/purchasing/bill-draft";
import type { PurchaseBill } from "@/modules/purchasing/types";
import { money } from "../CostingChrome";

/** ราคาใหม่ต่อหน่วยซื้อเทียบกับราคาปัจจุบัน (ก่อนอนุมัติ) */
export function pendingPriceChanges(bill: PurchaseBill, items: Map<string, InventoryItem>, vatRegistered: boolean) {
  return [...newPurchasePrices(bill.lines, billCostFactor(bill, vatRegistered))].flatMap(([id, next]) => {
    const item = items.get(id);
    return item ? [{ id, item, next, jump: isPriceJump(item.purchasePrice, next) }] : [];
  });
}

/** บรรทัดของบิลที่รออนุมัติ: เห็นราคาเดิม → ใหม่ และแก้วัตถุดิบ/ขนาดบรรจุได้ก่อนอนุมัติ */
export function PendingBillLines({
  bill,
  items,
  vatRegistered,
  busy,
  onFix,
}: {
  bill: PurchaseBill;
  items: Map<string, InventoryItem>;
  vatRegistered: boolean;
  busy: boolean;
  onFix: (lineId: string, ingredientId: string, packSize: number) => void;
}) {
  const [editing, setEditing] = useState<{ lineId: string; ingredientId: string; pack: string } | null>(null);
  const changes = new Map(pendingPriceChanges(bill, items, vatRegistered).map((c) => [c.id, c]));
  return (
    <ul className="space-y-1 text-sm">
      {bill.lines.flatMap((l) => {
        if (!l.ingredientId) return [];
        const item = items.get(l.ingredientId);
        const change = changes.get(l.ingredientId);
        const edit = editing?.lineId === l.id ? editing : null;
        return [
          <li key={l.id} className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[var(--ink)]">
                {l.rawName} → {item?.name ?? "วัตถุดิบที่ปิดใช้งาน"} · {l.billQty} {l.billUnit ?? l.unitLabel ?? ""}
                {l.packSize !== 1 && ` × ${l.packSize} = ${l.qty} ${l.unitLabel ?? ""}`}
              </span>
              {change && (
                <span className={change.jump ? "font-semibold text-red-700" : "text-[var(--muted)]"}>
                  ราคา/{change.item.purchaseUnit}: {money(change.item.purchasePrice)} → {money(change.next)}
                  {change.jump && " (ต่างเกิน 30%)"}
                </span>
              )}
              <button
                type="button"
                className="btn-secondary min-h-9 text-xs"
                disabled={busy}
                onClick={() => setEditing(edit ? null : { lineId: l.id, ingredientId: l.ingredientId ?? "", pack: String(l.packSize) })}
              >
                {edit ? "ปิด" : "แก้"}
              </button>
            </div>
            {edit && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="วัตถุดิบที่ถูกต้อง"
                  className="min-h-10 rounded-lg border border-[var(--border)] bg-white px-2 text-[16px]"
                  value={edit.ingredientId}
                  onChange={(e) => setEditing({ ...edit, ingredientId: e.target.value })}
                >
                  {[...items.values()].map((it) => (
                    <option key={it.ingredientId} value={it.ingredientId}>{it.name} ({it.purchaseUnit})</option>
                  ))}
                </select>
                <span>1 {l.billUnit ?? "หน่วยบนบิล"} =</span>
                <input
                  aria-label="ขนาดบรรจุที่ถูกต้อง"
                  inputMode="decimal"
                  className="min-h-10 w-24 rounded-lg border border-[var(--border)] bg-white px-2 text-[16px]"
                  value={edit.pack}
                  onChange={(e) => setEditing({ ...edit, pack: e.target.value })}
                />
                <span>{items.get(edit.ingredientId)?.purchaseUnit ?? ""}</span>
                <button
                  type="button"
                  className="btn-primary min-h-10 text-sm"
                  disabled={busy || !(Number(edit.pack) > 0) || !items.has(edit.ingredientId)}
                  onClick={() => {
                    onFix(l.id, edit.ingredientId, Number(edit.pack));
                    setEditing(null);
                  }}
                >
                  บันทึกที่แก้
                </button>
              </div>
            )}
          </li>,
        ];
      })}
    </ul>
  );
}
