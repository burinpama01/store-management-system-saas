"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toPurchaseUnits } from "@/modules/inventory/math";
import type { InventoryItem, Supplier } from "@/modules/inventory/types";
import { canApproveBill, needsApproval } from "@/modules/purchasing/access-policy";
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
import { billTotals, onHandAfterReceive, photoRequired } from "@/modules/purchasing/validate";
import { useConfirm } from "@/shared/components/ui/useConfirm";
import { money } from "../CostingChrome";
import {
  approvePurchaseBillAction,
  approvePurchaseBillsAction,
  fixPurchaseBillLineAction,
  payPurchaseBillAction,
  postPurchaseBillAction,
  recoverPurchaseBillAction,
  rejectPurchaseBillAction,
  voidPurchaseBillAction,
} from "../purchase-actions";
import { BillPhotoPicker, type PickedPhoto } from "./BillPhotoPicker";
import { BillLineExtras, BillWarnings } from "./BillLineExtras";
import { PendingBillLines, pendingPriceChanges } from "./PendingBillLines";
import { ScanBillButton, mergedScanNote } from "./ScanBillButton";
import type { ScannedBillDraft } from "@/modules/purchasing/bill-scan";

const inputClass = "min-h-11 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-[16px] text-[var(--ink)]";

function bangkokToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
}

const n = (v: string) => (v.trim() === "" ? NaN : Number(v));

