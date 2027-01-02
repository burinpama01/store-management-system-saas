"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useTransition, useState, useRef } from "react";
import { financeDateDisposition } from "@/modules/accounting/backdate-policy";
import type { Transaction, AccountingCategory, TransactionType } from "@/modules/accounting/types";
import type { CashflowSummary } from "@/modules/accounting/types";
import { INGREDIENT_EXPENSE_CATEGORIES } from "@/modules/purchasing/types";
import { ModalDialog, Button } from "@/shared/components/ui";
import {
  createAccountingCategoryAction,
  createTransactionAction,
  deleteTransactionAction,
  getTransactionPhotosAction,
} from "./actions";

const TYPE_LABEL: Record<TransactionType, string> = {
  income: "รายรับ",
  expense: "รายจ่าย",
  cash_adjustment: "ปรับเงินสด",
};

const TYPE_COLOR: Record<TransactionType, string> = {
  income: "bg-green-100 text-green-800",
  expense: "bg-red-100 text-red-800",
  cash_adjustment: "bg-yellow-100 text-yellow-800",
};

function fmt(n: number) {
  return n.toLocaleString("th-TH", { minimumFractionDigits: 2 });
}

/** ปุ่มเปิดรูปใบเสร็จของรายการ — ขอลิงก์ชั่วคราวตอนกดเท่านั้น */
function TransactionPhotos({ transactionId, count }: { transactionId: string; count: number }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ error: string | null; urls: string[] } | null>(null);
  const show = async () => {
    setOpen(true);
    setState(null);
    setState(await getTransactionPhotosAction(transactionId).catch(() => ({ error: "โหลดรูปไม่สำเร็จ ลองใหม่อีกครั้ง", urls: [] })));
  };
  return (
    <>
      <button type="button" onClick={() => void show()} className="inline-flex min-h-11 items-center text-xs font-medium text-blue-700 underline">
        ดูรูป ({count})
      </button>
      {open && (
        <ModalDialog open title="รูปใบเสร็จ" size="md" onClose={() => setOpen(false)}>
          {!state && <p className="text-sm text-gray-500">กำลังโหลดรูป…</p>}
          {state?.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
          <div className="space-y-3">
            {state?.urls.map((url, index) => (
              <a key={url} href={url} target="_blank" rel="noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element -- ลิงก์เซ็นชั่วคราวจาก bucket ส่วนตัว ไม่ผ่านตัวย่อรูปของ Vercel */}
                <img src={url} alt={`ใบเสร็จรูปที่ ${index + 1}`} className="w-full rounded border border-gray-200" />
              </a>
            ))}
          </div>
        </ModalDialog>
      )}
    </>
  );
}

interface Props {
  storeId: string;
  /** ส่งบิลซื้อได้ (เปิดคลังหรือเปิดแนบบิลแล้ว) */
  canAttachBill: boolean;
  /** รายจ่ายวัตถุดิบต้องลงผ่านบิลเท่านั้น */
  billsRequired: boolean;
  canManage: boolean;
  canRecord: boolean;
  canViewTotals: boolean;
  /** false = รายการและยอดถูกตัดรายจ่ายค่าเช่าออกจากเซิร์ฟเวอร์แล้ว */
  canViewRent: boolean;
  initialTransactions: Transaction[];
  totalCount: number;
  /** จำนวนรูปใบเสร็จต่อรายการ (แนบจากแอป POS) */
  photoCounts?: Record<string, number>;
  /** ชื่อหุ้นส่วนที่จ่ายแทนร้าน ต่อรายการ (ว่างสำหรับคนที่ดูสมุดหุ้นส่วนไม่ได้) */
  partnerPayers?: Record<string, string[]>;
  /** เจ้าของร้านที่ใช้สมุดหุ้นส่วนได้ */
  canTagPartner?: boolean;
  categories: AccountingCategory[];
  summary: CashflowSummary;
  cashBalance: number;
  today?: string;
  dateFrom: string;
  dateTo: string;
  typeFilter: string;
  page: number;
}

