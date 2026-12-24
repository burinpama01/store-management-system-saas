"use client";

import { useState, useTransition } from "react";
import { MAX_DELIVERY_APPS, parseDeliveryAppInput, percentOfBaht, type DeliveryApp } from "@/modules/delivery-apps/gp";
import { Button, useConfirm } from "@/shared/components/ui";
import { removeDeliveryAppAction, saveDeliveryAppAction } from "./actions";

const EXAMPLE_BILL = 285;
const EMPTY = { id: null as string | null, name: "", gpPercent: "" };
const baht = (value: number) => `฿${value.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function DeliveryAppsManager({ apps }: { apps: DeliveryApp[] }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const { confirm, confirmDialog } = useConfirm();
  const parsed = parseDeliveryAppInput({ name: form.name || "x", gpPercent: form.gpPercent });
  const exampleGp = parsed.ok ? percentOfBaht(EXAMPLE_BILL, parsed.gpPercent) : null;
  const full = !form.id && apps.length >= MAX_DELIVERY_APPS;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(null);
    startTransition(async () => {
      const result = await saveDeliveryAppAction(form).catch(() => ({ error: "เชื่อมต่อไม่ได้ ยังไม่ได้บันทึก กรุณาลองใหม่" }));
      if (result.error) {
        setError(result.error);
        return;
      }
      setSaved(`บันทึก ${form.name.trim()} แล้ว`);
      setForm(EMPTY);
    });
  }

  async function remove(app: DeliveryApp) {
    const ok = await confirm({
      title: `เอา ${app.name} ออก?`,
      message: "ปุ่มนี้จะหายจากหน้าขาย บิลและรายงานเก่ายังอยู่ครบ",
      confirmLabel: "เอาออก",
      cancelLabel: "ไม่เอาออก",
    });
    if (!ok) return;
    setError(null);
    setSaved(null);
    startTransition(async () => {
      const result = await removeDeliveryAppAction(app.id).catch(() => ({ error: "เชื่อมต่อไม่ได้ ยังไม่ได้เอาออก กรุณาลองใหม่" }));
      if (result.error) setError(result.error);
      else if (form.id === app.id) setForm(EMPTY);
    });
  }

  return (
    <div className="space-y-4">
      {confirmDialog}
      <div className="rounded-lg border border-gray-200 bg-white">
        {apps.length === 0 ? (
          <p className="p-4 text-sm text-gray-600">ยังไม่มีแอป เพิ่มแอปแรกด้านล่าง เช่น Foodman 16%</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {apps.map((app) => (
              <li key={app.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1 break-words text-sm font-semibold text-gray-900">
                  {app.name} <span className="font-normal tabular-nums text-gray-600">หัก {app.gpPercent}%</span>
                </span>
                <Button
                  variant="secondary"
                  disabled={isPending}
                  aria-label={`แก้ไข ${app.name}`}
                  onClick={() => {
                    setForm({ id: app.id, name: app.name, gpPercent: String(app.gpPercent) });
                    setError(null);
                    setSaved(null);
                  }}
                >
                  แก้ไข
                </Button>
                <Button variant="secondary" disabled={isPending} aria-label={`เอา ${app.name} ออก`} onClick={() => void remove(app)}>
                  เอาออก
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form onSubmit={submit} className="space-y-3 rounded-lg border border-gray-200 bg-white p-4">
        <p className="text-sm font-semibold text-gray-900">{form.id ? "แก้ไขแอป" : "เพิ่มแอป"}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm text-gray-700">
            ชื่อแอป
            <input
              className="form-input mt-1 w-full"
              value={form.name}
              maxLength={40}
              placeholder="เช่น Foodman"
              disabled={full}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label className="block text-sm text-gray-700">
            ค่า GP ที่ถูกหัก (%)
            <input
              className="form-input mt-1 w-full tabular-nums"
              value={form.gpPercent}
              inputMode="decimal"
              autoComplete="off"
              placeholder="เช่น 16 หรือ 32.10"
              disabled={full}
              onChange={(event) => setForm({ ...form, gpPercent: event.target.value })}
            />
          </label>
        </div>
        <p className="text-sm tabular-nums text-gray-600" aria-live="polite">
          {exampleGp === null
            ? "ใส่ค่า GP แล้วระบบจะแสดงตัวอย่างยอดที่ร้านได้รับ"
            : `ตัวอย่าง บิล ${baht(EXAMPLE_BILL)} แอปหัก ${baht(exampleGp)} ร้านได้รับ ${baht(EXAMPLE_BILL - exampleGp)}`}
        </p>
        {full && <p className="text-sm text-gray-600">เพิ่มได้ไม่เกิน {MAX_DELIVERY_APPS} แอปต่อสาขา</p>}
        {error && <p className="alert-danger" role="alert">{error}</p>}
        {saved && <p className="text-sm font-semibold text-green-700" role="status">{saved}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" loading={isPending} loadingText="กำลังบันทึก..." disabled={full}>
            {form.id ? "บันทึกการแก้ไข" : "เพิ่มแอป"}
          </Button>
          {form.id && (
            <Button type="button" variant="secondary" disabled={isPending} onClick={() => setForm(EMPTY)}>
              ยกเลิกการแก้ไข
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
