"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { Store, Table } from "@/modules/stores/types";
import { sellableVariantUnits, type Category, type Product, type ModifierGroup } from "@/modules/catalog/types";
import {
  emptyCart,
  addToCart,
  removeFromCart,
  updateQuantity,
} from "@/modules/pos/cart";
import type { Cart } from "@/modules/pos/types";
import {
  cartFingerprint,
  parseCartDraft,
  qrCartStorageKey,
  restoreCart,
  restoredCartNotice,
  toCartDraft,
  type QrSubmitAttempt,
} from "@/modules/qr-ordering/cart-draft";
import { connectionErrorText } from "@/shared/utils/connection-error";
import {
  submitQrOrderAction,
  getTableOrdersAction,
  requestServiceAction,
  cancelQrOrderAction,
  type CustomerServiceRequest,
  type QrOrderItem,
} from "./actions";
import {
  PendingRequests,
  ServiceSheetButton,
  TableClosedNotice,
  ThankYouCard,
  type ServiceNotice,
} from "./TableServicePanel";
import {
  type ServiceButtonConfig,
  type ServiceRequestType,
} from "@/modules/qr-ordering/types";
import {
  customerOrderLabel,
  type CustomerOrderView,
  type CustomerStage,
} from "@/modules/qr-ordering/timeline";
import type { QrMusicEligibility } from "@/modules/music-requests/gates";
import { MusicTab } from "./MusicTab";
import { Button, useConfirm } from "@/shared/components/ui";
import { tableDisplayName } from "@/shared/utils/table-name";

interface Props {
  store: Store;
  table: Table;
  categories: Category[];
  products: Product[];
  /** Food tab is usable only while the table has an active session. */
  foodOrderingEnabled?: boolean;
  /** Store lets customers open the table themselves on the first order (table_bound + customer_self). */
  canSelfOpen?: boolean;
  /** Music tab eligibility (Enterprise + license + QR mode/session). */
  musicEligibility?: QrMusicEligibility;
  /** Session id from the QR URL (`?s=`), forwarded to music actions. */
  querySessionId?: string | null;
}

type AppView = "menu" | "cart" | "success" | "track";

interface ProductModal {
  product: Product;
  selectedVariantId: string | null;
  selectedOptionIds: Map<string, string[]>;
  quantity: number;
  note: string;
}

