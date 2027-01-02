"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { needsApproval } from "@/modules/purchasing/access-policy";
import {
  changeBillUnit,
  changeSize,
  checkBillLines,
  chooseTarget,
  countRepeatedLines,
  emptyBillLine,
  isBlankLine,
  lineIngredientId,
  linesFromScan,
  mergeScannedLines,
  pickKnownSize,
  suggestLine,
  toPurchaseLine,
  type BillLineDraft,
  type FormIngredient,
} from "@/modules/purchasing/bill-draft";
import { buildBillMemory, knownSizes, type RememberedLine } from "@/modules/purchasing/bill-match";
import {
  BILL_STATUS_LABELS,
  EVIDENCE_KINDS,
  EVIDENCE_LABELS,
  type EvidenceKind,
  type ExpenseCategory,
  type PayMethod,
  type PurchaseBill,
} from "@/modules/purchasing/types";
import { billTotals, photoRequired } from "@/modules/purchasing/validate";
import { postPurchaseBillAction } from "../costing/purchase-actions";
import { BillLineExtras, BillWarnings } from "../costing/purchases/BillLineExtras";
import { BillPhotoPicker, type PickedPhoto } from "../costing/purchases/BillPhotoPicker";
import { ScanBillButton, mergedScanNote } from "../costing/purchases/ScanBillButton";
import type { ScannedBillDraft } from "@/modules/purchasing/bill-scan";

const inputClass = "min-h-11 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-[16px] text-[var(--ink)]";
const money = (v: number) => v.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const emptyLine = () => ({ ...emptyBillLine(), qty: "1" });
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
const PAY_OPTIONS = [
  ["cash", "จ่ายเงินสดจากลิ้นชัก"],
  ["transfer", "โอนแล้ว"],
  ["unpaid", "ยังไม่จ่าย"],
] as const;