export function AccountingManager({
  canAttachBill,
  billsRequired,
  canManage,
  canRecord,
  canViewTotals,
  canViewRent,
  initialTransactions,
  totalCount,
  photoCounts = {},
  partnerPayers = {},
  canTagPartner = false,
  categories,
  summary,
  cashBalance,
  today = new Date().toISOString().slice(0,10),
  dateFrom,
  dateTo,
  typeFilter,
  page,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [entryDialogOpen, setEntryDialogOpen] = useState(false);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);

  // Filter state (local before submit)
  const [localDateFrom, setLocalDateFrom] = useState(dateFrom);
  const [localDateTo, setLocalDateTo] = useState(dateTo);
  const [localType, setLocalType] = useState(typeFilter);

  const PAGE_SIZE = 20;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  function applyFilters() {
    const params = new URLSearchParams({
      dateFrom: localDateFrom,
      dateTo: localDateTo,
      type: localType,
      page: "1",
    });
    startTransition(() => router.push(`/accounting?${params}`));
  }

  function goToPage(p: number) {
    const params = new URLSearchParams({
      dateFrom,
      dateTo,
      type: typeFilter,
      page: String(p),
    });
    startTransition(() => router.push(`/accounting?${params}`));
  }

  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // ยืนยันการลบด้วย ModalDialog ในแอป ไม่ใช่ window.confirm — บน WebView ของแอปมือถือและใน iframe
  // กล่อง confirm ของเบราว์เซอร์อาจไม่เด้งและคืนค่า false ทันที ทำให้กดปุ่มลบแล้วเงียบไปเฉย ๆ
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeletingId(deleteTarget.id);
    setDeleteError(null);
    const result = await deleteTransactionAction(deleteTarget.id);
    setDeletingId(null);
    if (result.error) {
      setDeleteError(result.error);
      return;
    }
    setDeleteTarget(null);
    router.refresh();
  }

  return (
    <div className="page-shell">
      <h1 className="text-xl font-semibold text-gray-900">บัญชี / รายรับ-จ่าย</h1>

      {/* Summary strip — รายรับ/รายจ่าย/กำไร-ขาดทุน เป็นข้อมูลระดับ manager+; ต่ำกว่านั้นเห็นเฉพาะเงินสดในลิ้นชัก */}
      <div className={`grid gap-3 ${canViewTotals ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-1"}`}>
        {canViewTotals && (
          <>
            <SummaryCard label="รายรับ (เลือก)" value={summary.totalIncome} color="text-green-700" />
            <SummaryCard label={canViewRent ? "รายจ่าย (เลือก)" : "รายจ่าย (ไม่รวมค่าเช่า)"} value={summary.totalExpense} color="text-red-600" />
            <SummaryCard
              label={canViewRent ? "กำไร/ขาดทุน" : "กำไร/ขาดทุน (ไม่รวมค่าเช่า)"}
              value={summary.netCashflow}
              color={summary.netCashflow >= 0 ? "text-green-700" : "text-red-600"}
            />
          </>
        )}
        <SummaryCard label="เงินสดปัจจุบัน" value={cashBalance} color="text-blue-600" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {(canRecord || canManage) && (
          <>
            <div className="xl:col-span-1 space-y-3">
              {canRecord && (
                <div className="bg-white rounded-lg border border-gray-200 p-4">
                  <h2 className="font-medium text-gray-800 mb-2">เพิ่มรายการ</h2>
                  <p className="mb-4 text-sm text-gray-500">
                    เพิ่มรายรับหรือรายจ่ายผ่าน dialog เพื่อไม่เบียดพื้นที่ตารางรายการ
                  </p>
                  <button
                    type="button"
                    onClick={() => setEntryDialogOpen(true)}
                    className="btn-primary w-full"
                  >
                    เพิ่มรายการ
                  </button>
                  {canAttachBill && (
                    <>
                      <Link href="/purchase-bills" className="btn-secondary mt-2 flex min-h-11 w-full items-center justify-center">
                        แนบบิลซื้อ
                      </Link>
                      <p className="mt-2 text-sm text-gray-500">ซื้อของมีบิล ให้ลงที่นี่ ระบบลงรายจ่ายให้ ไม่ต้องลงซ้ำ</p>
                    </>
                  )}
                </div>
              )}

              {canTagPartner && (
                <div className="bg-white rounded-lg border border-gray-200 p-4">
                  <h2 className="font-medium text-gray-800 mb-2">สมุดหุ้นส่วน</h2>
                  <p className="mb-3 text-sm text-gray-500">หุ้นส่วนออกเงินซื้อของให้ร้าน ให้ลงที่นี่ ระบบลงรายจ่ายให้ ไม่ต้องลงซ้ำ</p>
                  <Link href="/partners" className="btn-secondary flex min-h-11 w-full items-center justify-center">เปิดสมุดหุ้นส่วน</Link>
                </div>
              )}

              {canManage && (
                <div className="bg-white rounded-lg border border-gray-200 p-4">
                  <h2 className="font-medium text-gray-800 mb-2">หมวดหมู่รายรับ-จ่าย</h2>
                  <p className="mb-3 text-sm text-gray-500">
                    ใช้กับการบันทึกรายรับรายจ่ายและยอดขาย POS
                  </p>
                  <div className="mb-4 grid grid-cols-2 gap-2 text-xs">
                    <CategoryCount
                      label="รายรับ"
                      value={categories.filter((category) => category.type === "income").length}
                      color="text-green-700"
                    />
                    <CategoryCount
                      label="รายจ่าย"
                      value={categories.filter((category) => category.type === "expense").length}
                      color="text-red-700"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setCategoryDialogOpen(true)}
                    className="w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
                  >
                    เพิ่มหมวดหมู่
                  </button>
                </div>
              )}
            </div>

            {entryDialogOpen && (
              <AccountingEntryDialog
                categories={billsRequired ? categories.filter((c) => c.type !== "expense" || !INGREDIENT_EXPENSE_CATEGORIES.includes(c.name.trim())) : categories}
                billsRequired={billsRequired}
                today={today}
                onClose={() => setEntryDialogOpen(false)}
                onSaved={() => {
                  setEntryDialogOpen(false);
                  router.refresh();
                }}
              />
            )}

            {categoryDialogOpen && (
              <AccountingCategoryDialog
                onClose={() => setCategoryDialogOpen(false)}
                onSaved={() => {
                  setCategoryDialogOpen(false);
                  router.refresh();
                }}
              />
            )}
          </>
        )}

        {/* Transaction table (right columns) */}
        <div className={`${canRecord || canManage ? "xl:col-span-2" : "xl:col-span-3"} space-y-3`}>
          {/* Filter bar */}
          <div className="bg-white rounded-lg border border-gray-200 p-3 flex flex-wrap gap-2 items-end">
            <div>
              <label htmlFor="acc-from" className="block text-xs text-gray-500 mb-1">ตั้งแต่</label>
              <input
                id="acc-from"
                type="date"
                value={localDateFrom}
                onChange={(e) => setLocalDateFrom(e.target.value)}
                className="border border-gray-300 rounded px-2 py-1 text-sm"
              />
            </div>
            <div>
              <label htmlFor="acc-to" className="block text-xs text-gray-500 mb-1">ถึง</label>
              <input
                id="acc-to"
                type="date"
                value={localDateTo}
                onChange={(e) => setLocalDateTo(e.target.value)}
                className="border border-gray-300 rounded px-2 py-1 text-sm"
              />
            </div>
            <div>
              <label htmlFor="acc-type" className="block text-xs text-gray-500 mb-1">ประเภท</label>
              <select
                id="acc-type"
                value={localType}
                onChange={(e) => setLocalType(e.target.value)}
                className="border border-gray-300 rounded px-2 py-1 text-sm"
              >
                <option value="all">ทั้งหมด</option>
                <option value="income">รายรับ</option>
                <option value="expense">รายจ่าย</option>
                {canManage && <option value="cash_adjustment">ปรับเงินสด</option>}
              </select>
            </div>
            <button
              onClick={applyFilters}
              disabled={isPending}
              className="btn-primary"
            >
              {isPending ? "กำลังโหลด..." : "ค้นหา"}
            </button>
          </div>

          {deleteError && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2">
              {deleteError}
            </p>
          )}

          {/* Table */}
          <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">วันที่</th>
                  <th className="px-3 py-2 text-left">ประเภท</th>
                  <th className="px-3 py-2 text-left">หมวดหมู่</th>
                  <th className="px-3 py-2 text-left">หมายเหตุ</th>
                  <th className="px-3 py-2 text-right">จำนวน</th>
                  {canManage && <th className="px-3 py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {initialTransactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={canManage ? 6 : 5}
                      className="px-3 py-8 text-center text-gray-400"
                    >
                      ไม่มีรายการในช่วงเวลานี้
                    </td>
                  </tr>
                ) : (
                  initialTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-gray-50">
                      <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{tx.date}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${TYPE_COLOR[tx.type]}`}
                        >
                          {TYPE_LABEL[tx.type]}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-gray-700">
                        {tx.categoryName}
                        <span
                          className={`ml-1.5 inline-block rounded px-1 py-0.5 text-[10px] ${
                            tx.paymentMethod === "transfer"
                              ? "bg-blue-50 text-blue-600"
                              : "bg-gray-100 text-gray-500"
                          }`}
                        >
                          {tx.paymentMethod === "transfer" ? "โอน" : "เงินสด"}
                        </span>
                        {partnerPayers[tx.id] ? (
                          <span className="ml-1.5 inline-block rounded bg-violet-50 px-1 py-0.5 text-[10px] text-violet-700">จ่ายโดย {partnerPayers[tx.id].join(", ")}</span>
                        ) : (
                          canTagPartner && tx.type === "expense" && tx.paymentMethod === "transfer" && (
                            <Link href={`/partners?tag=${tx.id}`} className="ml-1.5 inline-flex min-h-11 items-center text-xs text-blue-700 underline">หุ้นส่วนจ่าย?</Link>
                          )
                        )}
                      </td>
                      <td className="px-3 py-2 text-gray-500 max-w-[160px]">
                        {/* ตัดเฉพาะข้อความ: ถ้าปุ่มดูรูปอยู่ในกล่องที่ตัดด้วย หมายเหตุยาวจะดันปุ่มหายจนกดไม่ได้ */}
                        <span className="block truncate">{tx.note ?? "—"}</span>
                        {photoCounts[tx.id] > 0 && <TransactionPhotos transactionId={tx.id} count={photoCounts[tx.id]} />}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-medium tabular-nums ${
                          tx.type === "income" ? "text-green-700" : "text-red-700"
                        }`}
                      >
                        {tx.type === "income" ? "+" : "-"}
                        {fmt(tx.amount)}
                      </td>
                      {canManage && (
                        <td className="px-3 py-2 text-right">
                          <button
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(tx);
                            }}
                            disabled={deletingId === tx.id}
                            aria-label={`ลบรายการ ${tx.type === "income" ? "+" : "-"}${fmt(tx.amount)}`}
                            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2 text-sm text-red-600 transition-colors hover:bg-red-50 disabled:opacity-40"
                          >
                            {deletingId === tx.id ? "กำลังลบ..." : "ลบ"}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between text-sm text-gray-500">
              <span>
                {totalCount} รายการ / หน้า {page} จาก {totalPages}
              </span>
              <div className="flex gap-1">
                <button
                  onClick={() => goToPage(page - 1)}
                  disabled={page <= 1 || isPending}
                  className="px-2 py-1 border rounded disabled:opacity-40 hover:bg-gray-50"
                >
                  ก่อนหน้า
                </button>
                <button
                  onClick={() => goToPage(page + 1)}
                  disabled={page >= totalPages || isPending}
                  className="px-2 py-1 border rounded disabled:opacity-40 hover:bg-gray-50"
                >
                  ถัดไป
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {deleteTarget && (
        <ModalDialog
          open
          title="ยืนยันการลบรายการ"
          size="sm"
          onClose={() => {
            if (!deletingId) setDeleteTarget(null);
          }}
        >
          <div className="space-y-1 rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-gray-500">วันที่</span>
              <span className="text-gray-900">{deleteTarget.date}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-gray-500">ประเภท</span>
              <span className="text-gray-900">
                {TYPE_LABEL[deleteTarget.type]} · {deleteTarget.categoryName}
              </span>
            </div>
            {deleteTarget.note && (
              <div className="flex justify-between gap-3">
                <span className="text-gray-500">หมายเหตุ</span>
                <span className="text-right text-gray-900">{deleteTarget.note}</span>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <span className="text-gray-500">จำนวน</span>
              <span
                className={`font-medium tabular-nums ${
                  deleteTarget.type === "income" ? "text-green-700" : "text-red-700"
                }`}
              >
                {deleteTarget.type === "income" ? "+" : "-"}
                {fmt(deleteTarget.amount)} ({deleteTarget.paymentMethod === "transfer" ? "โอน" : "เงินสด"})
              </span>
            </div>
          </div>

          {/* ข้อความต้องตรงตามชนิดรายการ — โอนไม่เคยแตะลิ้นชัก จึงไม่มีรายการยกเลิกให้สร้าง */}
          <p className="text-sm text-gray-600">
            {deleteTarget.paymentMethod === "transfer"
              ? "รายการนี้เป็นการโอน ไม่กระทบยอดเงินสดในลิ้นชัก"
              : "รายการนี้เป็นเงินสด ระบบจะสร้างรายการยกเลิกในบัญชีเงินสดให้อัตโนมัติ"}
          </p>

          {deleteError && (
            <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">
              {deleteError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => setDeleteTarget(null)}
              disabled={!!deletingId}
            >
              ยกเลิก
            </Button>
            <Button
              variant="danger"
              onClick={confirmDelete}
              loading={!!deletingId}
              loadingText="กำลังลบ..."
            >
              ลบรายการ
            </Button>
          </div>
        </ModalDialog>
      )}
    </div>
  );
}

function AccountingEntryDialog({
  categories,
  billsRequired,
  today,
  onClose,
  onSaved,
}: {
  categories: AccountingCategory[];
  billsRequired: boolean;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [addType, setAddType] = useState<"income" | "expense">("income");
  const filteredCats = categories.filter((c) => c.type === addType);
  const [entryDate,setEntryDate] = useState(today);
  const requestId = useRef<string | null>(null);
  const needsApproval = financeDateDisposition(entryDate,today) === "approval";
  const [formState, formAction, isPending] = useActionState(
    async (prev: { error: string | null }, fd: FormData) => {
      requestId.current ??= crypto.randomUUID();
      fd.set("requestId",requestId.current);
      const result = await createTransactionAction(prev, fd);
      if (!result.error && !result.approvalStatus) onSaved();
      return result;
    },
    { error: null },
  );

  return (
    <ModalDialog
      open
      title="เพิ่มรายการบัญชี"
      onClose={onClose}
      size="md"
    >
      <div className="flex border border-gray-200 rounded overflow-hidden">
        {(["income", "expense"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setAddType(t)}
            className={`flex-1 py-1.5 text-sm font-medium transition-colors ${
              addType === t
                ? t === "income"
                  ? "bg-green-700 text-white"
                  : "bg-red-600 text-white"
                : "text-gray-600 hover:bg-gray-50"
            }`}
          >
            {TYPE_LABEL[t]}
          </button>
        ))}
      </div>

      {billsRequired && addType === "expense" && (
        <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          ซื้อวัตถุดิบ หรือมีใบเสร็จ ให้ลงที่{" "}
          <Link href="/purchase-bills" className="font-semibold underline">แนบบิลซื้อ</Link>
        </p>
      )}
      <form action={formAction} className="space-y-3">
        <input type="hidden" name="type" value={addType} />

        <div>
          <label className="block text-xs text-gray-500 mb-1">วันที่</label>
          <input
            type="date"
            name="date"
            value={entryDate}
            onChange={(e) => setEntryDate(e.target.value)}
            max={today}
            required
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div>
          <label className="block text-xs text-gray-500 mb-1">หมวดหมู่</label>
          <select
            name="categoryId"
            required
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="">เลือกหมวดหมู่</option>
            {filteredCats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-gray-500 mb-1">จำนวนเงิน (บาท)</label>
          <input
            type="number"
            name="amount"
            min="0.01"
            step="0.01"
            required
            placeholder="0.00"
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div>
          <label className="block text-xs text-gray-500 mb-1">วิธีชำระ</label>
          <select
            name="paymentMethod"
            defaultValue="cash"
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="cash">เงินสด</option>
            <option value="transfer">โอน</option>
          </select>
          <p className="mt-1 text-[11px] text-gray-400">โอน = นับรวมกำไร/ขาดทุน แต่ไม่กระทบเงินสดในลิ้นชัก</p>
        </div>

        <div>
          <label className="block text-xs text-gray-500 mb-1">หมายเหตุ</label>
          <input
            type="text"
            name="note"
            maxLength={200}
            placeholder="(ไม่บังคับ)"
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {needsApproval && !formState.approvalStatus && (
          <div className="rounded border border-amber-200 bg-amber-50 p-3 text-sm">
            <p>ย้อนหลังตั้งแต่ 1 วัน ต้องได้รับอนุมัติจากเจ้าของร้านหรือแอดมินก่อน ระบบจะยังไม่ลงบัญชี</p><p className="mt-1 font-medium">เงินสดย้อนหลังใช้เฉพาะกรณีพิเศษ เพราะร้านต้องปิดและกระทบยอดเงินสดทุกวัน เงินโอนไม่กระทบลิ้นชัก</p>
            <label className="block mt-2">เหตุผลในการขออนุมัติ
              <textarea name="backdateReason" required maxLength={200} className="block w-full border rounded p-2" />
            </label>
          </div>
        )}
        {formState.approvalStatus && <p role="status" className="rounded bg-amber-50 p-3 text-sm">คำขอ{formState.approvalStatus === "pending" ? "รออนุมัติ — ยังไม่ลงบัญชี" : formState.approvalStatus === "approved" ? "อนุมัติแล้ว" : "ถูกปฏิเสธ"} <button type="button" className="underline" onClick={onSaved}>ปิด</button></p>}
        {formState.error && (
          <p className="text-xs text-red-600">{formState.error}</p>
        )}

        <Button
          type="submit"
          loading={isPending}
          disabled={!!formState.approvalStatus}
          className={`w-full py-2 text-sm font-medium text-white rounded transition-colors ${
            addType === "income"
              ? "bg-green-700 hover:bg-green-800"
              : "bg-red-600 hover:bg-red-700"
          }`}
        >
          {needsApproval ? "ส่งคำขออนุมัติ" : `บันทึก${TYPE_LABEL[addType]}`}
        </Button>
      </form>
    </ModalDialog>
  );
}

function AccountingCategoryDialog({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const [categoryType, setCategoryType] = useState<"income" | "expense">("income");
  const [formState, formAction, isPending] = useActionState(
    async (prev: { error: string | null }, fd: FormData) => {
      const result = await createAccountingCategoryAction(prev, fd);
      if (!result.error) onSaved();
      return result;
    },
    { error: null },
  );

  return (
    <ModalDialog
      open
      title="เพิ่มหมวดหมู่"
      onClose={onClose}
      size="sm"
    >
      <div className="flex border border-gray-200 rounded overflow-hidden">
        {(["income", "expense"] as const).map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => setCategoryType(type)}
            className={`flex-1 py-1.5 text-sm font-medium transition-colors ${
              categoryType === type
                ? type === "income"
                  ? "bg-green-700 text-white"
                  : "bg-red-600 text-white"
                : "text-gray-600 hover:bg-gray-50"
            }`}
          >
            {TYPE_LABEL[type]}
          </button>
        ))}
      </div>

      <form action={formAction} className="space-y-3">
        <input type="hidden" name="categoryType" value={categoryType} />

        <div>
          <label className="block text-xs text-gray-500 mb-1">ชื่อหมวดหมู่</label>
          <input
            type="text"
            name="categoryName"
            maxLength={60}
            required
            placeholder={categoryType === "income" ? "เช่น ค่าส่ง / รายรับอื่น" : "เช่น วัตถุดิบ / ค่าแรง"}
            className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {formState.error && (
          <p className="text-xs text-red-600">{formState.error}</p>
        )}

        <Button
          type="submit"
          loading={isPending}
          className={`w-full py-2 text-sm font-medium text-white rounded transition-colors ${
            categoryType === "income"
              ? "bg-green-700 hover:bg-green-800"
              : "bg-red-600 hover:bg-red-700"
          }`}
        >
          บันทึกหมวด{TYPE_LABEL[categoryType]}
        </Button>
      </form>
    </ModalDialog>
  );
}

function CategoryCount({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="rounded border border-gray-100 bg-gray-50 px-2 py-1.5">
      <span className="block text-gray-500">{label}</span>
      <span className={`font-semibold tabular-nums ${color}`}>{value} หมวด</span>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="bg-white rounded-lg border border-gray-200 p-3">
      <p className="text-xs text-gray-500 mb-1">{label}</p>
      <p className={`text-lg font-semibold tabular-nums ${color}`}>฿{fmt(value)}</p>
    </div>
  );
}