function formatPrice(amount: number, currency: string): string {
  return new Intl.NumberFormat("th-TH", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
}

function computeModalPrice(modal: ProductModal): number {
  const base = modal.product.basePrice;
  const variantAdj = modal.selectedVariantId
    ? (modal.product.variants.find((v) => v.id === modal.selectedVariantId)?.priceAdjustment ?? 0)
    : 0;
  let modAdj = 0;
  modal.selectedOptionIds.forEach((optIds) => {
    for (const optId of optIds) {
      for (const group of modal.product.modifierGroups) {
        const opt = group.options.find((o) => o.id === optId);
        if (opt) modAdj += opt.priceAdjustment;
      }
    }
  });
  return (base + variantAdj + modAdj) * modal.quantity;
}

function buildQrOrderItem(modal: ProductModal): QrOrderItem {
  const modifierOptionIds = [...modal.selectedOptionIds.values()].flat();
  return {
    productId: modal.product.id,
    variantId: modal.selectedVariantId ?? undefined,
    modifierOptionIds,
    quantity: modal.quantity,
    note: modal.note.trim() || undefined,
  };
}

// --- Sub-components ---

function CategoryTabs({
  categories,
  selectedId,
  onSelect,
}: {
  categories: Category[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
      <button
        onClick={() => onSelect(null)}
        className={`shrink-0 min-h-11 px-4 py-2 rounded-full text-sm font-medium transition-colors ${
          selectedId === null
            ? "bg-orange-700 text-white"
            : "bg-gray-100 text-gray-600"
        }`}
      >
        ทั้งหมด
      </button>
      {categories.map((cat) => (
        <button
          key={cat.id}
          onClick={() => onSelect(cat.id)}
            className={`shrink-0 min-h-11 px-4 py-2 rounded-full text-sm font-medium transition-colors ${
            selectedId === cat.id
              ? "bg-orange-700 text-white"
              : "bg-gray-100 text-gray-600"
          }`}
        >
          {cat.name}
        </button>
      ))}
    </div>
  );
}

/**
 * สถานะสต๊อกระดับการ์ดสินค้า (ยอดพร้อมขาย หักยอดจองแล้ว)
 * - ทุกตัวเลือกหมด = "หมด"
 * - แสดง "เหลือ n" เฉพาะสินค้าที่มีตัวเลือกเดียว — หลายตัวเลือกอาจแชร์ Stock Pool เดียวกัน
 *   การบวกรวมจะได้ตัวเลขที่ขายไม่ได้จริง จึงแสดงจำนวนที่ระดับตัวเลือกในหน้ารายละเอียดแทน
 */
function productStockHint(product: Product): { soldOut: boolean; units: number | undefined } {
  if (product.variants.length === 0) return { soldOut: false, units: undefined };
  const perVariant = product.variants.map((variant) => sellableVariantUnits(variant));
  const soldOut = perVariant.every((units) => units === 0);
  const units = product.variants.length === 1 ? perVariant[0] : undefined;
  return { soldOut, units };
}

const LOW_STOCK_HINT = 5;

function ProductCard({
  product,
  currency,
  onTap,
}: {
  product: Product;
  currency: string;
  onTap: () => void;
}) {
  const { soldOut, units } = productStockHint(product);
  return (
    <button
      onClick={onTap}
      disabled={soldOut}
      aria-disabled={soldOut}
      className="relative flex flex-col bg-white rounded-xl border border-gray-100 overflow-hidden text-left active:scale-95 transition-transform disabled:active:scale-100"
    >
      {soldOut && (
        <span className="absolute inset-0 z-10 flex items-center justify-center bg-white/70 text-base font-bold text-gray-700">
          หมด
        </span>
      )}
      {product.imageUrl ? (
        <Image
          src={product.imageUrl}
          alt={product.name}
          width={320}
          height={320}
          unoptimized
          referrerPolicy="no-referrer"
          className="w-full aspect-square object-cover"
        />
      ) : (
        <div className="w-full aspect-square bg-gray-50 flex items-center justify-center">
          <span className="text-3xl">🍽️</span>
        </div>
      )}
      <div className="p-2">
        <p className="text-sm font-semibold text-gray-900 line-clamp-2">{product.name}</p>
        <p className="text-sm text-orange-700 font-medium mt-0.5">
          {formatPrice(product.basePrice, currency)}
        </p>
        {units !== undefined && units > 0 && units <= LOW_STOCK_HINT && (
          <p className="mt-0.5 text-[11px] font-medium text-red-600">เหลือ {units}</p>
        )}
      </div>
    </button>
  );
}

function ModifierGroupSelector({
  group,
  selectedOptionIds,
  onChange,
}: {
  group: ModifierGroup;
  selectedOptionIds: string[];
  onChange: (optionIds: string[]) => void;
}) {
  const isSingle = group.selectionType === "single";

  function toggleOption(optId: string) {
    if (isSingle) {
      onChange([optId]);
    } else {
      if (selectedOptionIds.includes(optId)) {
        onChange(selectedOptionIds.filter((id) => id !== optId));
      } else {
        onChange([...selectedOptionIds, optId]);
      }
    }
  }

  return (
    <div className="mb-4">
      <p className="text-sm font-semibold text-gray-800 mb-1">
        {group.name}
        {group.isRequired && <span className="text-red-600 ml-1">*</span>}
      </p>
      <div className="space-y-1">
        {group.options.map((opt) => {
          const checked = selectedOptionIds.includes(opt.id);
          return (
            <label
              key={opt.id}
              className={`min-h-11 flex items-center justify-between px-3 py-2 rounded-lg border cursor-pointer transition-colors ${
                checked ? "border-orange-400 bg-orange-50" : "border-gray-200 bg-white"
              }`}
            >
              <div className="flex items-center gap-2">
                <input
                  type={isSingle ? "radio" : "checkbox"}
                  checked={checked}
                  onChange={() => toggleOption(opt.id)}
                  className="accent-orange-500"
                />
                <span className="text-sm text-gray-800">{opt.name}</span>
              </div>
              {opt.priceAdjustment !== 0 && (
                <span className="text-xs text-gray-500">
                  {opt.priceAdjustment > 0 ? "+" : ""}
                  {opt.priceAdjustment}
                </span>
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}

function ProductModal({
  modal,
  currency,
  onClose,
  onAdd,
  onChange,
}: {
  modal: ProductModal;
  currency: string;
  onClose: () => void;
  onAdd: () => void;
  onChange: (patch: Partial<ProductModal>) => void;
}) {
  const { product } = modal;
  const price = computeModalPrice(modal);

  // Validate required groups
  const missingRequired = product.modifierGroups
    .filter((g) => g.isRequired)
    .some((g) => (modal.selectedOptionIds.get(g.id) ?? []).length === 0);

  const missingVariant = product.variants.length > 0 && !modal.selectedVariantId;
  const canAdd = !missingRequired && !missingVariant;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-sm sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl max-h-[90vh] flex flex-col">
        {product.imageUrl && (
          <Image
            src={product.imageUrl}
            alt={product.name}
            width={384}
            height={160}
            unoptimized
            referrerPolicy="no-referrer"
            className="w-full h-40 object-cover rounded-t-2xl"
          />
        )}
        <div className="p-4 flex-1 overflow-y-auto">
          <h2 className="text-lg font-bold text-gray-900">{product.name}</h2>
          {product.description && (
            <p className="text-sm text-gray-500 mt-1">{product.description}</p>
          )}

          {product.variants.length > 0 && (
            <div className="mt-4 mb-4">
              <p className="text-sm font-semibold text-gray-800 mb-1">
                 ขนาด / ตัวเลือก <span className="text-red-600">*</span>
              </p>
              <div className="space-y-1">
                {product.variants.map((v) => {
                  const units = sellableVariantUnits(v);
                  const soldOut = units === 0;
                  return (
                  <label
                    key={v.id}
                    className={`min-h-11 flex items-center justify-between px-3 py-2 rounded-lg border transition-colors ${
                      soldOut ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                    } ${
                      modal.selectedVariantId === v.id
                        ? "border-orange-400 bg-orange-50"
                        : "border-gray-200 bg-white"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        checked={modal.selectedVariantId === v.id}
                        disabled={soldOut}
                        onChange={() => onChange({ selectedVariantId: v.id })}
                        className="accent-orange-500"
                      />
                      <span className="text-sm text-gray-800">{v.name}</span>
                      {soldOut ? (
                        <span className="text-xs font-semibold text-gray-500">หมด</span>
                      ) : units !== undefined && units <= LOW_STOCK_HINT ? (
                        <span className="text-xs font-medium text-red-600">เหลือ {units}</span>
                      ) : null}
                    </div>
                    {v.priceAdjustment !== 0 && (
                      <span className="text-xs text-gray-500">
                        {v.priceAdjustment > 0 ? "+" : ""}
                        {v.priceAdjustment}
                      </span>
                    )}
                  </label>
                  );
                })}
              </div>
            </div>
          )}

          {product.modifierGroups.map((group) => (
            <ModifierGroupSelector
              key={group.id}
              group={group}
              selectedOptionIds={modal.selectedOptionIds.get(group.id) ?? []}
              onChange={(ids) => {
                const next = new Map(modal.selectedOptionIds);
                next.set(group.id, ids);
                onChange({ selectedOptionIds: next });
              }}
            />
          ))}

          <div className="mt-2">
             <p className="text-sm font-semibold text-gray-800 mb-1">หมายเหตุ (ไม่บังคับ)</p>
            <input
              type="text"
              value={modal.note}
              onChange={(e) => onChange({ note: e.target.value })}
              placeholder="เช่น ไม่เผ็ด"
              className="w-full min-h-11 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-orange-400"
              maxLength={100}
            />
          </div>
        </div>

        <div className="p-4 border-t border-gray-100">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <button
                aria-label="ลดจำนวน"
                onClick={() => onChange({ quantity: Math.max(1, modal.quantity - 1) })}
                className="min-w-11 min-h-11 rounded-full bg-gray-100 text-gray-600 font-bold flex items-center justify-center"
              >
                −
              </button>
              <span className="text-base font-semibold w-6 text-center">{modal.quantity}</span>
              <button
                aria-label="เพิ่มจำนวน"
                onClick={() => onChange({ quantity: Math.min(99, modal.quantity + 1) })}
                className="min-w-11 min-h-11 rounded-full bg-orange-700 text-white font-bold flex items-center justify-center"
              >
                +
              </button>
            </div>
            <span className="text-base font-bold text-gray-900">{formatPrice(price, currency)}</span>
          </div>
          <button
            onClick={onAdd}
            disabled={!canAdd}
            className="w-full min-h-11 py-3 rounded-xl text-white font-semibold text-sm disabled:opacity-40 bg-orange-700 active:bg-orange-800 transition-colors"
          >
            เพิ่มลงออร์เดอร์
          </button>
        </div>
      </div>
    </div>
  );
}

function CartView({
  cart,
  currency,
  onBack,
  onRemove,
  onQuantityChange,
  onSubmit,
  isPending,
  submitLabel,
  error,
  notice,
  onCheckOrders,
}: {
  cart: Cart;
  currency: string;
  onBack: () => void;
  onRemove: (key: string) => void;
  onQuantityChange: (key: string, qty: number) => void;
  onSubmit: () => void;
  isPending: boolean;
  submitLabel: string;
  error: string | null;
  notice: string | null;
  /** มีเมื่อยังไม่รู้ว่าออเดอร์ครั้งก่อนถึงร้านหรือไม่ */
  onCheckOrders?: () => void;
}) {
  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 p-4 border-b border-gray-100">
        <button aria-label="กลับไปหน้าเมนู" onClick={onBack} className="text-gray-500 min-w-11 min-h-11 flex items-center justify-center">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h2 className="text-base font-bold text-gray-900">ออร์เดอร์ของคุณ</h2>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {cart.items.map((item) => (
          <div key={item.key} className="flex gap-3">
            <div className="flex-1">
              <p className="text-sm font-semibold text-gray-900">{item.productName}</p>
              {item.variant && (
                <p className="text-xs text-gray-500">{item.variant.name}</p>
              )}
              {item.modifiers.length > 0 && (
                <p className="text-xs text-gray-500">
                  {item.modifiers.map((m) => m.option.name).join(", ")}
                </p>
              )}
              {item.note && <p className="text-xs text-gray-400 italic">{item.note}</p>}
              <p className="text-sm text-orange-700 font-medium mt-0.5">
                {formatPrice(item.totalPrice, currency)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => onQuantityChange(item.key, item.quantity - 1)}
                aria-label={`ลดจำนวน ${item.productName}`}
                className="min-w-11 min-h-11 rounded-full bg-gray-100 text-gray-600 font-bold text-sm flex items-center justify-center"
              >
                −
              </button>
              <span className="text-sm font-semibold w-4 text-center">{item.quantity}</span>
              <button
                onClick={() => onQuantityChange(item.key, Math.min(99, item.quantity + 1))}
                aria-label={`เพิ่มจำนวน ${item.productName}`}
                className="min-w-11 min-h-11 rounded-full bg-orange-700 text-white font-bold text-sm flex items-center justify-center"
              >
                +
              </button>
              <button
                onClick={() => onRemove(item.key)}
                aria-label={`ลบ ${item.productName}`}
                className="min-w-11 min-h-11 rounded-full bg-red-50 text-red-400 text-sm flex items-center justify-center ml-1"
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="p-4 border-t border-gray-100">
        <div className="flex justify-between items-center mb-4">
          <span className="text-base font-bold text-gray-900">ยอดรวม</span>
          <span className="text-base font-bold text-gray-900">{formatPrice(cart.total, currency)}</span>
        </div>
        {notice && (
          <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">{notice}</p>
        )}
        {error && (
          <div className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            <p>{error}</p>
            {onCheckOrders && (
              <button type="button" onClick={onCheckOrders} className="mt-1 min-h-11 font-semibold underline">
                ดูออร์เดอร์โต๊ะนี้
              </button>
            )}
          </div>
        )}
        <Button
          loading={isPending}
          loadingText="กำลังส่งออร์เดอร์..."
          onClick={onSubmit}
          disabled={cart.items.length === 0}
          className="w-full min-h-11 py-3 rounded-xl bg-orange-700 text-white font-semibold text-sm disabled:opacity-40 active:bg-orange-800 transition-colors"
        >
          {submitLabel}
        </Button>
        <p className="text-xs text-gray-400 text-center mt-2">
          ชำระเงินที่เคาน์เตอร์เมื่อรับประทานเสร็จ
        </p>
      </div>
    </div>
  );
}

function SuccessScreen({
  orderNumber,
  onTrack,
  onOrderMore,
}: {
  orderNumber: string;
  onTrack: () => void;
  onOrderMore: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center flex-1 p-8 text-center">
      <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mb-4">
        <svg className="w-8 h-8 text-green-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <h2 className="text-xl font-bold text-gray-900 mb-2">ส่งออร์เดอร์แล้ว</h2>
      <p className="text-sm text-gray-500 mb-1">เลขออร์เดอร์ของคุณ</p>
      <p className="text-2xl font-bold text-orange-700 mb-4">{orderNumber}</p>
      <p className="text-sm text-gray-400 mb-6">ร้านกำลังเตรียมออร์เดอร์ของคุณ</p>
      <button onClick={onTrack} className="w-full max-w-xs min-h-11 py-3 rounded-xl bg-orange-700 text-white font-semibold text-sm active:bg-orange-800 transition-colors">
        ติดตามออร์เดอร์
      </button>
      <button onClick={onOrderMore} className="w-full max-w-xs min-h-11 py-3 mt-2 rounded-xl bg-gray-100 text-gray-700 font-semibold text-sm">
        สั่งเพิ่ม
      </button>
    </div>
  );
}

// U12: สี badge ตาม stage ที่ลูกค้าเห็น (ค่าสีเดิมคงเดิม — เปลี่ยน key ให้ตรง timeline)
const STAGE_BADGE_STYLE: Record<CustomerStage, string> = {
  received: "bg-orange-100 text-orange-700",
  preparing: "bg-blue-100 text-blue-700",
  ready: "bg-emerald-100 text-emerald-700",
  served: "bg-green-100 text-green-700",
  closed: "bg-gray-100 text-gray-500",
};

function TrackView({
  orders,
  currency,
  loading,
  loadError,
  onRefresh,
  onBack,
  onService,
  onCancel,
  serviceMsg,
  servicePending,
  serviceButtons,
  requests,
  paid,
  tableLabel,
}: {
  orders: readonly CustomerOrderView[];
  currency: string;
  loading: boolean;
  loadError: string | null;
  onRefresh: () => void;
  onBack: () => void;
  onService: (type: ServiceRequestType, reason?: string, okMsg?: string) => void;
  onCancel: (orderId: string) => void;
  serviceMsg: ServiceNotice | null;
  servicePending: boolean;
  serviceButtons: ServiceButtonConfig[];
  requests: readonly CustomerServiceRequest[];
  paid: boolean;
  tableLabel: string;
}) {
  // จ่ายแล้วไม่ต้องขอบิลอีก — เหลือเฉพาะปุ่มเรียกพนักงานเรื่องอื่น
  const availableButtons = paid ? serviceButtons.filter((b) => b.key !== "request_bill") : serviceButtons;
  const unpaidTotal = orders
    .filter((o) => o.status !== "paid" && o.status !== "voided" && o.status !== "cancelled")
    .reduce((s, o) => s + o.total, 0);
  const { confirm, confirmDialog } = useConfirm();

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 p-4 border-b border-gray-100">
        <button aria-label="กลับไปหน้าเมนู" onClick={onBack} className="text-gray-500 min-w-11 min-h-11 flex items-center justify-center">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h2 className="text-base font-bold text-gray-900 flex-1">ออร์เดอร์โต๊ะนี้</h2>
        <button onClick={onRefresh} aria-label="รีเฟรช" className="text-gray-400 min-w-11 min-h-11 flex items-center justify-center">
          <svg className={`w-5 h-5 ${loading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {loadError && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{loadError}</p>
        )}
        {paid && <ThankYouCard />}
        {orders.length === 0 ? (
          // โหลดไม่ได้ ≠ ไม่มีออเดอร์ — บอกว่า "ยังไม่มี" ตอนเน็ตหลุดจะทำให้ลูกค้าสั่งซ้ำ
          loadError ? null : (
            <p className="text-sm text-gray-400 text-center mt-8">
              {loading ? "กำลังโหลด..." : "ยังไม่มีออร์เดอร์"}
            </p>
          )
        ) : (
          orders.map((order) => (
            // U12: data-qr-order-card ให้ E2E อ้างการ์ดของออเดอร์นั้น ๆ ได้ตรงไปตรงมา
            <div key={order.id} data-qr-order-card={order.id} className="rounded-xl border border-gray-100 bg-white p-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-gray-900">#{order.orderNumber}</p>
                {order.status === "paid" ? (
                  <span className="rounded-full px-2.5 py-1 text-xs font-semibold bg-green-100 text-green-700">ชำระแล้ว</span>
                ) : (
                  // U12: badge จาก stage ที่ derive ฝั่ง server (timeline) — ไม่เห็น version/key/actor
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STAGE_BADGE_STYLE[order.stage]}`}>
                    {customerOrderLabel(order)}
                  </span>
                )}
              </div>
              <ul className="mt-2 space-y-1">
                {order.items.map((it) => {
                  const struck = it.voided || order.outcome === "cancelled";
                  return (
                  <li key={it.id} className={`flex justify-between text-sm ${it.voided ? "text-gray-300" : struck ? "text-gray-400" : "text-gray-600"}`}>
                    <span className={struck ? "line-through" : ""}>
                      {it.quantity}× {it.productName}
                      {it.variantName ? ` (${it.variantName})` : ""}
                      {it.voided && (
                        <span className="ml-1 text-red-400 no-underline">({it.voidedReason ?? "ของหมด"})</span>
                      )}
                    </span>
                    <span className={struck ? "line-through" : ""}>{formatPrice(it.totalPrice, currency)}</span>
                  </li>
                  );
                })}
              </ul>
              {/* ใบที่ยกเลิก/ย้ายไปรวมบิลแล้วไม่มียอดต้องจ่ายของตัวเอง — ไม่แสดงยอดให้เข้าใจผิด */}
              {!order.outcome && (
                <div className="mt-2 flex justify-between border-t border-gray-50 pt-2 text-sm font-semibold text-gray-900">
                  <span>รวม</span>
                  <span>{formatPrice(order.total, currency)}</span>
                </div>
              )}
              {/* U12: ปุ่มยกเลิก server ตัดสินให้แล้ว (canCancel = ก่อนครัวรับ ทั้งรูปแบบเก่า/ใหม่) */}
              {order.canCancel && (
                <button
                    onClick={async () => {
                      const ok = await confirm({
                        title: "ยกเลิกออเดอร์",
                        message: `ยกเลิกออเดอร์ #${order.orderNumber}?`,
                        confirmLabel: "ยกเลิกออเดอร์",
                        cancelLabel: "ไม่ยกเลิก",
                        danger: true,
                      });
                      if (ok) onCancel(order.id);
                    }}
                    disabled={servicePending}
                    className="mt-2 w-full min-h-11 rounded-lg border border-red-200 text-red-600 text-xs font-semibold disabled:opacity-50"
                  >
                    ยกเลิกออเดอร์
                  </button>
                )}
            </div>
          ))
        )}
      </div>

      <div className="p-4 border-t border-gray-100 space-y-2">
        <PendingRequests requests={requests} tableLabel={tableLabel} />
        {orders.length > 0 && !paid && (
          <div className="flex justify-between text-sm font-bold text-gray-900">
            <span>ยอดที่ต้องชำระ</span>
            <span>{formatPrice(unpaidTotal, currency)}</span>
          </div>
        )}
        {serviceMsg && (
          <p role={serviceMsg.isError ? "alert" : "status"} className={`text-center text-sm ${serviceMsg.isError ? "text-red-700" : "text-green-700"}`}>
            {serviceMsg.text}
          </p>
        )}
        <ServiceSheetButton buttons={availableButtons} requests={requests} pending={servicePending} onService={onService} />
      </div>

      {confirmDialog}
    </div>
  );
}

// --- Main component ---

export default function QrOrderingApp({
  store,
  table,
  categories,
  products,
  foodOrderingEnabled = true,
  canSelfOpen = false,
  musicEligibility,
  querySessionId = null,
}: Props) {
  const musicTabAvailable = !!musicEligibility?.canViewQueue;
  // In customer_self stores the food tab is usable before a session exists:
  // placing the first order opens the table session automatically.
  const foodTabUsable = foodOrderingEnabled || canSelfOpen;
  const orderSubmitLabel =
    !foodOrderingEnabled && canSelfOpen ? "สั่งและเปิดโต๊ะ" : "ส่งออร์เดอร์";
  // เริ่มที่อาหารเสมอ — โต๊ะยังไม่เปิดก็ต้องบอกให้รู้ ไม่ใช่พาไปหน้าขอเพลงเงียบ ๆ
  const [mainTab, setMainTab] = useState<"food" | "music">("food");
  const [view, setView] = useState<AppView>("menu");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [cart, setCart] = useState<Cart>(() => emptyCart(store.id));
  const [productModal, setProductModal] = useState<ProductModal | null>(null);
  const [orderNumber, setOrderNumber] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [cartNotice, setCartNotice] = useState<string | null>(null);
  // การส่งที่ยังไม่รู้ผล (เน็ตหลุด) — ส่งใหม่ด้วยรหัสคำขอเดิม ร้านที่ไม่มีการกันซ้ำต้องให้ลูกค้ายืนยันก่อน
  const [attempt, setAttempt] = useState<QrSubmitAttempt | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const { confirm, confirmDialog } = useConfirm();
  const [isPending, startTransition] = useTransition();

  // --- ตะกร้าอยู่รอดการรีเฟรช: แยกตามโต๊ะและรอบของโต๊ะ ---
  const cartStorageKey = qrCartStorageKey(store.id, table.id);
  const tableSession = table.sessionStartedAt ?? null;
  const restoredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (restoredKeyRef.current === cartStorageKey) return;
    restoredKeyRef.current = cartStorageKey;
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(cartStorageKey);
    } catch {
      /* ignore */
    }
    const draft = parseCartDraft(raw, tableSession, Date.now());
    startTransition(() => {
      if (draft) {
        const restored = restoreCart(draft, products, store.id);
        // ลูกค้าอาจแตะเมนูไปแล้วก่อนกู้คืนเสร็จ — ไม่ทับของใหม่
        setCart((current) => (current.items.length > 0 ? current : restored.cart));
        setCartNotice(restoredCartNotice(restored));
        setAttempt(draft.attempt ?? null);
      }
      setDraftReady(true);
    });
  }, [cartStorageKey, products, store.id, tableSession]);
  useEffect(() => {
    if (!draftReady) return;
    try {
      if (cart.items.length === 0) localStorage.removeItem(cartStorageKey);
      else localStorage.setItem(cartStorageKey, JSON.stringify(toCartDraft(cart, tableSession, attempt, Date.now())));
    } catch {
      /* ignore */
    }
  }, [attempt, cart, cartStorageKey, draftReady, tableSession]);

  // --- Order tracking + service requests ---
  const storageKey = `qr-orders:${store.id}:${table.id}`;
  const [myOrderIds, setMyOrderIds] = useState<string[]>([]);
  const [trackedOrders, setTrackedOrders] = useState<CustomerOrderView[]>([]);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [serviceRequests, setServiceRequests] = useState<CustomerServiceRequest[]>([]);
  const [visitPaid, setVisitPaid] = useState(false);
  const [serviceMsg, setServiceMsg] = useState<ServiceNotice | null>(null);
  const [servicePending, startServiceTransition] = useTransition();

  useEffect(() => {
    let ids: string[] | null = null;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) ids = JSON.parse(raw);
    } catch {
      /* ignore */
    }
    if (ids && ids.length > 0) {
      startServiceTransition(() => setMyOrderIds(ids));
    }
  }, [storageKey]);

  const persistOrderIds = useCallback(
    (ids: string[]) => {
      setMyOrderIds(ids);
      try {
        localStorage.setItem(storageKey, JSON.stringify(ids));
      } catch {
        /* ignore */
      }
    },
    [storageKey],
  );

  const refreshTracked = useCallback(
    (ids: string[]) => {
      startServiceTransition(async () => {
        // ดึงเสมอแม้ ids ว่าง — ออเดอร์ที่พนักงานเพิ่มจาก POS ผูกโต๊ะนี้ต้องเห็นด้วย
        setTrackLoading(true);
        try {
          const res = await getTableOrdersAction(store.id, table.id, ids);
          setTrackError(res.error);
          if (!res.error) {
            setTrackedOrders(res.orders);
            setServiceRequests(res.requests);
            setVisitPaid(res.paid);
          }
        } catch (e) {
          // รายการเดิมยังอยู่บนจอ — รอบถัดไป (15 วิ) ลองใหม่เอง
          setTrackError(connectionErrorText(e, "เชื่อมต่อไม่ได้ สถานะอาจไม่ใช่ล่าสุด"));
        } finally {
          setTrackLoading(false);
        }
      });
    },
    [store.id, table.id],
  );

  // Refresh statuses while viewing the tracking screen (poll every 15s).
  useEffect(() => {
    if (view !== "track") return;
    refreshTracked(myOrderIds);
    const id = setInterval(() => refreshTracked(myOrderIds), 15000);
    return () => clearInterval(id);
  }, [view, myOrderIds, refreshTracked]);

  function callService(type: ServiceRequestType, reason?: string, okMsg?: string) {
    setServiceMsg(null);
    startServiceTransition(async () => {
      try {
        const res = await requestServiceAction(store.id, table.id, type, reason);
        if (res.error) {
          setServiceMsg({ text: res.error, isError: true });
          return;
        }
        setServiceMsg({ text: okMsg ?? "แจ้งพนักงานแล้ว กำลังไปหาคุณ", isError: false });
        refreshTracked(myOrderIds);
      } catch (e) {
        setServiceMsg({ text: connectionErrorText(e, "เชื่อมต่อไม่ได้ ยังไม่ยืนยันว่าแจ้งพนักงานแล้ว ลองอีกครั้ง"), isError: true });
      }
    });
  }

  function cancelOrder(orderId: string) {
    setServiceMsg(null);
    startServiceTransition(async () => {
      const res: Awaited<ReturnType<typeof cancelQrOrderAction>> = await cancelQrOrderAction(store.id, table.id, orderId).catch((e: unknown) => ({
        ok: false,
        error: connectionErrorText(e, "เชื่อมต่อไม่ได้ ยังไม่ยืนยันว่ายกเลิกแล้ว ลองอีกครั้ง"),
      }));
      // U12: cancel แพ้ race → server คืนสถานะปัจจุบันมาด้วย ให้ merge ทันที
      // เพื่อให้การ์ดออเดอร์สะท้อนความจริงล่าสุด (ไม่รอ refresh รอบหน้า)
      const current = res.currentOrder;
      if (current) {
        setTrackedOrders((prev) => prev.map((o) => (o.id === current.id ? current : o)));
      }
      if (res.error) {
        setServiceMsg({ text: res.error, isError: true });
        refreshTracked(myOrderIds);
        return;
      }
      setServiceMsg({ text: "ยกเลิกออเดอร์แล้ว", isError: false });
      refreshTracked(myOrderIds);
    });
  }

  // Only show categories that actually have orderable (QR) products on the menu.
  const visibleCategories = categories.filter((c) =>
    products.some((p) => p.categoryId === c.id),
  );

  const visibleProducts =
    selectedCategoryId === null
      ? products
      : products.filter((p) => p.categoryId === selectedCategoryId);

  function openProductModal(product: Product) {
    const defaultVariantId =
      product.variants.length === 1 ? product.variants[0].id : null;
    const defaultOptions = new Map<string, string[]>();
    for (const group of product.modifierGroups) {
      const defaultOpt = group.options.find((o) => o.isDefault);
      if (defaultOpt) defaultOptions.set(group.id, [defaultOpt.id]);
    }
    setProductModal({
      product,
      selectedVariantId: defaultVariantId,
      selectedOptionIds: defaultOptions,
      quantity: 1,
      note: "",
    });
  }

  function handleAddToCart() {
    if (!productModal) return;
    const item = buildQrOrderItem(productModal);
    const { product } = productModal;

    const variant = item.variantId
      ? product.variants.find((v) => v.id === item.variantId) ?? null
      : null;

    const allOptions = product.modifierGroups.flatMap((g) => g.options);
    const modifiers: { groupId: string; groupName: string; option: (typeof allOptions)[number] }[] = [];
    for (const optId of item.modifierOptionIds) {
      const opt = allOptions.find((o) => o.id === optId);
      const group = product.modifierGroups.find((g) => g.options.some((o) => o.id === optId));
      if (!opt || !group) {
        setSubmitError("เมนูมีการเปลี่ยนแปลง กรุณาโหลดหน้าใหม่");
        return;
      }
      modifiers.push({ groupId: group.id, groupName: group.name, option: opt });
    }

    setCart((prev) =>
      addToCart(prev, { product, variant, modifiers, quantity: productModal.quantity, note: productModal.note.trim() || undefined }),
    );
    setProductModal(null);
  }

  async function handleSubmit() {
    setSubmitError(null);
    const fingerprint = cartFingerprint(cart);
    // U4: ส่งซ้ำรายการเดิมหลังเน็ตหลุด = รหัสคำขอเดิม (ได้ผลเดิมกลับมา ไม่สร้างออเดอร์ซ้ำ)
    const retry = attempt?.fingerprint === fingerprint ? attempt : null;
    // การกันซ้ำด้วยรหัสคำขอมีเฉพาะร้าน unified; ตะกร้าที่แก้หลังเน็ตหลุดก็เป็นคำขอใหม่ → ให้ลูกค้าตรวจก่อน
    if (attempt && !(retry && store.unifiedPosEnabled)) {
      const ok = await confirm({
        title: "ส่งอีกครั้งไหม?",
        message: "ครั้งก่อนอินเทอร์เน็ตหลุด ออเดอร์อาจถึงร้านแล้ว กรุณาดู “ออร์เดอร์โต๊ะนี้” ก่อน ถ้ายังไม่มีรายการค่อยส่งใหม่",
        confirmLabel: "ยังไม่มี ส่งอีกครั้ง",
        cancelLabel: "กลับไปตรวจ",
      });
      if (!ok) return;
    }
    const operationKey =
      retry?.key ??
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `qr-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
    const qrItems: QrOrderItem[] = cart.items.map((item) => ({
      productId: item.productId,
      variantId: item.variant?.id,
      modifierOptionIds: item.modifiers.map((m) => m.option.id),
      quantity: item.quantity,
      note: item.note,
    }));

    startTransition(async () => {
      let result: Awaited<ReturnType<typeof submitQrOrderAction>>;
      try {
        result = await submitQrOrderAction(store.id, table.id, qrItems, operationKey);
      } catch (e) {
        const text = connectionErrorText(
          e,
          "เชื่อมต่อไม่ได้ รายการยังอยู่ครบ กรุณาดู “ออร์เดอร์โต๊ะนี้” ก่อนส่งอีกครั้ง",
        );
        setAttempt({ key: operationKey, fingerprint });
        setSubmitError(text);
        return;
      }
      setAttempt(null);
      if (result.error) {
        setSubmitError(result.error);
        return;
      }
      if (result.orderId) {
        persistOrderIds([...new Set([result.orderId, ...myOrderIds])]);
      }
      setOrderNumber(result.orderNumber);
      setCartNotice(null);
      setCart(emptyCart(store.id));
      setView("success");
    });
  }

  const cartCount = cart.items.reduce((s, i) => s + i.quantity, 0);

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col w-full max-w-md sm:max-w-3xl mx-auto">
      {confirmDialog}
      {/* Header */}
      <header className="bg-white border-b border-gray-100 px-4 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-gray-400">โต๊ะ {tableDisplayName(table)}</p>
          <h1 className="text-base font-bold text-gray-900 truncate">{store.name}</h1>
        </div>
        {foodTabUsable && view !== "track" && view !== "success" && (
          <button
            onClick={() => setView("track")}
            className="shrink-0 min-h-11 px-3 rounded-full bg-orange-50 text-orange-700 text-xs font-semibold"
          >
            ออร์เดอร์โต๊ะนี้
          </button>
        )}
      </header>

      {/* Food / Music tab switcher (only when the music tab is available) */}
      {musicTabAvailable && (
        <div className="flex border-b border-gray-100 bg-white">
          <button
            onClick={() => setMainTab("food")}
            className={`flex-1 min-h-11 py-3 text-sm font-semibold transition-colors ${
              mainTab === "food" ? "text-orange-700 border-b-2 border-orange-700" : "text-gray-400"
            }`}
          >
            สั่งอาหาร
          </button>
          <button
            onClick={() => setMainTab("music")}
            className={`flex-1 min-h-11 py-3 text-sm font-semibold transition-colors ${
              mainTab === "music" ? "text-orange-700 border-b-2 border-orange-700" : "text-gray-400"
            }`}
          >
            ขอเพลง
          </button>
        </div>
      )}

      {mainTab === "music" && musicEligibility ? (
        <MusicTab
          storeId={store.id}
          tableId={table.id}
          querySessionId={querySessionId}
          eligibility={musicEligibility}
        />
      ) : !foodTabUsable ? (
        <TableClosedNotice
          storeId={store.id}
          tableId={table.id}
          tableLabel={tableDisplayName(table)}
          icon="🍽️"
          title="โต๊ะนี้ยังไม่เปิดให้สั่งอาหาร"
          message="กดเรียกพนักงานให้เปิดโต๊ะ แล้วสั่งอาหารจากหน้านี้ได้เลย"
          serviceButtons={store.serviceButtons}
          onMusic={musicTabAvailable ? () => setMainTab("music") : undefined}
        />
      ) : view === "success" && orderNumber ? (
        <SuccessScreen
          orderNumber={orderNumber}
          onTrack={() => setView("track")}
          onOrderMore={() => setView("menu")}
        />
      ) : view === "track" ? (
        <TrackView
          orders={trackedOrders}
          currency={store.currencyCode}
          loading={trackLoading}
          loadError={trackError}
          onRefresh={() => refreshTracked(myOrderIds)}
          onBack={() => setView("menu")}
          onService={callService}
          onCancel={cancelOrder}
          serviceMsg={serviceMsg}
          servicePending={servicePending}
          serviceButtons={store.serviceButtons}
          requests={serviceRequests}
          paid={visitPaid}
          tableLabel={tableDisplayName(table)}
        />
      ) : view === "cart" ? (
        <CartView
          cart={cart}
          currency={store.currencyCode}
          onBack={() => setView("menu")}
          onRemove={(key) => setCart((prev) => removeFromCart(prev, key))}
          onQuantityChange={(key, qty) => setCart((prev) => updateQuantity(prev, key, qty))}
          onSubmit={handleSubmit}
          isPending={isPending}
          submitLabel={orderSubmitLabel}
          error={submitError}
          notice={cartNotice}
          onCheckOrders={attempt ? () => setView("track") : undefined}
        />
      ) : (
        <>
          {/* Category tabs */}
          <div className="bg-white px-4 pt-3 pb-2 sticky top-0 z-10 border-b border-gray-100">
            <CategoryTabs
              categories={visibleCategories}
              selectedId={selectedCategoryId}
              onSelect={setSelectedCategoryId}
            />
          </div>

          {/* Product grid */}
          <div className="flex-1 p-4">
            {cartNotice && cartCount === 0 && (
              <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">{cartNotice}</p>
            )}
            {visibleProducts.length === 0 ? (
              <p className="text-sm text-gray-400 text-center mt-8">ไม่มีรายการในหมวดนี้</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {visibleProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    currency={store.currencyCode}
                    onTap={() => openProductModal(product)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Cart bar */}
          {cartCount > 0 && (
            <div className="sticky bottom-0 p-4 bg-white border-t border-gray-100">
              {(submitError || cartNotice) && (
                <p className={`text-xs text-center mb-2 ${submitError ? "text-red-600" : "text-amber-800"}`}>
                  {submitError ?? cartNotice}
                </p>
              )}
              <button
                onClick={() => setView("cart")}
                className="w-full min-h-11 py-3 px-4 rounded-xl bg-orange-700 text-white font-semibold text-sm flex items-center justify-between active:bg-orange-800 transition-colors"
              >
                <span className="bg-white text-orange-700 text-xs font-bold rounded-full w-5 h-5 flex items-center justify-center">
                  {cartCount}
                </span>
                <span>ดูออร์เดอร์</span>
                <span>{formatPrice(cart.total, store.currencyCode)}</span>
              </button>
            </div>
          )}
        </>
      )}

      {/* Product modal */}
      {productModal && (
        <ProductModal
          modal={productModal}
          currency={store.currencyCode}
          onClose={() => setProductModal(null)}
          onAdd={handleAddToCart}
          onChange={(patch) => setProductModal((prev) => prev ? { ...prev, ...patch } : null)}
        />
      )}
    </div>
  );
}