export function PurchaseBillsManager({
  bills,
  items,
  suppliers,
  categories,
  remembered,
  vatRegistered,
  enabled,
  stockOn,
  expenseMode,
  canEdit,
  role,
  userId,
}: {
  bills: PurchaseBill[];
  items: InventoryItem[];
  suppliers: Supplier[];
  categories: ExpenseCategory[];
  remembered: RememberedLine[];
  vatRegistered: boolean;
  /** บันทึกบิลได้ (เปิดคลังหรือเปิดแนบบิล) */
  enabled: boolean;
  stockOn: boolean;
  expenseMode: boolean;
  canEdit: boolean;
  role: string;
  userId: string;
}) {
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "pending" | "unpaid" | "recover">("all");
  const [supplierId, setSupplierId] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [billNo, setBillNo] = useState("");
  const [billDate, setBillDate] = useState(bangkokToday());
  const [kind, setKind] = useState<EvidenceKind>("receipt");
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [source, setSource] = useState<"manual" | "ai">("manual");
  const [scanNote, setScanNote] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [discount, setDiscount] = useState("0");
  const [vat, setVat] = useState("0");
  const [payStatus, setPayStatus] = useState<"paid" | "unpaid">("paid");
  const [payMethod, setPayMethod] = useState<PayMethod>("cash");
  const [dueDate, setDueDate] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<BillLineDraft[]>([emptyBillLine()]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [voiding, setVoiding] = useState<{ bill: PurchaseBill; reason: string } | null>(null);
  const [rejecting, setRejecting] = useState<{ bill: PurchaseBill; reason: string } | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const itemById = useMemo(() => new Map(items.map((i) => [i.ingredientId, i])), [items]);
  const supplierById = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers]);
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const formIngredients = useMemo(
    () => new Map(items.map((i) => [i.ingredientId, { id: i.ingredientId, name: i.name, purchaseUnit: i.purchaseUnit, usageUnit: i.usageUnit, usagePerPurchase: i.usagePerPurchase }])),
    [items],
  );
  const categoryIds = useMemo(() => new Set(categories.map((c) => c.id)), [categories]);
  const memory = useMemo(() => buildBillMemory(remembered), [remembered]);
  const totals = billTotals(lines.map((l) => ({ lineTotal: Number(l.lineTotal) || 0 })), Number(discount) || 0, Number(vat) || 0);
  const outstanding = (b: PurchaseBill) => Math.max(0, Math.round((b.paidAmount - b.recoveredAmount) * 100) / 100);
  const pendingBills = bills.filter((b) => b.status === "pending");
  const recoverBills = bills.filter((b) => b.status === "rejected" && outstanding(b) > 0);
  const shown = bills.filter((b) =>
    filter === "unpaid"
      ? b.status === "posted" && b.paymentStatus === "unpaid"
      : filter === "pending"
        ? b.status === "pending"
        : filter === "recover"
          ? b.status === "rejected" && outstanding(b) > 0
          : true,
  );
  const unpaidTotal = bills.filter((b) => b.status === "posted" && b.paymentStatus === "unpaid").reduce((s, b) => s + b.total, 0);
  const recoverTotal = recoverBills.reduce((s, b) => s + outstanding(b), 0);
  const willNeedApproval = needsApproval(role, kind);
  const needsPhoto = photoRequired({ expenseMode, kind, total: totals.total });
  const approvable = pendingBills.filter((b) => canApproveBill({ role, userId, postedBy: b.postedBy }));
  const hasJump = (b: PurchaseBill) => pendingPriceChanges(b, itemById, vatRegistered).some((c) => c.jump);
  const readyToApprove = approvable.filter((b) => !hasJump(b)).slice(0, 50);
  const applied = stockOn ? "รับเข้าคลังและอัปเดตราคาซื้อ" : "อัปเดตราคาซื้อ (ไม่นับสต็อก)";

  const supplier = (supplierId ? supplierById.get(supplierId) : supplierName.trim()) || null;
  const updateLine = (i: number, change: (l: BillLineDraft) => BillLineDraft) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...change(l), issue: false } : l)));
  /** จำนวน × ราคา → ยอดบรรทัด (แก้ยอดเองได้ เช่นบิลที่มีแค่ยอดรวม) */
  const withTotal = (l: BillLineDraft): BillLineDraft =>
    Number.isFinite(n(l.qty)) && Number.isFinite(n(l.unitPrice)) ? { ...l, lineTotal: String(Math.round(n(l.qty) * n(l.unitPrice) * 100) / 100) } : l;

  function reset() {
    setSupplierId("");
    setSupplierName("");
    setBillNo("");
    setBillDate(bangkokToday());
    setKind("receipt");
    setPhotos([]);
    setSource("manual");
    setScanNote(null);
    setDiscount("0");
    setVat("0");
    setPayStatus("paid");
    setPayMethod("cash");
    setDueDate("");
    setNote("");
    setLines([emptyBillLine()]);
    setWarnings([]);
  }

  function save(confirmed: string[] = []) {
    if (needsPhoto && photos.length === 0) {
      return setMessage({ tone: "error", text: expenseMode ? "บิลเกิน 100 บาทต้องแนบรูปอย่างน้อย 1 รูป" : "บิลเขียนมือต้องแนบรูปบิลอย่างน้อย 1 รูป" });
    }
    const filled = lines.filter((l) => !isBlankLine(l));
    const problem = checkBillLines(filled);
    if (problem) return setMessage({ tone: "error", text: problem });
    setMessage(null);
    setWarnings([]);
    startTransition(async () => {
      const result = await postPurchaseBillAction({
        supplierId: supplierId || null,
        supplierName: supplierId ? null : supplierName || null,
        billNo: billNo || null,
        billDate,
        evidenceKind: kind,
        imageIds: photos.map((p) => p.id),
        discount: Number(discount) || 0,
        vatAmount: Number(vat) || 0,
        total: totals.total,
        paymentStatus: payStatus,
        paymentMethod: payStatus === "paid" ? payMethod : null,
        dueDate: payStatus === "unpaid" ? dueDate || null : null,
        note: note || null,
        source,
        lines: filled.map((l) => toPurchaseLine(l, formIngredients)),
      }, confirmed);
      if (result.error) {
        setMessage({ tone: "error", text: result.error });
        return;
      }
      if (result.warnings) {
        setWarnings(result.warnings);
        return;
      }
      setMessage({
        tone: "ok",
        text:
          result.status === "pending"
            ? `ส่งบิล ${money(totals.total)} บาท รออนุมัติแล้ว — ${stockOn ? "สต็อกจะเข้า" : "ราคาจะอัปเดต"}เมื่อผู้จัดการคนอื่นหรือเจ้าของอนุมัติ`
            : `บันทึกบิลซื้อ ${money(totals.total)} บาทแล้ว${(result.negativeResets ?? 0) > 0 ? ` · ล้างยอดติดลบ ${result.negativeResets} วัตถุดิบ (บันทึกเป็นใช้เกินก่อนรับของ)` : ""}`,
      });
      reset();
      setOpen(false);
      router.refresh();
    });
  }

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
    const scanned = linesFromScan(draft, formIngredients, memory);
    const merging = lines.some((l) => !isBlankLine(l));
    const nextDiscount = merging ? Math.max(Number(discount) || 0, draft.discount) : draft.discount;
    const nextVat = merging ? Math.max(Number(vat) || 0, draft.vatAmount) : draft.vatAmount;
    setSource("ai");
    setWarnings([]);
    if (!merging) {
      setBillNo(draft.billNo ?? "");
      if (draft.billDate) setBillDate(draft.billDate);
      setKind(draft.evidenceKind);
    } else if (!billNo) setBillNo(draft.billNo ?? "");
    if (!merging || !supplier) {
      setSupplierId(draft.supplierId ?? "");
      setSupplierName(draft.supplierId ? "" : (draft.supplierName ?? ""));
    }
    setDiscount(String(nextDiscount));
    setVat(String(nextVat));
    if (draft.paymentHint === "credit") {
      setPayStatus("unpaid");
      setDueDate(draft.dueDate ?? "");
    }
    const merged = mergeScannedLines(lines, scanned);
    setLines(merged);
    setScanNote(mergedScanNote(draft, { merging, repeated: countRepeatedLines(lines, scanned), total: billTotals(merged.map((l) => ({ lineTotal: Number(l.lineTotal) || 0 })), nextDiscount, nextVat).total }));
  }

  async function pay(bill: PurchaseBill, method: PayMethod) {
    const ok = await confirm({
      title: "จ่ายบิลซื้อ?",
      message: `${bill.supplierName ?? supplierById.get(bill.supplierId ?? "") ?? "ไม่ระบุผู้ขาย"} ${money(bill.total)} บาท ด้วย${method === "cash" ? "เงินสด (ตัดลิ้นชัก)" : "การโอน"}`,
      confirmLabel: "จ่ายแล้ว",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await payPurchaseBillAction(bill.id, method, bill.total);
      setMessage(result.error ? { tone: "error", text: result.error } : { tone: "ok", text: "บันทึกการจ่ายแล้ว" });
      router.refresh();
    });
  }

  async function approve(bill: PurchaseBill) {
    const ok = await confirm({
      title: "อนุมัติบิลซื้อ?",
      message: `${bill.supplierName ?? supplierById.get(bill.supplierId ?? "") ?? "ไม่ระบุผู้ขาย"} ${money(bill.total)} บาท — ${applied}`,
      confirmLabel: "อนุมัติ",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await approvePurchaseBillAction(bill.id);
      setMessage(
        result.error
          ? { tone: "error", text: result.error }
          : { tone: "ok", text: `อนุมัติแล้ว — ${applied}${(result.negativeResets ?? 0) > 0 ? ` · ล้างยอดติดลบ ${result.negativeResets} วัตถุดิบ` : ""}` },
      );
      router.refresh();
    });
  }

  async function approveAll() {
    const ok = await confirm({
      title: `อนุมัติ ${readyToApprove.length} บิล?`,
      message: `รวม ${money(readyToApprove.reduce((s, b) => s + b.total, 0))} บาท — ${applied} · บิลที่ราคาต่างเกิน 30% ไม่รวม ต้องตรวจทีละใบ`,
      confirmLabel: "อนุมัติทั้งหมด",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await approvePurchaseBillsAction(readyToApprove.map((b) => b.id));
      const failed = result.failed ?? [];
      setMessage(
        result.error
          ? { tone: "error", text: result.error }
          : { tone: failed.length > 0 ? "error" : "ok", text: `อนุมัติแล้ว ${result.approved ?? 0} บิล${failed.length > 0 ? ` · ไม่ผ่าน ${readyToApprove.length - (result.approved ?? 0)} บิล: ${failed.join(" / ")}` : ""}` },
      );
      router.refresh();
    });
  }

  function fixLine(lineId: string, ingredientId: string, packSize: number) {
    startTransition(async () => {
      const result = await fixPurchaseBillLineAction(lineId, ingredientId, packSize);
      setMessage(result.error ? { tone: "error", text: result.error } : { tone: "ok", text: "แก้แล้ว — ครั้งหน้าระบบจะใช้ค่านี้กับผู้ขายรายนี้" });
      router.refresh();
    });
  }

  function doReject() {
    if (!rejecting) return;
    startTransition(async () => {
      const result = await rejectPurchaseBillAction(rejecting.bill.id, rejecting.reason);
      if (result.error) {
        setMessage({ tone: "error", text: result.error });
        return;
      }
      setMessage({
        tone: "ok",
        text: (result.outstanding ?? 0) > 0 ? `ไม่อนุมัติแล้ว — ต้องตามเงินคืน ${money(result.outstanding ?? 0)} บาท (ดูแท็บ ต้องตามเงินคืน)` : "ไม่อนุมัติแล้ว",
      });
      setRejecting(null);
      router.refresh();
    });
  }

  async function recover(bill: PurchaseBill, method: PayMethod) {
    const ok = await confirm({
      title: "รับเงินคืนแล้ว?",
      message: `${money(outstanding(bill))} บาท ด้วย${method === "cash" ? "เงินสด (เข้าลิ้นชัก)" : "การโอน"}`,
      confirmLabel: "รับคืนแล้ว",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await recoverPurchaseBillAction(bill.id, method);
      setMessage(result.error ? { tone: "error", text: result.error } : { tone: "ok", text: "บันทึกรับเงินคืนแล้ว" });
      router.refresh();
    });
  }

  function doVoid() {
    if (!voiding) return;
    startTransition(async () => {
      const result = await voidPurchaseBillAction(voiding.bill.id, voiding.reason);
      if (result.error) {
        setMessage({ tone: "error", text: result.error });
        return;
      }
      setMessage({ tone: "ok", text: "ยกเลิกบิลแล้ว — คืนจำนวนออกจากคลัง (ถ้าเคยรับเข้า) และบันทึกรายรับคืนเงิน (ถ้าเคยจ่าย)" });
      setVoiding(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {!enabled && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">เปิดแนบบิลในรายจ่ายด้านบน หรือเปิดคลังวัตถุดิบ ก่อนบันทึกบิลซื้อ</p>
      )}
      {message && (
        <p role="status" className={`rounded-lg px-3 py-2 text-sm ${message.tone === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {message.text}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {canEdit && !open && (
          <button type="button" className="btn-primary min-h-11" onClick={() => { setMessage(null); setOpen(true); }}>
            + บันทึกบิลซื้อ
          </button>
        )}
        <div className="flex flex-wrap gap-1">
          {(["all", "pending", "unpaid", "recover"] as const).map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={`min-h-10 rounded-full border px-3 text-sm ${filter === f ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary)] text-[var(--tenant-on-primary)]" : "border-[var(--border)]"}`}>
              {f === "all"
                ? "ทั้งหมด"
                : f === "pending"
                  ? `รออนุมัติ (${pendingBills.length})`
                  : f === "unpaid"
                    ? `ค้างจ่าย (${money(unpaidTotal)})`
                    : `ต้องตามเงินคืน (${money(recoverTotal)})`}
            </button>
          ))}
        </div>
        {canEdit && enabled && readyToApprove.length > 1 && (
          <button type="button" className="btn-primary min-h-10 text-sm" disabled={isPending} onClick={() => void approveAll()}>
            อนุมัติที่ราคาปกติ ({readyToApprove.length})
          </button>
        )}
        <Link href="/costing/purchases/evidence" className="btn-secondary min-h-10 text-sm">ส่งออกหลักฐาน</Link>
      </div>

      {open && (
        <div className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--ink)]">บิลซื้อใหม่</h2>
            <ScanBillButton onScanned={applyScan} />
          </div>
          {scanNote && (
            <p className={`rounded-lg px-3 py-2 text-sm ${scanNote.tone === "ok" ? "bg-green-50 text-green-800" : scanNote.tone === "warn" ? "border border-amber-200 bg-amber-50 text-amber-900" : "bg-red-50 text-red-700"}`}>
              {scanNote.text}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm">
              <span className="text-[var(--muted)]">ผู้ขาย</span>
              <select className={inputClass} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">ไม่อยู่ในทะเบียน (พิมพ์ชื่อ)</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
            {!supplierId && (
              <label className="block text-sm">
                <span className="text-[var(--muted)]">ชื่อร้าน (ถ้ามี)</span>
                <input className={inputClass} maxLength={120} value={supplierName} onChange={(e) => setSupplierName(e.target.value)} />
              </label>
            )}
            <label className="block text-sm">
              <span className="text-[var(--muted)]">เลขที่บิล</span>
              <input className={inputClass} maxLength={60} value={billNo} onChange={(e) => setBillNo(e.target.value)} />
            </label>
            <label className="block text-sm">
              <span className="text-[var(--muted)]">วันที่ในบิล</span>
              <input type="date" className={inputClass} value={billDate} onChange={(e) => setBillDate(e.target.value)} />
            </label>
          </div>

          <div className="space-y-2">
            {lines.map((l, i) => {
              const ingId = l.target.startsWith("i:") ? l.target.slice(2) : null;
              const item = ingId ? itemById.get(ingId) : undefined;
              const received = n(l.qty) * n(l.packSize);
              const usageIn = item && received > 0 ? received * item.usagePerPurchase : 0;
              const preview = item ? onHandAfterReceive(item.onHand, usageIn) : null;
              return (
                <div key={l.key} className={`space-y-1 rounded-lg border p-2 ${l.issue || l.needsConfirm ? "border-amber-400 bg-amber-50" : !l.target && source === "ai" ? "border-red-300" : "border-[var(--border)]"}`}>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_80px_100px_110px_auto]">
                    <select aria-label="วัตถุดิบหรือหมวด" className={inputClass} value={l.target} onChange={(e) => updateLine(i, (x) => chooseTarget(x, e.target.value, supplier, formIngredients, memory))}>
                      <option value="">เลือกวัตถุดิบ / หมวดค่าใช้จ่าย</option>
                      <optgroup label={stockOn ? "วัตถุดิบ (เข้าคลัง)" : "วัตถุดิบ (อัปเดตราคา)"}>
                        {items.map((it) => (
                          <option key={it.ingredientId} value={`i:${it.ingredientId}`}>{it.name} ({it.purchaseUnit})</option>
                        ))}
                      </optgroup>
                      <optgroup label="ค่าใช้จ่ายอื่น (ไม่เข้าคลัง)">
                        {categories.map((c) => (
                          <option key={c.id} value={`c:${c.id}`}>{c.name}</option>
                        ))}
                      </optgroup>
                    </select>
                    <input aria-label="ชื่อในบิล" className={inputClass} placeholder="ชื่อในบิล" maxLength={200} value={l.rawName} onChange={(e) => updateLine(i, (x) => ({ ...x, rawName: e.target.value }))} onBlur={() => setLines((ls) => ls.map((x, j) => (j === i ? suggestLine(x, supplier, formIngredients, categoryIds, memory) : x)))} />
                    <input aria-label="จำนวน" className={inputClass} inputMode="decimal" placeholder="จำนวน" value={l.qty} onChange={(e) => updateLine(i, (x) => withTotal({ ...x, qty: e.target.value }))} />
                    <input aria-label="ราคาต่อหน่วย" className={inputClass} inputMode="decimal" placeholder="ราคา/หน่วย" value={l.unitPrice} onChange={(e) => updateLine(i, (x) => withTotal({ ...x, unitPrice: e.target.value }))} />
                    <input aria-label="ยอดรวมบรรทัด" className={inputClass} inputMode="decimal" placeholder="รวม" value={l.lineTotal} onChange={(e) => updateLine(i, (x) => ({ ...x, lineTotal: e.target.value }))} />
                    <button type="button" className="btn-secondary min-h-11 text-sm" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>ลบ</button>
                  </div>
                  <BillLineExtras
                    line={l}
                    ingredient={ingId ? formIngredients.get(ingId) : undefined}
                    onUnitChange={(unit) => updateLine(i, (x) => changeBillUnit(x, unit, supplier, formIngredients, memory))}
                    sizes={lineIngredientId(l) ? knownSizes(remembered, lineIngredientId(l) as string) : []}
                    onSizeChange={(size, unit) => updateLine(i, (x) => changeSize(x, size, unit, formIngredients))}
                    onPickSize={(known) => updateLine(i, (x) => pickKnownSize(x, known))}
                    onConfirm={() => updateLine(i, (x) => ({ ...x, needsConfirm: false }))}
                  />
                  {stockOn && item && preview && (
                    <p className="text-xs text-[var(--muted)]">
                      คงเหลือ {item.onHand === null ? "ยังไม่ตั้งยอด" : `${toPurchaseUnits(item.onHand, item.usagePerPurchase)} ${item.purchaseUnit}`}
                      {usageIn > 0 && ` → หลังรับ ${toPurchaseUnits(preview.after, item.usagePerPurchase)} ${item.purchaseUnit}`}
                      {preview.resetQty > 0 && usageIn > 0 && (
                        <span className="font-semibold text-red-700"> · ติดลบ {toPurchaseUnits(preview.resetQty, item.usagePerPurchase)} {item.purchaseUnit} จะบันทึกเป็นใช้เกินก่อนรับของ (ไม่ถมยอด)</span>
                      )}
                    </p>
                  )}
                </div>
              );
            })}
            <button type="button" className="btn-secondary min-h-10 text-sm" onClick={() => setLines((ls) => [...ls, emptyBillLine()])}>+ เพิ่มบรรทัด</button>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <label className="block text-sm">
              <span className="text-[var(--muted)]">ส่วนลดท้ายบิล</span>
              <input className={inputClass} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </label>
            <label className="block text-sm">
              <span className="text-[var(--muted)]">VAT</span>
              <input className={inputClass} inputMode="decimal" value={vat} onChange={(e) => setVat(e.target.value)} />
            </label>
            <label className="block text-sm">
              <span className="text-[var(--muted)]">ชนิดหลักฐาน</span>
              <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as EvidenceKind)}>
                {EVIDENCE_KINDS.map((k) => (
                  <option key={k} value={k}>{EVIDENCE_LABELS[k]}</option>
                ))}
              </select>
            </label>
            <div className="rounded-lg bg-[var(--surface-muted)] p-2 text-right text-sm">
              <p className="text-[var(--muted)]">รวม {money(totals.subtotal)}</p>
              <p className="text-lg font-bold text-[var(--ink)]">สุทธิ {money(totals.total)}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-[var(--muted)]">การจ่าย:</span>
            {([["paid-cash", "จ่ายเงินสด (ตัดลิ้นชัก)"], ["paid-transfer", "โอนแล้ว"], ["unpaid", "ค้างจ่าย"]] as const).map(([k, label]) => {
              const active = k === "unpaid" ? payStatus === "unpaid" : payStatus === "paid" && payMethod === k.slice(5);
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    if (k === "unpaid") setPayStatus("unpaid");
                    else {
                      setPayStatus("paid");
                      setPayMethod(k.slice(5) as PayMethod);
                    }
                  }}
                  className={`min-h-10 rounded-full border px-3 ${active ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary)] text-[var(--tenant-on-primary)]" : "border-[var(--border)]"}`}
                >
                  {label}
                </button>
              );
            })}
            {payStatus === "unpaid" && (
              <label className="flex items-center gap-2">
                ครบกำหนด
                <input type="date" className={`${inputClass} w-auto`} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </label>
            )}
          </div>
          <label className="block text-sm">
            <span className="text-[var(--muted)]">หมายเหตุ</span>
            <input className={inputClass} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <BillPhotoPicker photos={photos} onChange={setPhotos} required={needsPhoto} />
          {willNeedApproval && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              บิลนี้ต้องรออนุมัติจากผู้จัดการคนอื่นหรือเจ้าของ — {stockOn ? "สต็อก/ราคาซื้อจะเข้า" : "ราคาซื้อจะอัปเดต"}เมื่ออนุมัติ · ถ้าจ่ายเงินสด ตัดลิ้นชักทันที
            </p>
          )}
          <BillWarnings warnings={warnings} busy={isPending} onCancel={() => setWarnings([])} onConfirm={() => save(warnings)} />
          <div className="flex gap-2">
            <button type="button" className="btn-primary min-h-11" disabled={isPending} onClick={() => save()}>{willNeedApproval ? "ส่งให้อนุมัติ" : stockOn ? "บันทึกและรับเข้าคลัง" : "บันทึกและอัปเดตราคา"}</button>
            <button type="button" className="btn-secondary min-h-11" disabled={isPending} onClick={() => setOpen(false)}>ยกเลิก</button>
          </div>
        </div>
      )}

      {voiding && (
        <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="font-semibold text-red-900">ยกเลิกบิล {voiding.bill.billNo ?? ""} {money(voiding.bill.total)} บาท</p>
          <p className="text-sm text-red-800">ถ้าบิลนี้เคยรับเข้าคลัง ระบบคืนจำนวนออก (ยอดอาจติดลบ) · ราคาซื้อที่อัปเดตแล้วไม่ย้อน แก้ได้ที่แท็บวัตถุดิบ · ถ้าเคยจ่าย บันทึกรายรับคืนเงิน · ส่วนที่เคยล้างติดลบไม่ย้อน</p>
          <input className={inputClass} placeholder="เหตุผล *" maxLength={300} value={voiding.reason} onChange={(e) => setVoiding({ ...voiding, reason: e.target.value })} />
          <div className="flex gap-2">
            <button type="button" className="btn-primary min-h-11" disabled={isPending || !voiding.reason.trim()} onClick={doVoid}>ยืนยันยกเลิกบิล</button>
            <button type="button" className="btn-secondary min-h-11" disabled={isPending} onClick={() => setVoiding(null)}>ไม่ยกเลิก</button>
          </div>
        </div>
      )}

      {rejecting && (
        <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="font-semibold text-red-900">ไม่อนุมัติบิล {money(rejecting.bill.total)} บาท</p>
          <p className="text-sm text-red-800">สต็อกไม่เปลี่ยน · ถ้าจ่ายไปแล้ว รายจ่ายย้ายไปหมวด &quot;รายจ่ายไม่อนุมัติ&quot; และขึ้นยอดต้องตามเงินคืน</p>
          <input className={inputClass} placeholder="เหตุผล *" maxLength={300} value={rejecting.reason} onChange={(e) => setRejecting({ ...rejecting, reason: e.target.value })} />
          <div className="flex gap-2">
            <button type="button" className="btn-primary min-h-11" disabled={isPending || !rejecting.reason.trim()} onClick={doReject}>ยืนยันไม่อนุมัติ</button>
            <button type="button" className="btn-secondary min-h-11" disabled={isPending} onClick={() => setRejecting(null)}>กลับ</button>
          </div>
        </div>
      )}

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--muted)]">ยังไม่มีบิลซื้อ</p>
      ) : (
        <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          {shown.map((b) => (
            <li key={b.id} className={`space-y-1 p-3 ${b.status === "voided" || b.status === "rejected" ? "opacity-70" : ""} ${b.status === "pending" ? "bg-amber-50" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--ink)]">
                    {b.supplierName ?? supplierById.get(b.supplierId ?? "") ?? "ไม่ระบุผู้ขาย"}
                    {b.billNo ? ` · #${b.billNo}` : ""}
                    {b.status !== "posted" && (
                      <span className={`ml-2 rounded-full px-2 py-0.5 text-xs ${b.status === "pending" ? "bg-amber-200 text-amber-900" : "bg-[var(--surface-muted)] text-[var(--muted)]"}`}>
                        {BILL_STATUS_LABELS[b.status]}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    {b.billDate} · {b.lines.length} บรรทัด · {EVIDENCE_LABELS[b.evidenceKind]}
                    {b.postedByName && b.status !== "posted" ? ` · ส่งโดย ${b.postedByName}` : ""}
                    {b.paymentStatus === "paid" ? ` · จ่ายแล้ว (${b.paymentMethod === "cash" ? "เงินสด" : "โอน"})` : b.status === "posted" || b.status === "pending" ? ` · ค้างจ่าย${b.dueDate ? ` ครบ ${b.dueDate}` : ""}` : ""}
                    {b.status === "rejected" && outstanding(b) > 0 ? ` · ต้องตามเงินคืน ${money(outstanding(b))}` : ""}
                    {b.rejectReason ? ` · ${b.rejectReason}` : ""}
                    {b.voidReason ? ` · ${b.voidReason}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold">{money(b.total)}</span>
                  {canEdit && b.status === "posted" && b.paymentStatus === "unpaid" && (
                    <>
                      <button type="button" className="btn-primary min-h-9 text-xs" disabled={isPending} onClick={() => pay(b, "cash")}>จ่ายสด</button>
                      <button type="button" className="btn-secondary min-h-9 text-xs" disabled={isPending} onClick={() => pay(b, "transfer")}>โอน</button>
                    </>
                  )}
                  {canEdit && b.status === "posted" && (
                    <button type="button" className="btn-secondary min-h-9 text-xs" disabled={isPending} onClick={() => setVoiding({ bill: b, reason: "" })}>ยกเลิก</button>
                  )}
                  {canEdit && b.status === "pending" && (
                    <>
                      {canApproveBill({ role, userId, postedBy: b.postedBy }) ? (
                        <button type="button" className="btn-primary min-h-9 text-xs" disabled={isPending} onClick={() => approve(b)}>อนุมัติ</button>
                      ) : (
                        <span className="text-xs text-[var(--muted)]">บิลของคุณ — ให้คนอื่นอนุมัติ</span>
                      )}
                      <button type="button" className="btn-secondary min-h-9 text-xs" disabled={isPending} onClick={() => setRejecting({ bill: b, reason: "" })}>ไม่อนุมัติ</button>
                    </>
                  )}
                  {canEdit && b.status === "rejected" && outstanding(b) > 0 && (
                    <>
                      <button type="button" className="btn-primary min-h-9 text-xs" disabled={isPending} onClick={() => recover(b, "cash")}>รับคืนเงินสด</button>
                      <button type="button" className="btn-secondary min-h-9 text-xs" disabled={isPending} onClick={() => recover(b, "transfer")}>รับคืนโอน</button>
                    </>
                  )}
                </div>
              </div>
              <p className="text-xs text-[var(--muted)]">
                {b.lines
                  .slice(0, 5)
                  .map((l) => `${l.ingredientId ? itemById.get(l.ingredientId)?.name ?? l.rawName : `${categoryById.get(l.expenseCategoryId ?? "") ?? "อื่น ๆ"}: ${l.rawName}`} ${l.qty}${l.unitLabel ? ` ${l.unitLabel}` : ""} = ${money(l.lineTotal)}`)
                  .join(" · ")}
                {b.lines.length > 5 ? ` · และอีก ${b.lines.length - 5} บรรทัด` : ""}
              </p>
              {b.status === "pending" && canEdit && (
                <PendingBillLines bill={b} items={itemById} vatRegistered={vatRegistered} busy={isPending} onFix={fixLine} />
              )}
              {b.images.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {b.images.map((img, k) =>
                    img.url ? (
                      <a key={img.id} href={img.url} target="_blank" rel="noreferrer" aria-label={`รูปบิล ${k + 1}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- signed URL ชั่วคราว */}
                        <img src={img.url} alt={`รูปบิล ${k + 1}`} className="h-16 w-16 rounded-md border border-[var(--border)] object-cover" loading="lazy" />
                      </a>
                    ) : null,
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {confirmDialog}
    </div>
  );
}
