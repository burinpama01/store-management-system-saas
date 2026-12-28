"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BusinessMode } from "@/modules/onboarding/setup-profile";
import { templatesForMode, TEMPLATE_VERSION, applySuggestedMarkup, type MarkupMode } from "@/modules/onboarding/menu-templates";
import { importMenuTemplateAction } from "./actions";

type Row = { index: number; name: string; price: string; selected: boolean };
export function MenuTemplatePicker({ storeId, mode }: { storeId: string; mode: BusinessMode }) {
  const options = templatesForMode(mode);
  const router = useRouter();
  const [id, setId] = useState<string>("");
  const [rows, setRows] = useState<Row[]>([]);
  const [result, setResult] = useState<{ added: number; skipped: number } | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [markupMode, setMarkupMode] = useState<MarkupMode>("percent");
  const [markupAmount, setMarkupAmount] = useState("");
  const [markupNotice, setMarkupNotice] = useState("");
  const template = options.find((t) => t.id === id);
  const selected = rows.filter((r) => r.selected);
  const valid = selected.length > 0 && selected.every((r) => r.name.trim() && r.price.trim() && Number.isFinite(Number(r.price)) && Number(r.price) >= 0);
  function pick(templateId: string) {
    const next = options.find((t) => t.id === templateId);
    setId(templateId);
    setRows(next?.items.map((item, index) => ({ index, name: item.name, price: String(item.price), selected: true })) ?? []);
    setResult(null);
    setError("");
    setMarkupAmount("");
    setMarkupNotice("");
  }
  function change(index: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => r.index === index ? { ...r, ...patch } : r));
    setResult(null);
  }
  function applyMarkup() {
    if (!template || !markupAmount.trim() || !selected.length) return;
    const next = selected.map((r) => ({ index: r.index, price: applySuggestedMarkup(template.items[r.index].price, markupMode, Number(markupAmount)) }));
    if (next.some((r) => r.price === null)) {
      setError("ระบุจำนวนเพิ่มที่ถูกต้อง (ไม่ติดลบ ไม่เกิน 2 ตำแหน่ง และราคาสุดท้ายไม่เกิน 999,999 บาท)");
      return;
    }
    const prices = new Map(next.map((r) => [r.index, String(r.price)]));
    setRows((prev) => prev.map((r) => prices.has(r.index) ? { ...r, price: prices.get(r.index)! } : r));
    setError("");
    setResult(null);
    setMarkupNotice(`ปรับราคา ${next.length} รายการแล้ว สามารถแก้ทีละรายการต่อได้`);
  }
  function submit() {
    if (!valid || !template) return;
    setError("");
    startTransition(async () => {
      try {
      const response = await importMenuTemplateAction({
        storeId, templateId: template.id, version: TEMPLATE_VERSION,
        items: selected.map(({ index, name, price }) => ({ index, name, price: Number(price) })),
      });
      if (!response.ok) { setError(response.error); return; }
      setResult({ added: response.added, skipped: response.skipped });
      router.refresh();
      } catch { setError("ไม่สามารถยืนยันผลนำเข้า กรุณาลองใหม่ ระบบจะไม่สร้างรายการเดิมซ้ำ"); }
    });
  }
  if (options.length === 0) return null;
  return (
    <section className="mt-6 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5" aria-labelledby="quick-start-title">
      <span className="badge badge-brand">เริ่มขายเร็ว</span>
      <h2 id="quick-start-title" className="mt-2 text-xl font-extrabold text-[var(--ink)]">เลือกชุดเมนูสำเร็จรูป</h2>
      <p className="mt-1 text-sm text-[var(--muted)]">เทมเพลตกลางของ StoreOS พร้อมราคาแนะนำของระบบ ปรับชื่อ ราคา และเลือกรายการก่อนนำเข้าได้ ไม่มีการเปิดขายออนไลน์อัตโนมัติ</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {options.map((t) => (
          <button key={t.id} type="button" aria-pressed={id === t.id} disabled={pending} onClick={() => pick(t.id)}
            className={`min-h-14 rounded-[var(--radius-md)] border p-3 text-left ${id === t.id ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)]" : "border-[var(--border)]"}`}>
            <span className="block font-bold">{t.title} · {t.items.length} รายการ</span>
            <span className="text-xs text-[var(--muted)]">{t.description}</span>
          </button>
        ))}
      </div>
      {template && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold">ตรวจเมนู · เลือก {selected.length}/{rows.length}</p>
            <div className="flex gap-2">
              <button type="button" disabled={pending} onClick={() => { setResult(null); setRows((prev) => prev.map((r) => ({ ...r, selected: true }))); }} className="btn-secondary min-h-11">เลือกทั้งหมด</button>
              <button type="button" disabled={pending} onClick={() => { setResult(null); setRows((prev) => prev.map((r) => ({ ...r, selected: false }))); }} className="btn-secondary min-h-11">ไม่เลือก</button>
            </div>
          </div>
          <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--canvas)] p-3">
            <p className="font-bold">ปรับราคาของรายการที่เลือก</p>
            <p className="mt-1 text-xs text-[var(--muted)]">คำนวณจากราคาแนะนำเดิม ไม่บวกทบ ไม่เปลี่ยนราคาตัวเลือก และจะทับเฉพาะราคาฐานที่แก้ไว้ของรายการที่เลือก</p>
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[auto_minmax(7rem,1fr)_auto]">
              <div className="col-span-2 flex gap-1 sm:col-span-1" aria-label="วิธีปรับราคา">
                <button type="button" disabled={pending} aria-pressed={markupMode === "percent"} onClick={() => { setMarkupMode("percent"); setMarkupNotice(""); }} className={`btn-secondary min-h-11 ${markupMode === "percent" ? "!border-[var(--tenant-primary)] !bg-[var(--tenant-primary-soft)]" : ""}`}>เพิ่ม %</button>
                <button type="button" disabled={pending} aria-pressed={markupMode === "baht"} onClick={() => { setMarkupMode("baht"); setMarkupNotice(""); }} className={`btn-secondary min-h-11 ${markupMode === "baht" ? "!border-[var(--tenant-primary)] !bg-[var(--tenant-primary-soft)]" : ""}`}>เพิ่ม ฿</button>
              </div>
              <label className="min-w-0 text-xs text-[var(--muted)]">จำนวนที่เพิ่ม ({markupMode === "percent" ? "%" : "บาท"})
                <input className="min-h-11 w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] px-2 text-sm" type="number" min="0" step="0.01" inputMode="decimal" aria-label="จำนวนที่เพิ่ม" value={markupAmount} disabled={pending} onChange={(e) => { setMarkupAmount(e.target.value); setMarkupNotice(""); }} />
              </label>
              <button type="button" className="btn-primary min-h-11" disabled={pending || !markupAmount.trim() || !selected.length} onClick={applyMarkup}>ปรับราคาที่เลือก</button>
            </div>
            <button type="button" className="mt-2 text-sm font-bold underline" disabled={pending || !selected.length} onClick={() => { setRows(prev => prev.map(r => r.selected ? {...r, price:String(template.items[r.index].price)} : r)); setResult(null); setMarkupNotice("คืนราคาแนะนำของรายการที่เลือกแล้ว"); setError(""); }}>คืนราคาแนะนำ</button>
            {markupNotice && <p className="mt-2 text-sm text-[var(--ink-2)]" aria-live="polite">{markupNotice}</p>}
          </div>
          {Array.from(new Set(template.items.map((item) => item.category))).map((category) => (
            <details key={category} open={category === template.items[0].category} className="rounded-[var(--radius-md)] border border-[var(--border)] p-3">
              <summary className="min-h-11 cursor-pointer font-bold">{category} ({rows.filter((r) => template.items[r.index].category === category && r.selected).length}/{rows.filter((r) => template.items[r.index].category === category).length})</summary>
              {rows.filter((r) => template.items[r.index].category === category).map((row) => {
                const item = template.items[row.index];
                return (
                  <div key={row.index} className="grid grid-cols-[auto_minmax(0,1fr)_6rem] items-start gap-2 border-t border-[var(--border)] py-3">
                    <input type="checkbox" className="mt-3 h-5 w-5" aria-label={`เลือก ${item.name}`} checked={row.selected} disabled={pending} onChange={(e) => change(row.index, { selected: e.target.checked })} />
                    <div className="min-w-0">
                      <input className="min-h-11 w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] px-2 text-sm" maxLength={120} aria-label={`ชื่อ ${item.name}`} value={row.name} disabled={!row.selected || pending} onChange={(e) => change(row.index, { name: e.target.value })} />
                      {((item.groups?.length ?? 0) > 0 || (item.variants?.length ?? 0) > 0) && <details className="mt-1 text-xs text-[var(--muted)]">
                        <summary className="cursor-pointer">{(item.groups?.length ?? 0) + (item.variants?.length ? 1 : 0)} กลุ่มตัวเลือก (ราคาเพิ่มจากราคาฐาน)</summary>
                        {item.variants?.map((v) => <p key={v.name}>{v.name} +฿{v.adjustment}</p>)}
                        {item.groups?.map((g) => <p key={g.name}>{g.name}{g.required ? " (ต้องเลือก)" : ""}: {g.options.map((o) => `${o.name} (+฿${o.adjustment})`).join(", ")}</p>)}
                      </details>}
                    </div>
                    <label className="text-xs text-[var(--muted)]">ราคา (฿)<input className="min-h-11 w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface)] px-2 text-sm" type="number" min="0" max="999999" step="0.01" inputMode="decimal" aria-label={`ราคา ${item.name}`} value={row.price} disabled={!row.selected || pending} onChange={(e) => change(row.index, { price: e.target.value })} /><span className="block mt-1 text-[10px]">แนะนำ ฿{item.price}</span></label>
                  </div>
                );
              })}
            </details>
          ))}
          {error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {result && <div role="status" className="rounded border border-green-200 bg-green-50 p-3 text-green-900">เพิ่มแล้ว {result.added} รายการ · ข้ามรายการเดิม {result.skipped} รายการ <Link className="font-bold underline" href="/pos">เปิด POS</Link></div>}
          <div className="sticky bottom-0 z-10 border-t border-[var(--border)] bg-[var(--surface)] py-2"><button type="button" className="btn-primary min-h-11 w-full" disabled={!valid || pending || !!result} onClick={submit}>{pending ? "กำลังนำเข้า..." : `ยืนยันนำเข้า ${selected.length} รายการ`}</button></div>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-3 text-sm"><Link className="font-bold underline" href="/catalog">ข้ามและเพิ่มเมนูเอง / สแกนเมนู</Link><Link className="font-bold underline" href="/pos">ไปหน้าขาย</Link></div>
    </section>
  );
}
