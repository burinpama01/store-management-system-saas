"use client";

import { useEffect, useState, useTransition } from "react";
import { codRiderKey, riderSettleMessage } from "@/modules/online-orders/core";
import { settleCodCashAction, settleRiderCodCashAction } from "../(dashboard)/website/orders/actions";
import { codCashCloseStateAction } from "./cash-actions";

type Item = { id: string; orderCode: string; riderUserId: string | null; riderName: string | null; amount: number };

const baht = (v: number) => new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

/**
 * ปิดรอบเงินสด: เงินสดเก็บปลายทางที่ยังค้างที่คนส่ง — รับเงินคืนได้จากตรงนี้
 * ร้านตั้ง "เตือน" = ปิดรอบได้ · "บล็อก" = ปุ่มปิดรอบใช้ไม่ได้จนรับคืนครบ (server ตรวจซ้ำ)
 * ไม่มีเงินค้าง / ร้านไม่ได้ใช้เก็บปลายทาง → ไม่แสดงอะไร
 */
export function CodCashCloseStep({ onSettled, onBlockedChange }: { onSettled: () => void; onBlockedChange: (blocked: boolean) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [mode, setMode] = useState<"warn" | "block">("warn");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  function apply(res: { mode: "warn" | "block"; items: Item[] }) {
    setItems(res.items);
    setMode(res.mode);
    onBlockedChange(res.mode === "block" && res.items.length > 0);
  }

  function load() {
    startTransition(async () => {
      const res = await codCashCloseStateAction().catch(() => null);
      if (res && !res.error) apply(res);
    });
  }

  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps -- โหลดครั้งเดียวตอนเปิดหน้าต่างปิดรอบ

  if (items.length === 0) return message ? <p className="mt-3 text-xs text-green-700">{message.text}</p> : null;

  function settle(item: Item) {
    setMessage(null);
    startTransition(async () => {
      const res = await settleCodCashAction(item.id).catch(() => ({ ok: false, error: "รับเงินไม่สำเร็จ" }));
      if (!res.ok) {
        setMessage({ tone: "error", text: res.error ?? "รับเงินไม่สำเร็จ" });
      } else {
        setMessage({ tone: "ok", text: `รับเงินคืน ${item.orderCode} ${baht(item.amount)} บาทแล้ว — เงินที่ควรมีเพิ่มขึ้นตามนี้` });
        onSettled();
      }
      const fresh = await codCashCloseStateAction().catch(() => null);
      // โหลดใหม่ไม่สำเร็จ = คงรายการเดิม (ไม่ให้เงินค้างหายจากจอโดยยังไม่ได้รับคืน)
      if (fresh && !fresh.error) apply(fresh);
    });
  }

  function settleAll(anchor: Item, label: string) {
    setMessage(null);
    startTransition(async () => {
      const res = await settleRiderCodCashAction(anchor.id).catch(() => null);
      if (!res) {
        setMessage({ tone: "error", text: "รับเงินไม่สำเร็จ" });
      } else {
        setMessage(riderSettleMessage(res, label, (n) => `${baht(n)} บาท`));
        if (res.settledCount > 0) onSettled();
      }
      const fresh = await codCashCloseStateAction().catch(() => null);
      if (fresh && !fresh.error) apply(fresh);
    });
  }

  // จัดกลุ่มตามคนส่ง (คนส่งยื่นเงินมาก้อนเดียว) — ลำดับตามออเดอร์แรกของแต่ละคน
  const groups: { key: string; label: string; items: Item[] }[] = [];
  for (const item of items) {
    const key = codRiderKey(item);
    const found = groups.find((g) => g.key === key);
    if (found) found.items.push(item);
    else groups.push({ key, label: item.riderName?.trim() || "คนส่ง", items: [item] });
  }

  const total = items.reduce((sum, c) => sum + c.amount, 0);
  const blocked = mode === "block";
  return (
    <div
      className={`mt-4 space-y-2 rounded-lg border p-3 ${blocked ? "border-red-200 bg-red-50" : "border-emerald-200 bg-emerald-50"}`}
      data-testid="cod-cash-close-step"
    >
      <p className={`text-sm font-semibold ${blocked ? "text-red-800" : "text-emerald-900"}`}>
        💵 เงินสดค้างที่คนส่ง {items.length} ออเดอร์ รวม {baht(total)} บาท
      </p>
      <p className={`text-xs ${blocked ? "text-red-700" : "text-emerald-800"}`}>
        {blocked
          ? "ร้านตั้งให้ต้องรับเงินคืนครบก่อนปิดรอบ — ได้เงินจากคนส่งแล้วกดรับเงินคืน (รายออเดอร์ หรือ “รับทั้งหมด” ของคนส่งคนนั้น)"
          : "ยังไม่รวมใน “เงินที่ควรมี” — ได้เงินแล้วกดรับเงินคืนก่อนนับ หรือปิดรอบได้เลยถ้าคนส่งยังไม่กลับ (ไปรับคืนในรอบถัดไป)"}
      </p>
      {groups.map((group) => (
        <div key={group.key} className="space-y-1.5 rounded-md bg-white/60 p-2">
          {group.items.length > 1 && (
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate font-semibold">
                {group.label} · {group.items.length} ออเดอร์
              </span>
              <button
                type="button"
                disabled={isPending}
                onClick={() => settleAll(group.items[0], group.label)}
                className="btn-primary min-h-10 shrink-0 px-3 text-xs"
                data-testid="cod-close-settle-rider-all"
              >
                รับทั้งหมด {baht(group.items.reduce((sum, c) => sum + c.amount, 0))}
              </button>
            </div>
          )}
          {group.items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate">
                {group.items.length > 1 ? item.orderCode : `${group.label} · ${item.orderCode}`}
              </span>
              <button type="button" disabled={isPending} onClick={() => settle(item)}
                className={`${group.items.length > 1 ? "btn-secondary" : "btn-primary"} min-h-10 shrink-0 px-3 text-xs`}>
                รับเงินคืน {baht(item.amount)}
              </button>
            </div>
          ))}
        </div>
      ))}
      {message && <p className={`text-xs ${message.tone === "ok" ? "text-green-700" : "text-red-600"}`}>{message.text}</p>}
    </div>
  );
}