export function SubmitBillForm({
  ingredients,
  categories,
  remembered,
  stockOn,
  expenseMode,
  myBills,
  role,
}: {
  ingredients: FormIngredient[];
  categories: ExpenseCategory[];
  remembered: RememberedLine[];
  stockOn: boolean;
  expenseMode: boolean;
  myBills: PurchaseBill[];
  role: string;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<EvidenceKind>("handwritten");
  const [supplierName, setSupplierName] = useState("");
  const [matchedSupplier, setMatchedSupplier] = useState<{ id: string; name: string } | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState(today());
  const [lines, setLines] = useState<BillLineDraft[]>([emptyLine()]);
  const [pay, setPay] = useState<"cash" | "transfer" | "unpaid">("cash");
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [discount, setDiscount] = useState("0");
  const [vat, setVat] = useState("0");
  const [source, setSource] = useState<"manual" | "ai">("manual");
  const [scanNote, setScanNote] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();
  const totals = billTotals(lines.map((l) => ({ lineTotal: Number(l.lineTotal) || 0 })), Number(discount) || 0, Number(vat) || 0);
  const ingById = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const categoryIds = useMemo(() => new Set(categories.map((c) => c.id)), [categories]);
  const memory = useMemo(() => buildBillMemory(remembered), [remembered]);
  const needsPhoto = photoRequired({ expenseMode, kind, total: totals.total });
  const pendingApproval = needsApproval(role, kind);

  const supplier = supplierName.trim() || null;
  const updateLine = (i: number, change: (l: BillLineDraft) => BillLineDraft) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...change(l), issue: false } : l)));

  function applyScan({ photo, draft, error }: { photo: PickedPhoto; draft: ScannedBillDraft | null; error: string | null }) {
    if (photo.id) setPhotos((ps) => (ps.some((p) => p.id === photo.id) ? ps : [...ps, photo]));
    if (error || !draft) {
      setScanNote({ tone: "error", text: `${error ?? "AI อ่านบิลไม่สำเร็จ"}${photo.id ? " · รูปแนบไว้แล้ว กรอกรายการเองต่อได้" : ""}` });
      return;
    }
    if (!draft.isBill) {
      setScanNote({ tone: "error", text: `AI: รูปนี้ไม่ใช่บิลซื้อ (${draft.notBillReason ?? "ไม่พบยอดเงิน"}) — รูปแนบไว้แล้ว กรอกเองได้` });
      return;
    }
    const scanned = linesFromScan(draft, ingById, memory);
    const merging = lines.some((l) => !isBlankLine(l));
    const nextDiscount = merging ? Math.max(Number(discount) || 0, draft.discount) : draft.discount;
    const nextVat = merging ? Math.max(Number(vat) || 0, draft.vatAmount) : draft.vatAmount;
    setSource("ai");
    setWarnings([]);
    if (!merging) {
      setKind(draft.evidenceKind);
      setBillNo(draft.billNo ?? "");
      if (draft.billDate) setBillDate(draft.billDate);
    } else if (!billNo) setBillNo(draft.billNo ?? "");
    if ((!merging || !supplierName.trim()) && draft.supplierLabel) {
      setSupplierName(draft.supplierLabel);
      setMatchedSupplier(draft.supplierId ? { id: draft.supplierId, name: draft.supplierLabel } : null);
    }
    setDiscount(String(nextDiscount));
    setVat(String(nextVat));
    if (draft.paymentHint === "credit") setPay("unpaid");
    const merged = mergeScannedLines(lines, scanned);
    setLines(merged);
    setScanNote(mergedScanNote(draft, { merging, repeated: countRepeatedLines(lines, scanned), total: billTotals(merged.map((l) => ({ lineTotal: Number(l.lineTotal) || 0 })), nextDiscount, nextVat).total }));
  }

  function submit(confirmed: string[] = []) {
    if (needsPhoto && photos.length === 0) return setMessage({ tone: "error", text: expenseMode ? "บิลเกิน 100 บาทต้องแนบรูปอย่างน้อย 1 รูป" : "ถ่ายรูปบิลเขียนมือแนบอย่างน้อย 1 รูป" });
    const filled = lines.filter((l) => !isBlankLine(l));
    const problem = checkBillLines(filled);
    if (problem) return setMessage({ tone: "error", text: problem });
    setMessage(null);
    setWarnings([]);
    startTransition(async () => {
      const result = await postPurchaseBillAction({
        supplierId: matchedSupplier && matchedSupplier.name === supplierName ? matchedSupplier.id : null,
        supplierName: supplierName || null,
        billNo: billNo || null,
        billDate,
        evidenceKind: kind,
        discount: Number(discount) || 0,
        vatAmount: Number(vat) || 0,
        total: totals.total,
        paymentStatus: pay === "unpaid" ? "unpaid" : "paid",
        paymentMethod: pay === "unpaid" ? null : (pay as PayMethod),
        dueDate: null,
        note: note || null,
        source,
        imageIds: photos.map((p) => p.id),
        lines: filled.map((l) => toPurchaseLine(l, ingById)),
      }, confirmed);
      if (result.error) return setMessage({ tone: "error", text: result.error });
      if (result.warnings) return setWarnings(result.warnings);
      setMessage({
        tone: "ok",
        text: result.status === "pending" ? `ส่งบิล ${money(totals.total)} บาทแล้ว — รออนุมัติ` : `บันทึกบิล ${money(totals.total)} บาท${stockOn ? " และรับเข้าคลังแล้ว" : " และอัปเดตราคาแล้ว"}`,
      });
      setSupplierName("");
      setMatchedSupplier(null);
      setBillNo("");
      setLines([emptyLine()]);
      setNote("");
      setPhotos([]);
      setDiscount("0");
      setVat("0");
      setSource("manual");
      setScanNote(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {message && (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.tone === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {message.text}
        </p>
      )}
      <div className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <ScanBillButton onScanned={applyScan} />
        {scanNote && (
          <p className={`rounded-lg px-3 py-2 text-sm ${scanNote.tone === "ok" ? "bg-green-50 text-green-800" : scanNote.tone === "warn" ? "border border-amber-200 bg-amber-50 text-amber-900" : "bg-red-50 text-red-700"}`}>
            {scanNote.text}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {EVIDENCE_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`min-h-10 rounded-full border px-3 text-sm ${kind === k ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary)] text-[var(--tenant-on-primary)]" : "border-[var(--border)]"}`}
            >
              {EVIDENCE_LABELS[k]}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm">
            <span className="text-[var(--muted)]">ซื้อจาก (ร้าน/แผงตลาด)</span>
            <input className={inputClass} maxLength={120} value={supplierName} onChange={(e) => setSupplierName(e.target.value)} placeholder="เช่น ตลาดสดเช้า แผงป้าแดง" />
          </label>
          <label className="block text-sm">
            <span className="text-[var(--muted)]">เลขที่บิล (ถ้ามี)</span>
            <input className={inputClass} maxLength={60} value={billNo} onChange={(e) => setBillNo(e.target.value)} />
          </label>
          <label className="block text-sm">
            <span className="text-[var(--muted)]">วันที่ซื้อ</span>
            <input type="date" className={inputClass} value={billDate} onChange={(e) => setBillDate(e.target.value)} />
          </label>
        </div>
        <div className="space-y-2">
          {lines.map((l, i) => {
            const ing = l.target.startsWith("i:") ? ingById.get(l.target.slice(2)) : undefined;
            return (
              <div
                key={l.key}
                className={`space-y-2 rounded-lg border p-2 ${l.issue || l.needsConfirm ? "border-amber-400 bg-amber-50" : !l.target && source === "ai" ? "border-red-300" : "border-[var(--border)]"}`}
              >
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_80px_110px_auto]">
                <select aria-label="วัตถุดิบหรือหมวด" className={inputClass} value={l.target} onChange={(e) => updateLine(i, (x) => chooseTarget(x, e.target.value, supplier, ingById, memory))}>
                  <option value="">เลือกวัตถุดิบ / หมวดค่าใช้จ่าย</option>
                  <optgroup label={stockOn ? "วัตถุดิบ (เข้าคลังเมื่ออนุมัติ)" : "วัตถุดิบ (อัปเดตราคาเมื่ออนุมัติ)"}>
                    {ingredients.map((it) => (
                      <option key={it.id} value={`i:${it.id}`}>
                        {it.name}
                        {it.purchaseUnit ? ` (${it.purchaseUnit})` : ""}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="ค่าใช้จ่ายอื่น">
                    {categories.map((c) => (
                      <option key={c.id} value={`c:${c.id}`}>{c.name}</option>
                    ))}
                  </optgroup>
                </select>
                <input aria-label="ชื่อของ" className={inputClass} placeholder="ชื่อของในบิล" maxLength={200} value={l.rawName} onChange={(e) => updateLine(i, (x) => ({ ...x, rawName: e.target.value }))} onBlur={() => setLines((ls) => ls.map((x, j) => (j === i ? suggestLine(x, supplier, ingById, categoryIds, memory) : x)))} />
                <input aria-label="จำนวน" className={inputClass} inputMode="decimal" placeholder="จำนวน" value={l.qty} onChange={(e) => updateLine(i, (x) => ({ ...x, qty: e.target.value }))} />
                <input aria-label="ยอดเงิน" className={inputClass} inputMode="decimal" placeholder="บาท" value={l.lineTotal} onChange={(e) => updateLine(i, (x) => ({ ...x, lineTotal: e.target.value }))} />
                <button type="button" className="btn-secondary min-h-11 text-sm" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  ลบ
                </button>
                </div>
                <BillLineExtras
                  line={l}
                  ingredient={ing}
                  onUnitChange={(unit) => updateLine(i, (x) => changeBillUnit(x, unit, supplier, ingById, memory))}
                  sizes={lineIngredientId(l) ? knownSizes(remembered, lineIngredientId(l) as string) : []}
                  onSizeChange={(size, unit) => updateLine(i, (x) => changeSize(x, size, unit, ingById))}
                  onPickSize={(known) => updateLine(i, (x) => pickKnownSize(x, known))}
                  onConfirm={() => updateLine(i, (x) => ({ ...x, needsConfirm: false }))}
                />
              </div>
            );
          })}
          <button type="button" className="btn-secondary min-h-10 text-sm" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
            + เพิ่มรายการ
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2 text-sm">
            {PAY_OPTIONS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPay(k)}
                className={`min-h-10 rounded-full border px-3 ${pay === k ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary)] text-[var(--tenant-on-primary)]" : "border-[var(--border)]"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-sm">
            <label className="flex items-center gap-1">
              ส่วนลด
              <input aria-label="ส่วนลด" className={`${inputClass} w-24`} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </label>
            <label className="flex items-center gap-1">
              VAT
              <input aria-label="VAT" className={`${inputClass} w-24`} inputMode="decimal" value={vat} onChange={(e) => setVat(e.target.value)} />
            </label>
            <p className="text-lg font-bold text-[var(--ink)]">รวม {money(totals.total)} บาท</p>
          </div>
        </div>
        <label className="block text-sm">
          <span className="text-[var(--muted)]">หมายเหตุ</span>
          <input className={inputClass} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <BillPhotoPicker photos={photos} onChange={setPhotos} required={needsPhoto} />
        {pendingApproval && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            ต้องรออนุมัติ — {stockOn ? "ของเข้าคลัง" : "ราคาวัตถุดิบอัปเดต"}เมื่ออนุมัติแล้ว{pay === "cash" ? " · เงินสดตัดจากลิ้นชักทันทีที่ส่ง" : ""}
          </p>
        )}
        <BillWarnings warnings={warnings} busy={isPending} onCancel={() => setWarnings([])} onConfirm={() => submit(warnings)} />
        <button type="button" className="btn-primary min-h-11 w-full sm:w-auto" disabled={isPending} onClick={() => submit()}>
          {pendingApproval ? "ส่งให้อนุมัติ" : "บันทึกบิล"}
        </button>
      </div>

      <div className="space-y-2">
        <h2 className="text-base font-semibold text-[var(--ink)]">บิลที่ฉันส่ง</h2>
        {myBills.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-sm text-[var(--muted)]">ยังไม่มี</p>
        ) : (
          <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            {myBills.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--ink)]">
                    {b.supplierName ?? "ไม่ระบุผู้ขาย"} · {money(b.total)} บาท
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    {b.billDate} · {EVIDENCE_LABELS[b.evidenceKind]} · รูป {b.images.length}
                    {b.rejectReason ? ` · เหตุผล: ${b.rejectReason}` : ""}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${b.status === "pending" ? "bg-amber-200 text-amber-900" : b.status === "posted" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}
                >
                  {BILL_STATUS_LABELS[b.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
