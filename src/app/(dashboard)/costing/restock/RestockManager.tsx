"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { toPurchaseUnits, toUsageUnits } from "@/modules/inventory/math";
import type { BuySettings, BuySettingsSheet } from "@/modules/inventory/buy-list";
import { shortDate, stockQty } from "@/modules/inventory/restock-message";
import {
  BUY_SIDE_LABELS,
  BUY_SOURCE_LABELS,
  type BuySide,
  type BuySource,
  type RestockItem,
  type RestockItemConfig,
  type RestockOrder,
  type RestockSettings,
  type RestockSheet,
} from "@/modules/inventory/restock-types";
import { useConfirm } from "@/shared/components/ui/useConfirm";
import {
  changeRestockOrderAction,
  createRestockOrderAction,
  receiveRestockOrderAction,
  saveBuySettingsAction,
  saveRestockConfigAction,
  saveRestockSettingsAction,
  applySuggestedMinimumsAction,
} from "../restock-actions";

const inputClass = "min-h-11 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-[16px] text-[var(--ink)]";
const cardClass = "rounded-xl border border-[var(--border)] bg-[var(--surface)]";

type Editor =
  | { mode: "order"; item: RestockItem; qty: string; expectedOn: string; source: BuySource; note: string; requestId: string }
  | { mode: "receive"; order: RestockOrder; qty: string; requestId: string }
  | { mode: "reschedule"; order: RestockOrder; expectedOn: string }
  | { mode: "config"; item: RestockItem; buySource: BuySource | ""; leadDays: string; lot: string; target: string; backup: boolean; backupLot: string; backupNote: string; buySide: BuySide | "" };

const EMPTY_CONFIG: RestockItemConfig = {
  buySource: null,
  leadDays: null,
  orderLotQty: null,
  restockTargetQty: null,
  backupNearby: false,
  backupLotQty: null,
  backupNote: null,
  buySide: null,
};

const isoDay = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="text-[var(--muted)]">{label}</span>
      {children}
    </label>
  );
}

export function RestockManager({
  sheet,
  configs,
  buy,
  canEdit,
}: {
  sheet: RestockSheet;
  configs: Record<string, RestockItemConfig>;
  buy: BuySettingsSheet;
  canEdit: boolean;
}) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [settings, setSettings] = useState<RestockSettings>(sheet.settings);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string; billLink?: boolean } | null>(null);
  const [isPending, startTransition] = useTransition();
  const { confirm, confirmDialog } = useConfirm();

  const open = canEdit && sheet.inventoryEnabled;
  const supplier = sheet.items.filter((item) => item.action === "buy" && item.source === "supplier");
  const nearby = sheet.items.filter((item) => item.action === "buy" && item.source === "nearby");
  const count = sheet.items.filter((item) => item.action === "count");
  const short = sheet.items.filter((item) => item.short);
  const unsetWithSuggestion = sheet.items.filter((item) => item.minQty === null && (item.suggestedMin ?? 0) > 0);

  function submit(work: () => Promise<{ error: string | null }>, done: { text: string; billLink?: boolean }) {
    startTransition(async () => {
      const result = await work();
      if (result.error) {
        setMessage({ tone: "error", text: result.error });
        return;
      }
      setMessage({ tone: "ok", ...done });
      setEditor(null);
    });
  }

  function openOrder(item: RestockItem, qty: number, source: BuySource) {
    setMessage(null);
    setEditor({
      mode: "order",
      item,
      qty: String(toPurchaseUnits(qty, item.usagePerPurchase)),
      expectedOn: isoDay(source === "nearby" ? 0 : item.leadDays),
      source,
      note: "",
      requestId: crypto.randomUUID(),
    });
  }

  function openConfig(item: RestockItem) {
    const config = configs[item.ingredientId] ?? EMPTY_CONFIG;
    const text = (qty: number | null) => (qty === null ? "" : String(toPurchaseUnits(qty, item.usagePerPurchase)));
    setMessage(null);
    setEditor({
      mode: "config",
      item,
      buySource: config.buySource ?? "",
      leadDays: config.leadDays === null ? "" : String(config.leadDays),
      lot: text(config.orderLotQty),
      target: text(config.restockTargetQty),
      backup: config.backupNearby,
      backupLot: text(config.backupLotQty),
      backupNote: config.backupNote ?? "",
      buySide: config.buySide ?? "",
    });
  }

  /** ช่องว่าง = null · พิมพ์ไม่ใช่ตัวเลข = NaN ให้ฝั่งเซิร์ฟเวอร์ปฏิเสธ */
  const usage = (text: string, item: RestockItem | RestockOrder) => (text.trim() === "" ? null : toUsageUnits(Number(text), item.usagePerPurchase));

  async function stop(order: RestockOrder) {
    const partial = order.receivedQty > 0;
    const ok = await confirm({
      title: partial ? "ปิดยอดที่เหลือ?" : "ยกเลิกรายการที่สั่ง?",
      message: partial
        ? `รับ ${order.name} มาแล้ว ${stockQty(order.receivedQty, order)} ที่เหลือจะไม่รออีก`
        : `${order.name} ${stockQty(order.qty, order)} จะกลับไปอยู่กลุ่มต้องสั่งถ้ายังไม่พอ`,
      confirmLabel: partial ? "ปิดยอด" : "ยกเลิกรายการ",
      danger: true,
    });
    if (ok) submit(() => changeRestockOrderAction({ orderId: order.orderId, action: "stop", expectedOn: null }), { text: `หยุดรอ ${order.name} แล้ว` });
  }

  const buyRow = (item: RestockItem) => (
    <li key={item.ingredientId} className="flex flex-wrap items-center justify-between gap-3 p-3">
      <div className="min-w-0">
        <p className="font-semibold text-[var(--ink)]">
          {item.name}{" "}
          <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${item.low === "out" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>
            {item.low === "out" ? "หมด" : "ใกล้หมด"}
          </span>
        </p>
        <p className="mt-0.5 text-xs text-[var(--muted)]">
          เหลือ {stockQty(Math.max(item.level ?? 0, 0), item)}
          {item.minQty !== null && ` · ขั้นต่ำ ${stockQty(item.minQty, item)}`}
          {item.incomingQty > 0 && ` · กำลังมา ${stockQty(item.incomingQty, item)}`}
          {item.supplierName && ` · ${item.supplierName}`}
          {item.source === "supplier" && ` · รอ ${item.leadDays} วัน`}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-[var(--ink)]">
          {item.source === "nearby" ? "ซื้อ" : "สั่ง"} {stockQty(item.buyQty ?? item.lotQty, item)}
        </span>
        {open && (
          <button type="button" className="btn-primary min-h-10 text-sm" disabled={isPending} onClick={() => openOrder(item, item.buyQty ?? item.lotQty, item.source)}>
            สั่งแล้ว
          </button>
        )}
      </div>
    </li>
  );

  const section = (title: string, rows: ReactNode[], hint?: string) =>
    rows.length > 0 && (
      <section className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--ink)]">
          {title} ({rows.length})
        </h2>
        {hint && <p className="text-xs text-[var(--muted)]">{hint}</p>}
        <ul className={`divide-y divide-[var(--border)] overflow-hidden ${cardClass}`}>{rows}</ul>
      </section>
    );

  return (
    <div className="space-y-5">
      {confirmDialog}

      {!sheet.inventoryEnabled && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          สาขานี้ยังไม่ได้เปิดคลังวัตถุดิบ ตั้งวิธีสั่งและวันรอไว้ก่อนได้ การเตือนเริ่มเมื่อเปิดคลังและนับยอดแล้ว
        </p>
      )}

      {message && (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.tone === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {message.text}{" "}
          {message.billLink && (
            <Link href="/costing/purchases" className="font-semibold underline">
              ลงบิลซื้อ
            </Link>
          )}
        </p>
      )}

      {editor && (
        <div className={`space-y-3 p-4 ${cardClass}`}>
          {editor.mode === "order" && (
            <>
              <h3 className="text-base font-semibold text-[var(--ink)]">สั่งแล้ว · {editor.item.name}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={`จำนวน (${editor.item.purchaseUnit})`}>
                  <input className={inputClass} inputMode="decimal" value={editor.qty} onChange={(e) => setEditor({ ...editor, qty: e.target.value })} />
                </Field>
                <Field label="วันที่ของจะถึง">
                  <input className={inputClass} type="date" value={editor.expectedOn} onChange={(e) => setEditor({ ...editor, expectedOn: e.target.value })} />
                </Field>
                <Field label="ได้ของจาก">
                  <select className={inputClass} value={editor.source} onChange={(e) => setEditor({ ...editor, source: e.target.value as BuySource })}>
                    <option value="supplier">{BUY_SOURCE_LABELS.supplier}</option>
                    <option value="nearby">{BUY_SOURCE_LABELS.nearby}</option>
                  </select>
                </Field>
                <Field label="หมายเหตุ (ไม่บังคับ)">
                  <input className={inputClass} maxLength={200} value={editor.note} onChange={(e) => setEditor({ ...editor, note: e.target.value })} />
                </Field>
              </div>
            </>
          )}
          {editor.mode === "receive" && (
            <>
              <h3 className="text-base font-semibold text-[var(--ink)]">รับแล้ว · {editor.order.name}</h3>
              <Field label={`จำนวนที่ได้จริง (${editor.order.purchaseUnit})`}>
                <input className={inputClass} inputMode="decimal" value={editor.qty} onChange={(e) => setEditor({ ...editor, qty: e.target.value })} />
              </Field>
              <p className="text-xs text-[var(--muted)]">ได้ไม่ครบ ส่วนที่เหลือยังรออยู่ · ยอดสต็อกเพิ่มเมื่ออนุมัติบิลซื้อ</p>
            </>
          )}
          {editor.mode === "reschedule" && (
            <>
              <h3 className="text-base font-semibold text-[var(--ink)]">เลื่อนวัน · {editor.order.name}</h3>
              <Field label="วันที่ของจะถึง">
                <input className={inputClass} type="date" value={editor.expectedOn} onChange={(e) => setEditor({ ...editor, expectedOn: e.target.value })} />
              </Field>
            </>
          )}
          {editor.mode === "config" && (
            <>
              <h3 className="text-base font-semibold text-[var(--ink)]">วิธีสั่ง · {editor.item.name}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="ทางหลัก">
                  <select className={inputClass} value={editor.buySource} onChange={(e) => setEditor({ ...editor, buySource: e.target.value as BuySource | "" })}>
                    <option value="">ตามค่ากลาง ({BUY_SOURCE_LABELS[sheet.settings.defaultSource]})</option>
                    <option value="supplier">{BUY_SOURCE_LABELS.supplier}</option>
                    <option value="nearby">{BUY_SOURCE_LABELS.nearby}</option>
                  </select>
                </Field>
                <Field label="รอกี่วัน (รวมวันทำและวันส่ง)">
                  <input className={inputClass} inputMode="numeric" placeholder="ว่าง = ตามผู้ขายประจำ" value={editor.leadDays} onChange={(e) => setEditor({ ...editor, leadDays: e.target.value })} />
                </Field>
                <Field label={`สั่งครั้งละ (${editor.item.purchaseUnit})`}>
                  <input className={inputClass} inputMode="decimal" placeholder="ว่าง = 1" value={editor.lot} onChange={(e) => setEditor({ ...editor, lot: e.target.value })} />
                </Field>
                <Field label={`เติมให้ถึง (${editor.item.purchaseUnit})`}>
                  <input className={inputClass} inputMode="decimal" placeholder="ว่าง = 2 เท่าของขั้นต่ำ" value={editor.target} onChange={(e) => setEditor({ ...editor, target: e.target.value })} />
                </Field>
              </div>
              <label className="flex min-h-11 items-center gap-2 text-sm text-[var(--ink)]">
                <input type="checkbox" className="h-5 w-5" checked={editor.backup} onChange={(e) => setEditor({ ...editor, backup: e.target.checked })} />
                ของหลักมาไม่ทัน ซื้อใกล้ร้านมาใช้แทนได้
              </label>
              {((editor.buySource || sheet.settings.defaultSource) === "nearby" || editor.backup) && (
                <Field label="ใครออกไปซื้อ">
                  <select className={inputClass} value={editor.buySide} onChange={(e) => setEditor({ ...editor, buySide: e.target.value as BuySide | "" })}>
                    <option value="">ดูจากสูตร (ใช้ทั้งสองฝั่ง = {BUY_SIDE_LABELS[buy.sharedSide]})</option>
                    <option value="bar">{BUY_SIDE_LABELS.bar}</option>
                    <option value="kitchen">{BUY_SIDE_LABELS.kitchen}</option>
                  </select>
                </Field>
              )}
              {editor.backup && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={`ซื้อใกล้ร้านครั้งละ (${editor.item.purchaseUnit})`}>
                    <input className={inputClass} inputMode="decimal" placeholder="ว่าง = 1" value={editor.backupLot} onChange={(e) => setEditor({ ...editor, backupLot: e.target.value })} />
                  </Field>
                  <Field label="สิ่งที่ต้องทำกับของสำรอง">
                    <input className={inputClass} maxLength={100} placeholder="เช่น แปะสติกเกอร์" value={editor.backupNote} onChange={(e) => setEditor({ ...editor, backupNote: e.target.value })} />
                  </Field>
                </div>
              )}
            </>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary min-h-11"
              disabled={isPending}
              onClick={() => {
                if (editor.mode === "order") {
                  submit(
                    () =>
                      createRestockOrderAction({
                        ingredientId: editor.item.ingredientId,
                        qty: usage(editor.qty, editor.item) ?? 0,
                        expectedOn: editor.expectedOn || null,
                        source: editor.source,
                        note: editor.note,
                        requestId: editor.requestId,
                      }),
                    { text: `บันทึกว่าสั่ง ${editor.item.name} แล้ว` },
                  );
                } else if (editor.mode === "receive") {
                  submit(() => receiveRestockOrderAction({ orderId: editor.order.orderId, qty: usage(editor.qty, editor.order) ?? 0, requestId: editor.requestId }), {
                    text: `รับ ${editor.order.name} แล้ว ยอดสต็อกจะเพิ่มเมื่ออนุมัติบิลซื้อ`,
                    billLink: true,
                  });
                } else if (editor.mode === "reschedule") {
                  submit(() => changeRestockOrderAction({ orderId: editor.order.orderId, action: "reschedule", expectedOn: editor.expectedOn || null }), {
                    text: `เลื่อนวันของ ${editor.order.name} แล้ว`,
                  });
                } else {
                  submit(
                    () =>
                      saveRestockConfigAction(editor.item.ingredientId, {
                        buySource: editor.buySource || null,
                        leadDays: editor.leadDays.trim() === "" ? null : Number(editor.leadDays),
                        orderLotQty: usage(editor.lot, editor.item),
                        restockTargetQty: usage(editor.target, editor.item),
                        backupNearby: editor.backup,
                        backupLotQty: usage(editor.backupLot, editor.item),
                        backupNote: editor.backupNote,
                        buySide: editor.buySide || null,
                      }),
                    { text: `บันทึกวิธีสั่ง ${editor.item.name} แล้ว` },
                  );
                }
              }}
            >
              บันทึก
            </button>
            <button type="button" className="btn-secondary min-h-11" disabled={isPending} onClick={() => setEditor(null)}>
              ยกเลิก
            </button>
          </div>
        </div>
      )}

      {sheet.inventoryEnabled && supplier.length + nearby.length + count.length + short.length + sheet.orders.length === 0 && (
        <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--muted)]">ตอนนี้ไม่มีอะไรต้องสั่ง</p>
      )}

      {section(BUY_SOURCE_LABELS.supplier, supplier.map(buyRow))}
      {section(BUY_SOURCE_LABELS.nearby, nearby.map(buyRow))}
      {section(
        "จะหมดก่อนของมา",
        short.map((item) => (
          <li key={item.ingredientId} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <div>
              <p className="font-semibold text-[var(--ink)]">{item.name}</p>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                เหลือ {stockQty(Math.max(item.level ?? 0, 0), item)} ของถึง {shortDate(item.short!.expectedOn)} ขาดราว {item.short!.days} วัน
                {item.backupNearby && ` · ซื้อใกล้ร้าน ${stockQty(item.short!.qty, item)}${item.backupNote ? ` (${item.backupNote})` : ""}`}
              </p>
            </div>
            {open && item.backupNearby && (
              <button type="button" className="btn-primary min-h-10 text-sm" disabled={isPending} onClick={() => openOrder(item, item.short!.qty, "nearby")}>
                ซื้อเสริม
              </button>
            )}
          </li>
        )),
      )}
      {section(
        "ต้องนับก่อน",
        count.map((item) => (
          <li key={item.ingredientId} className="p-3 text-sm text-[var(--ink)]">
            {item.name}
            <span className="ml-2 text-xs text-[var(--muted)]">
              {item.countedAt ? `นับล่าสุด ${new Date(item.countedAt).toLocaleDateString("th-TH", { day: "numeric", month: "short" })}` : "ยังไม่เคยนับ"}
            </span>
          </li>
        )),
        "ยอดเก่าเกินรอบนับ จึงยังไม่บอกจำนวนที่ต้องซื้อ",
      )}
      {section(
        "สั่งแล้ว รอของเข้า",
        sheet.orders.map((order) => (
          <li key={order.orderId} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <div className="min-w-0">
              <p className="font-semibold text-[var(--ink)]">
                {order.name} {stockQty(order.qty, order)}
                {order.overdueDays > 0 && (
                  <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">เลยกำหนด {order.overdueDays} วัน</span>
                )}
              </p>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                ถึง {shortDate(order.expectedOn)} · {order.supplierName ?? BUY_SOURCE_LABELS[order.source]}
                {order.receivedQty > 0 && ` · รับแล้ว ${stockQty(order.receivedQty, order)}`}
                {order.note && ` · ${order.note}`}
              </p>
            </div>
            {open && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary min-h-10 text-sm"
                  disabled={isPending}
                  onClick={() => {
                    setMessage(null);
                    setEditor({
                      mode: "receive",
                      order,
                      qty: String(toPurchaseUnits(Math.max(order.qty - order.receivedQty, 0), order.usagePerPurchase)),
                      requestId: crypto.randomUUID(),
                    });
                  }}
                >
                  รับแล้ว
                </button>
                <button type="button" className="btn-secondary min-h-10 text-sm" disabled={isPending} onClick={() => setEditor({ mode: "reschedule", order, expectedOn: order.expectedOn })}>
                  เลื่อนวัน
                </button>
                <button type="button" className="btn-secondary min-h-10 text-sm" disabled={isPending} onClick={() => void stop(order)}>
                  {order.receivedQty > 0 ? "ปิดยอดที่เหลือ" : "ยกเลิก"}
                </button>
              </div>
            )}
          </li>
        )),
      )}

      <section className={`space-y-3 p-4 ${cardClass}`}>
        <h2 className="text-base font-semibold text-[var(--ink)]">การแจ้งเตือน</h2>
        <p className="text-xs text-[var(--muted)]">
          ส่งเข้ามือถือของเจ้าของและแอดมิน เมื่อนับแล้วถึงขั้นต่ำหรือหมด และสรุปตอนเช้าว่าต้องซื้ออะไร · เปิด LINE หรือ Telegram เพิ่มได้ในหน้าตั้งค่าแจ้งเตือน
        </p>
        {sheet.canConfigure ? (
          <>
            <label className="flex min-h-11 items-center gap-2 text-sm text-[var(--ink)]">
              <input type="checkbox" className="h-5 w-5" checked={settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} />
              เปิดการแจ้งเตือนของสาขานี้
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="เวลาส่งสรุปเช้า (ว่าง = ไม่ส่ง)">
                <input className={inputClass} type="time" value={settings.summaryTime ?? ""} onChange={(e) => setSettings({ ...settings, summaryTime: e.target.value || null })} />
              </Field>
              <Field label="ถ้าไม่ได้ตั้งรายตัว ได้ของโดย">
                <select className={inputClass} value={settings.defaultSource} onChange={(e) => setSettings({ ...settings, defaultSource: e.target.value as BuySource })}>
                  <option value="supplier">{BUY_SOURCE_LABELS.supplier}</option>
                  <option value="nearby">{BUY_SOURCE_LABELS.nearby}</option>
                </select>
              </Field>
            </div>
            <button
              type="button"
              className="btn-primary min-h-11"
              disabled={isPending}
              onClick={() => submit(() => saveRestockSettingsAction(settings), { text: settings.enabled ? "เปิดการแจ้งเตือนแล้ว" : "บันทึกแล้ว การแจ้งเตือนปิดอยู่" })}
            >
              บันทึกการแจ้งเตือน
            </button>
          </>
        ) : (
          <p className="text-sm text-[var(--ink)]">{sheet.settings.enabled ? "เปิดอยู่" : "ปิดอยู่"} · เจ้าของหรือแอดมินเปลี่ยนได้</p>
        )}
      </section>

      <BuyListSettings buy={buy} canConfigure={sheet.canConfigure} disabled={isPending} onSave={(next) => submit(() => saveBuySettingsAction(next), { text: next.enabled ? "เปิดรายการออกไปซื้อแล้ว" : "บันทึกแล้ว รายการออกไปซื้อปิดอยู่" })} />

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[var(--ink)]">วิธีสั่งและขั้นต่ำของแต่ละอย่าง</h2>
          {canEdit && unsetWithSuggestion.length > 0 && (
            <button
              type="button"
              className="btn-secondary min-h-10 text-sm"
              disabled={isPending}
              onClick={() =>
                submit(() => applySuggestedMinimumsAction(unsetWithSuggestion.map((item) => ({ ingredientId: item.ingredientId, minQty: item.suggestedMin! }))), {
                  text: `ตั้งขั้นต่ำที่แนะนำให้ ${unsetWithSuggestion.length} รายการแล้ว แก้ทีหลังได้`,
                })
              }
            >
              ใช้ขั้นต่ำที่แนะนำกับ {unsetWithSuggestion.length} รายการที่ยังไม่ตั้ง
            </button>
          )}
        </div>
        <p className="text-xs text-[var(--muted)]">ค่าแนะนำ = ใช้เฉลี่ยต่อวันจากยอดขาย 30 วัน × (วันรอ + วันสำรอง) · ขั้นต่ำที่ตั้งเองไม่ถูกเขียนทับ</p>
        <ul className={`divide-y divide-[var(--border)] overflow-hidden ${cardClass}`}>
          {sheet.items.map((item) => {
            const suggested = item.suggestedMin !== null && item.suggestedMin > 0 && item.suggestedMin !== item.minQty ? item.suggestedMin : null;
            return (
              <li key={item.ingredientId} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--ink)]">{item.name}</p>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">
                    {BUY_SOURCE_LABELS[item.source]} · รอ {item.leadDays} วัน · ขั้นต่ำ {item.minQty === null ? "ยังไม่ตั้ง" : stockQty(item.minQty, item)}
                    {suggested !== null && ` · แนะนำ ${stockQty(suggested, item)}`}
                    {item.backupNearby && " · มีทางสำรอง"}
                  </p>
                </div>
                {canEdit && (
                  <div className="flex gap-2">
                    {suggested !== null && (
                      <button
                        type="button"
                        className="btn-secondary min-h-10 text-sm"
                        disabled={isPending}
                        onClick={() => submit(() => applySuggestedMinimumsAction([{ ingredientId: item.ingredientId, minQty: suggested }]), { text: `ตั้งขั้นต่ำ ${item.name} แล้ว` })}
                      >
                        ใช้ค่าแนะนำ
                      </button>
                    )}
                    <button type="button" className="btn-secondary min-h-10 text-sm" disabled={isPending} onClick={() => openConfig(item)}>
                      วิธีสั่ง
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

/** ให้ของที่ซื้อใกล้ร้านไปขึ้นในเช็กลิสต์เปิดร้านของพนักงาน */
function BuyListSettings({ buy, canConfigure, disabled, onSave }: { buy: BuySettingsSheet; canConfigure: boolean; disabled: boolean; onSave: (next: BuySettings) => void }) {
  const [draft, setDraft] = useState<BuySettings>({ enabled: buy.enabled, sharedSide: buy.sharedSide, barTemplateId: buy.barTemplateId, kitchenTemplateId: buy.kitchenTemplateId });
  const nameOf = (id: string | null) => buy.templates.find((template) => template.id === id)?.name;
  const template = (side: BuySide) => {
    const key = side === "bar" ? "barTemplateId" : "kitchenTemplateId";
    const auto = nameOf(side === "bar" ? buy.autoBarTemplateId : buy.autoKitchenTemplateId);
    return (
      <Field label={`รายการของฝั่ง${BUY_SIDE_LABELS[side]} ขึ้นในเช็กลิสต์`}>
        <select className={inputClass} value={draft[key] ?? ""} onChange={(e) => setDraft({ ...draft, [key]: e.target.value || null })}>
          <option value="">เลือกให้เอง{draft[key] === null && auto ? ` (${auto})` : ""}</option>
          {buy.templates.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
              {option.area && ` · ${option.area}`}
            </option>
          ))}
        </select>
      </Field>
    );
  };
  return (
    <section className={`space-y-3 p-4 ${cardClass}`}>
      <h2 className="text-base font-semibold text-[var(--ink)]">รายการออกไปซื้อของพนักงาน</h2>
      <p className="text-xs text-[var(--muted)]">
        ของที่ซื้อใกล้ร้านขึ้นในเช็กลิสต์เปิดร้าน พนักงานติ๊กพร้อมจำนวนและราคาจริง แล้วเป็นบิลซื้อรออนุมัติ · ยังไม่ซื้อก็ยกไปวันถัดไป
      </p>
      {!canConfigure ? (
        <p className="text-sm text-[var(--ink)]">{buy.enabled ? "เปิดอยู่" : "ปิดอยู่"} · เจ้าของหรือแอดมินเปลี่ยนได้</p>
      ) : (
        <>
          {!buy.opsEnabled && (
            <p className="text-sm text-amber-900">
              ต้องเปิดระบบงานหน้าร้านก่อน{" "}
              <Link href="/ops/templates" className="font-semibold underline">
                ตั้งค่าเช็กลิสต์
              </Link>
            </p>
          )}
          <label className="flex min-h-11 items-center gap-2 text-sm text-[var(--ink)]">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={draft.enabled}
              disabled={!buy.opsEnabled && !draft.enabled}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
            />
            เปิดรายการออกไปซื้อของสาขานี้
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {template("bar")}
            {template("kitchen")}
            <Field label="ของที่ใช้ทั้งสองฝั่ง ให้ใครซื้อ">
              <select className={inputClass} value={draft.sharedSide} onChange={(e) => setDraft({ ...draft, sharedSide: e.target.value as BuySide })}>
                <option value="bar">{BUY_SIDE_LABELS.bar}</option>
                <option value="kitchen">{BUY_SIDE_LABELS.kitchen}</option>
              </select>
            </Field>
          </div>
          <button type="button" className="btn-primary min-h-11" disabled={disabled} onClick={() => onSave(draft)}>
            บันทึกรายการออกไปซื้อ
          </button>
        </>
      )}
    </section>
  );
}
