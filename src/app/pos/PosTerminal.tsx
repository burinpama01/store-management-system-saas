"use client";

import { connectionErrorText } from "@/shared/utils/connection-error";
import { decidePosLeave, POS_LEAVE_EVENT, type PosLeaveDetail } from "@/shared/pos/leave-pos";
import { PrintQueueAlert } from "@/modules/printing/PrintQueueAlert";
import { posPaymentLabel } from "@/modules/pos/payment-label";
import { BILL_CANCEL_REASONS, normalizeReason, QR_REJECT_REASONS, TICKET_DELETE_REASONS } from "@/modules/pos/cancel-reasons";
import { cashRoundingBaht, DELIVERY_PAYMENT_PREFIX, percentOfBaht, riderCashHint, type DeliveryApp } from "@/modules/delivery-apps/gp";
import { addCashNote, CASH_NOTES, cashShortfall } from "@/modules/pos/cash-received";
import { memo, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, type KeyboardEvent, type ReactNode, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { DisplayPairingPanel } from "./DisplayPairingPanel";
import { ConnectionBadge } from "@/shared/components/ConnectionBadge";
import { GuideHelpLink } from "@/shared/components/GuideHelpLink";
import { POS_TOPBAR_ACTIONS_ID } from "@/modules/pos/topbar-slot";
import { onPosCommand, onPosTableSelection } from "@/modules/pos/section-bus";
import {
  POS_TILE_GRID_CLASS,
  POS_TILE_SIZE_LABEL,
  getTileSnapshot,
  nextTileSize,
  serverTileSize,
  subscribeTileSize,
  writeTileSize,
  type PosTileSize,
} from "@/modules/pos/tile-size";
// การจับคู่คำพูดกับชื่อตัวเลือกอยู่ในโมดูล voice-pos (ทดสอบแยกได้ และ normalize
// ภาษาไทย/เปอร์เซ็นต์อยู่ที่เดียวกับตัวแปลงตัวเลขของ parser)
import { matchesVoiceChoicePhrase, normalizeVoiceChoicePhrase } from "@/modules/voice-pos/parser";
import type { Category, Product, ProductVariant, ModifierOption, ModifierGroup } from "@/modules/catalog/types";
import type { Cart, CartItem, DiscountType, Order, PaymentMethod, ReceiptMissionProgress, SavedOrderTicket } from "@/modules/pos/types";
import {
  emptyCart,
  addToCart,
  updateQuantity,
  removeFromCart,
  applyDeliveryGp,
  applyDiscount,
  applyOrderDiscount,
  applyItemDiscount,
  removeItemDiscount,
  replaceCartItems,
} from "@/modules/pos/cart";
import type { AddToCartInput } from "@/modules/pos/cart";
import {
  checkoutAndPayAction,
  collectPaymentAction,
  searchPosCustomersAction,
  verifyPosMemberCodeAction,
  listPosMemberPassesAction,
  type PosMemberVerification,
  evaluatePosCouponAction,
  listPosCustomerVouchersAction,
  listPosMissionProgressAction,
  registerPosCustomerAction,
  listSavedTicketsAction,
  saveSavedTicketAction,
  deleteSavedTicketAction,
  finishSavedTicketAction,
  getReceiptLoyaltyClaimAction,
  listOrdersHistoryAction,
  listTodayOrdersAction,
  changeOrderPaymentMethodAction,
  voidOrderAction,
  addItemsToTableAction,
  listOpenQrOrdersAction,
  consolidateTableBillAction,
  openUnpaidBillAction,
  finishTableBillAction,
  voidTableQrItemAction,
  prepareTrueMoneyQrAction,
  prepareBeamQrAction,
  getBeamPaymentStatusAction,
  cancelBeamQrAction,
  type RewardProductLine,
} from "./actions";
import { useSearchParams } from "next/navigation";
import {
  applyKeypadKey,
  availableDiscountPresets,
  couponCartKey,
  DISCOUNT_REASON_PRESETS,
  isCompleteThaiMobile,
  isRegistrablePhone,
  pickAutoSelectCustomer,
  shouldAutoSearchCustomer,
  usableVouchers,
  type KeypadKey,
  type PosRewardVoucher,
} from "@/modules/pos/loyalty-coupon-ux";
import { signOut } from "../(dashboard)/actions";
import type { CustomerProfile } from "@/modules/customers/types";
import type { MemberPass, PassSaleProduct } from "@/modules/prepaid-passes/types";
import { cartHasPassItems, formatPassExpiry, isPassCartItem, passLineExtraPrice } from "@/modules/prepaid-passes/rules";
import type { QrOrderView } from "@/modules/qr-ordering/types";
import { TABLE_BILL_LABEL, tableBillLabel } from "@/modules/pos/table-ticket";
import { CodCashHeldBanner, OnlineOrderAlertBanner, OnlineOrderTicketDialog, OnlineOrderTicketList, useOnlineOrderTickets } from "./OnlineOrderTickets";
import { usePosLongAlert, useRepeatingAlert } from "@/shared/notifications/alert-sound";
import type { Printer, ReceiptSettings } from "@/modules/stores/types";
import { printReceiptWithFallback, type ReceiptPrintResult } from "@/modules/printing/receipt-printer";
import { DIRECT_PRINT_SEE_ALERT_MESSAGE, describePrintError, isDirectPrintFailedError } from "@/modules/printing/launcher-direct-print";
import {
  describeStationPrintResult,
  dispatchOrderStationTickets,
  stationPrintNeedsAttention,
} from "@/modules/printing/station-print-client";
import type { StationRoutingStation } from "@/modules/printing/station-routing";
import { buildDefaultModifierSelections } from "@/modules/pos/default-modifiers";
import { CashSessionPanel } from "./CashSessionPanel";
import type { CashSession } from "@/modules/cashflow/types";
import { QrCode } from "@/shared/components/ui/QrCode";
import { LocalizedLoading, Button, SubmitButton, ModalDialog, useConfirm, useReasonPrompt } from "@/shared/components/ui";
import { buildPromptPayPayload } from "@/modules/printing/promptpay-qr";
import { formatPoints } from "@/shared/utils/points";
import { PrinterConnectionPanel } from "@/modules/printing/PrinterConnectionPanel";
import { TableBillModal } from "./TableBillModal";
import { TableOpenModal } from "./TableOpenModal";
import { TableQuickPrintModal } from "./TableQuickPrintModal";
import { SalesTargetBar } from "@/shared/components/SalesTargetBar";
import { countOrderTowardMission, missionProgressText } from "@/modules/missions/rules";
import type { PosMissionProgress } from "@/modules/missions/repository";
import { useRegisterVoiceCart, type VoiceCartApi } from "./unified/voice-cart-bridge";
import {
  publishCustomerDisplaySnapshot,
  resolveCustomerDisplayPublishCart,
  type CustomerDisplayCustomer,
  type CustomerDisplayPayment,
} from "@/modules/grocery-pos/customer-display";
import { leaveNetworkDisplay } from "@/modules/grocery-pos/network-display";
import { tableDisplayName } from "@/shared/utils/table-name";

// ─── Types ────────────────────────────────────────────────────────

type Phase = "ordering" | "payment" | "receipt";
type PayMethodChoice = "cash" | "qr_promptpay" | "truemoney" | "beam" | "delivery_app";
type PayConfirmOpts = {
  qrPaymentVerified?: boolean;
  trueMoneyConfirmReason?: string;
  beamGatewayPaymentId?: string;
};
type BeamQrView = {
  gatewayPaymentId: string;
  status: string;
  qrPayload: string | null;
  qrImageBase64: string | null;
};
const BEAM_OPEN_STATUSES = new Set(["CREATED", "PENDING", "REQUIRES_ACTION", "PROCESSING"]);
type TicketDraft = Pick<SavedOrderTicket, "tableId" | "tableNumber" | "customerName" | "note" | "buffetSessionId">;
type DiscountDraft = { mode: DiscountType; amount: string; percentage: string; note: string };
type HistoryRangeMode = "today" | "7d" | "30d" | "custom";
type BillHistoryRange = { mode: HistoryRangeMode; fromDate: string; toDate: string };
type AppliedCoupon = {
  couponId: string;
  code: string;
  discount: number;
  /** ตะกร้าตอนคำนวณยอดคูปองล่าสุด — ไม่ตรงกับตะกร้าปัจจุบัน = ต้องคำนวณใหม่ */
  cartKey: string;
  customerId: string | null;
};
type ReceiptOrder = {
  orderNumber: string;
  /** "บิลรวมโต๊ะ · โต๊ะ X" — ใบเสร็จของบิลรวมโต๊ะ */
  billLabel?: string;
  items: CartItem[];
  subtotal: number;
  discount: number;
  discountNote?: string;
  total: number;
  method: string;
  receivedAmount?: number;
  changeAmount?: number;
  loyaltyPointsEarned?: number;
  loyaltyPointsBalance?: number;
  /** ภารกิจสะสมที่บิลนี้ถูกนับ — พิมพ์ท้ายใบเสร็จ */
  missionProgress?: ReceiptMissionProgress[];
  /** QR รับแต้มท้ายใบเสร็จ (เฉพาะบิลที่ยังไม่ผูกลูกค้า) — ดึงหลังจ่ายเงินสำเร็จ */
  loyaltyClaim?: { url: string; code: string; points: number; expiresAt: string };
  /** true = กำลังรอ QR รับแต้มจาก server อยู่ (พิมพ์อัตโนมัติต้องรอก่อน ไม่งั้นได้ใบที่ไม่มี QR) */
  loyaltyClaimPending?: boolean;
  /** สร้าง QR ไม่สำเร็จ — หยุดพิมพ์เพื่อไม่ส่งใบที่ขาดสิทธิ์รับแต้มให้ลูกค้า */
  loyaltyClaimError?: string;
};

const EMPTY_TICKET_DRAFT: TicketDraft = {
  tableId: undefined,
  tableNumber: "",
  customerName: "",
  note: "",
  buffetSessionId: undefined,
};

const EMPTY_DISCOUNT_DRAFT: DiscountDraft = { mode: "amount", amount: "", percentage: "", note: "" };

interface PickerState {
  product: Product;
  selectedVariant: ProductVariant | null;
  selectedModifiers: Record<string, ModifierOption[]>;
  /** ใช้แพ็ก: ราคา = เฉพาะตัวเลือก/ขนาดที่ไม่รวมในแพ็ก */
  pass?: MemberPass;
}

interface Props {
  storeId: string;
  storeName: string;
  categories: Category[];
  products: Product[];
  receiptSettings: ReceiptSettings | null;
  exitHref?: string | null;
  cashSession: CashSession | null;
  cashSalesPreview: number;
  /** เงินสดเข้า-ออกจริงตั้งแต่เปิดรอบ (รวมรายรับ/จ่ายเงินสดมือ) — พรีวิว "เงินที่ควรมี" */
  cashMovementPreview: number;
  currency: string;
  canDiscount: boolean;
  /** ร้านบังคับเลือกเหตุผลก่อนลบบิลพัก / ให้ส่วนลด (ตั้งค่าร้าน) */
  requireTicketDeleteReason?: boolean;
  requireDiscountReason?: boolean;
  canRecordCashflow: boolean;
  storeTimezone: string;
  printers: Printer[];
  printerLoadError: string | null;
  couponEnabled: boolean;
  couponUnavailableMessage: string | null;
  loyaltyEnabled: boolean;
  loyaltyUnavailableMessage: string | null;
  /** รหัสยืนยันสมาชิก 5 นาที (Enterprise + สวิตช์สาขา) */
  memberCodeEnabled?: boolean;
  /** สินค้าขายแพ็กล่วงหน้าของสาขา — ต้องผูกสมาชิกและแจ้งเงื่อนไขก่อนใส่ตะกร้า */
  passSaleProducts?: PassSaleProduct[];
  /** หมด Enterprise แต่ลูกค้ายังมีแพ็กค้าง: แผงสมาชิกเหลือแค่ยืนยันรหัส + ใช้แพ็ก */
  passGraceMode?: boolean;
  customerDisplayEnabled: boolean;
  customerDisplayUnavailableMessage: string | null;
  trueMoneyEnabled?: boolean;
  beamEnabled?: boolean;
  /** Beam is the store's only QR — hide the slip-checked PromptPay option. */
  hidePromptPayQr?: boolean;
  /** ปุ่มหักค่า GP แอปเดลิเวอรีที่ร้านตั้งไว้ */
  deliveryApps?: DeliveryApp[];
  /** สถานีครัว/บาร์ที่ผูกเครื่องพิมพ์ — ใช้ออกตั๋วครัวตอนจ่ายทันที/ส่งเข้าครัว */
  stationPrinters?: StationRoutingStation[];
  /** ร้านเปิดสั่งออนไลน์ + ผู้ใช้จัดการออเดอร์ออนไลน์ได้ → แถบตั๋วมีหมวด "ออนไลน์" (R1) */
  onlineOrdersEnabled?: boolean;
}

/** แตะดูออเดอร์ออนไลน์แล้วไม่กดรับ — เตือนใหม่หลังจากนี้ */
const ONLINE_ACK_SNOOZE_MS = 60_000;
/** แตะดูเงินสดค้างที่คนส่งแล้ว — ซ่อนแถบไว้ก่อนเท่านี้ (ยังไม่รับเงินคืน แถบกลับมาเอง) */
const COD_CASH_ACK_SNOOZE_MS = 10 * 60_000;

const POS_TICKET_STORAGE_PREFIX = "storeos.pos.tickets";

// ─── Helpers ──────────────────────────────────────────────────────

function printSuccessMessage(base: string, result: ReceiptPrintResult, printerLoadError?: string | null): string {
  if (printerLoadError) {
    return `${base} (โหลดการตั้งค่าเครื่องพิมพ์ไม่สำเร็จ: ${printerLoadError} จึงใช้ช่องทางสำรอง)`;
  }
  if (result.hubOnline === false) {
    return "ส่งเข้าคิวแล้ว แต่ Hub (เครื่องแคชเชียร์) ออฟไลน์ — จะพิมพ์เมื่อเปิดเครื่อง";
  }
  if (!result.fallbackFromPrinter) return base;
  return `${base} (เครื่อง ${result.fallbackFromPrinter.name} ใช้ไม่ได้ จึงใช้ช่องทางสำรอง)`;
}

function priceStr(n: number) {
  // มีเศษสตางค์ต้องโชว์ครบ 2 ตำแหน่ง (45.60 ไม่ใช่ 45.6)
  return `฿${n.toLocaleString("th-TH", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function buildCouponPreviewCart(cart: Cart, couponDiscount: number): Cart {
  const normalizedDiscount = roundMoney(Math.max(0, Math.min(couponDiscount, Math.max(0, cart.subtotal - cart.discount))));
  if (normalizedDiscount <= 0) return cart;
  const discount = roundMoney(cart.discount + normalizedDiscount);
  return {
    ...cart,
    discount,
    discountNote: cart.discountNote ? `${cart.discountNote}; Coupon` : "Coupon",
    total: roundMoney(Math.max(0, cart.subtotal - discount)),
  };
}

// Append a redeemed product reward as a ฿0 line. The server re-validates the voucher
// and rebuilds the line authoritatively from the catalog at checkout.
function appendRewardLine(cart: Cart, reward: RewardProductLine): Cart {
  if (cart.items.some((item) => item.rewardVoucherCode === reward.voucherCode)) return cart;
  const rewardItem: CartItem = {
    key: `reward:${reward.voucherCode}`,
    productId: reward.productId,
    productName: reward.productName,
    categoryId: "",
    variant: null,
    modifiers: [],
    quantity: 1,
    unitPrice: 0,
    totalPrice: 0,
    rewardVoucherCode: reward.voucherCode,
    note: "🎁 ของรางวัล",
  };
  return { ...cart, items: [...cart.items, rewardItem] };
}

function productInitials(name: string) {
  return name.trim().slice(0, 2).toUpperCase() || "OS";
}

function PosProductImage({ product }: { product: Product }) {
  // รูปลิงก์เสีย → โชว์ตัวอักษรย่อแทนข้อความ alt ที่ล้นการ์ด
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (product.imageUrl && failedUrl !== product.imageUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={product.imageUrl}
        alt={`รูปเมนู ${product.name}`}
        loading="lazy"
        onError={() => setFailedUrl(product.imageUrl ?? null)}
        className="h-full w-full object-cover"
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-slate-100 text-sm font-bold text-slate-500">
      {productInitials(product.name)}
    </div>
  );
}

const POS_TILE_TEXT_CLASS: Record<PosTileSize, { box: string; name: string; price: string }> = {
  sm: { box: "px-1.5 py-1 sm:p-2", name: "text-[11px] sm:text-xs", price: "mt-0.5 text-xs" },
  md: { box: "px-2 py-1.5 sm:p-2.5", name: "text-xs sm:text-sm", price: "mt-1 text-sm" },
  lg: { box: "p-2.5 sm:p-3", name: "text-sm", price: "mt-1.5 text-sm" },
};

const PosProductTile = memo(function PosProductTile({
  product,
  disabled,
  cartQty,
  size,
  onSelect,
}: {
  product: Product;
  disabled: boolean;
  size: PosTileSize;
  /** จำนวนเมนูนี้ในตะกร้า (รวมทุกตัวเลือก) — กดแล้วเห็นทันทีว่าเข้าตะกร้า */
  cartQty: number;
  onSelect: (product: Product) => void;
}) {
  const handleSelect = useCallback(() => onSelect(product), [onSelect, product]);
  const text = POS_TILE_TEXT_CLASS[size];

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={handleSelect}
      className="relative overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] text-left shadow-[var(--shadow-xs)] transition-all hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-sm)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-55"
    >
      {/* มือถือ 3 คอลัมน์: รูปจัตุรัสให้รูปไม่เตี้ยเกิน / จอใหญ่กลับเป็น 4:3 ให้เห็นเมนูต่อจอมากขึ้น */}
      <div className="aspect-square border-b border-gray-100 sm:aspect-[4/3]">
        <PosProductImage product={product} />
      </div>
      {cartQty > 0 && (
        <span className="absolute right-1.5 top-1.5 min-w-7 rounded-full bg-[var(--tenant-primary)] px-1.5 py-0.5 text-center text-xs font-bold leading-5 text-[var(--tenant-on-primary)] shadow-sm tabular-nums">
          {cartQty > 99 ? "99+" : cartQty}
          <span className="sr-only"> ในตะกร้า</span>
        </span>
      )}
      <div className={text.box}>
        <p className={`${text.name} font-medium leading-snug text-gray-900 line-clamp-2`}>
          {product.name}
        </p>
        <p className={`${text.price} font-semibold text-gray-700 tabular-nums`}>
          {priceStr(product.basePrice)}
        </p>
        {product.variants.length > 0 && (
          <p className="text-xs text-gray-400 mt-0.5">{product.variants.length} ขนาด</p>
        )}
      </div>
    </button>
  );
});

function changeStr(received: number, total: number) {
  const change = received - total;
  if (change < 0) return null;
  return `เงินทอน ${priceStr(change)}`;
}

function dateInputValue(date = new Date(), timeZone = "Asia/Bangkok") {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    if (timeZone !== "Asia/Bangkok") return dateInputValue(date, "Asia/Bangkok");
  }
  return date.toISOString().slice(0, 10);
}

function addDateInputDays(dateString: string, days: number) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function createHistoryRange(mode: Exclude<HistoryRangeMode, "custom">, timeZone = "Asia/Bangkok", anchor = new Date()): BillHistoryRange {
  const toDate = dateInputValue(anchor, timeZone);
  const daysBack = mode === "30d" ? 29 : mode === "7d" ? 6 : 0;
  const fromDate = daysBack > 0 ? addDateInputDays(toDate, -daysBack) : toDate;
  return { mode, fromDate, toDate };
}

function normalizeHistoryRange(range: BillHistoryRange, timeZone = "Asia/Bangkok"): BillHistoryRange {
  const fromDate = range.fromDate || dateInputValue(new Date(), timeZone);
  const toDate = range.toDate || fromDate;
  if (fromDate <= toDate) return { ...range, fromDate, toDate };
  return { ...range, fromDate: toDate, toDate: fromDate };
}

function historyRangeLabel(range: BillHistoryRange) {
  if (range.mode === "today") return "วันนี้";
  if (range.mode === "7d") return "7 วันล่าสุด";
  if (range.mode === "30d") return "30 วันล่าสุด";
  return `${range.fromDate} ถึง ${range.toDate}`;
}

function discountDraftFromCart(cart: Cart): DiscountDraft {
  const mode = cart.discountType === "percentage" ? "percentage" : "amount";
  const discountValue = cart.discountValue ?? cart.discount;
  return {
    mode,
    amount: mode === "amount" && cart.discount > 0 ? String(discountValue) : "",
    percentage: mode === "percentage" && cart.discount > 0 ? String(discountValue) : "",
    note: cart.discountNote ?? "",
  };
}

function discountDraftFromItem(item: CartItem): DiscountDraft {
  const mode = item.discountType === "percentage" ? "percentage" : "amount";
  const discountValue = item.discountValue ?? item.discount ?? 0;
  return {
    mode,
    amount: mode === "amount" && (item.discount ?? 0) > 0 ? String(discountValue) : "",
    percentage: mode === "percentage" && (item.discount ?? 0) > 0 ? String(discountValue) : "",
    note: item.discountNote ?? "",
  };
}

function ticketStorageKey(storeId: string) {
  return `${POS_TICKET_STORAGE_PREFIX}.${storeId}`;
}

/** วิธีชำระจริงของบิลที่จ่ายแล้ว (TrueMoney/Beam เก็บเป็น other + reference) */
function receiptPaymentOf(order: Order | null) {
  const paid = order?.payments.find((item) => item.status === "completed");
  if (!paid) return null;
  const method: PayMethodChoice | undefined = paid.reference?.startsWith("TM:")
    ? "truemoney"
    : paid.reference?.startsWith("BEAM:")
      ? "beam"
      : paid.reference?.startsWith(DELIVERY_PAYMENT_PREFIX)
        ? "delivery_app"
      : paid.method === "cash" || paid.method === "qr_promptpay"
        ? paid.method
        : undefined;
  return { method, receivedAmount: paid.receivedAmount, changeAmount: paid.changeAmount };
}

function createTicketId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `ticket-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createTicketNumber(date = new Date()) {
  return `T${String(date.getHours()).padStart(2, "0")}${String(date.getMinutes()).padStart(2, "0")}-${String(date.getTime()).slice(-4)}`;
}

function readSavedTickets(storeId: string): SavedOrderTicket[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ticketStorageKey(storeId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedOrderTicket[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((ticket) => ticket?.cart?.storeId === storeId && Array.isArray(ticket.cart.items));
  } catch {
    return [];
  }
}

function writeSavedTickets(storeId: string, tickets: SavedOrderTicket[]) {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(ticketStorageKey(storeId), JSON.stringify(tickets));
    return true;
  } catch {
    return false;
  }
}

function mergeSavedTickets(...groups: SavedOrderTicket[][]) {
  const tickets = new Map<string, SavedOrderTicket>();
  for (const group of groups) {
    for (const ticket of group) {
      if (!ticket?.id || !ticket?.cart || tickets.has(ticket.id)) continue;
      tickets.set(ticket.id, ticket);
    }
  }
  return [...tickets.values()]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 30);
}

/**
 * รวมตั๋วจาก server กับตั๋วในเครื่อง — ตั๋วที่เคย sync แล้วแต่ไม่อยู่บน server แปลว่าถูกปิด/ลบ
 * ไปแล้ว (เช่น เช็คบิลทั้งโต๊ะ หรือเครื่องอื่นลบ) จึงไม่เอากลับมา ส่วนตั๋วที่ยังไม่ sync เก็บไว้
 */
function mergeServerTickets(serverTickets: SavedOrderTicket[], localTickets: SavedOrderTicket[]) {
  const serverIds = new Set(serverTickets.map((ticket) => ticket.id));
  // ตั๋วที่แก้ในเครื่องแต่ยัง sync ไม่สำเร็จต้องชนะฉบับบน server (ไม่งั้นรายการที่แก้จะหาย)
  const unsynced = localTickets.filter((ticket) => ticket.syncState !== "synced");
  return mergeSavedTickets(
    unsynced,
    serverTickets,
    localTickets.filter((ticket) => serverIds.has(ticket.id)),
  );
}

/** ลายเซ็นสั้น ๆ ไว้เช็คว่ารายการเปลี่ยนจริงก่อน setState (กัน re-render ทุกรอบ poll) */
function ticketListSignature(tickets: SavedOrderTicket[]) {
  return tickets.map((ticket) => `${ticket.id}:${ticket.updatedAt}:${ticket.syncState ?? ""}`).join("|");
}

function qrOrdersSignature(orders: QrOrderView[]) {
  return orders.map((order) => `${order.id}:${order.total}:${order.items.length}:${order.prepStatus}`).join("|");
}

/** ออเดอร์ QR ที่เปิดอยู่ของโต๊ะ — แสดงในตั๋วของโต๊ะเป็นรายการ "ส่งครัวแล้ว" (ไม่อยู่ในตะกร้า) */
interface TableQrSummary {
  orders: QrOrderView[];
  total: number;
}

function summarizeTableQr(orders: QrOrderView[]) {
  const byTable = new Map<string, TableQrSummary>();
  for (const order of orders) {
    if (!order.tableId) continue;
    const current = byTable.get(order.tableId) ?? { orders: [], total: 0 };
    current.orders.push(order);
    current.total += order.total;
    byTable.set(order.tableId, current);
  }
  return byTable;
}

function TableQrLines({
  tableQr,
  onVoidItem,
}: {
  tableQr: TableQrSummary;
  /** แก้ไขก่อนจ่าย: ยกเลิกรายการ QR (คืนสต๊อก) */
  onVoidItem?: (order: QrOrderView, itemId: string, name: string) => void;
}) {
  return (
    <div className="border-b border-sky-100 bg-sky-50/60 px-3 py-2">
      <p className="text-[11px] font-semibold text-sky-800">
        ออเดอร์จากลูกค้า (QR) · {priceStr(tableQr.total)}
      </p>
      <ul className="mt-1 space-y-1">
        {tableQr.orders.flatMap((order) =>
          order.items
            .filter((line) => !line.voided)
            .map((line) => {
              const detail = [line.variantName, ...line.modifiers.map((m) => m.option.name)].filter(Boolean).join(", ");
              return (
                <li key={line.id} className="flex items-start justify-between gap-2 text-xs text-sky-900">
                  <span className="min-w-0">
                    <span className="font-medium">{line.quantity}× {line.productName}</span>
                    {detail && <span className="block truncate text-[11px] text-sky-700">{detail}</span>}
                    {line.note && <span className="block truncate text-[11px] text-sky-700">หมายเหตุ: {line.note}</span>}
                    <span className="block text-[10px] text-sky-600">
                      QR #{order.orderNumber}
                      {order.prepStatus === "new" ? (
                        <span className="ml-1 rounded bg-amber-100 px-1 font-semibold text-amber-800">รอครัวรับ</span>
                      ) : (
                        <span className="ml-1 text-sky-500">· ครัวรับแล้ว</span>
                      )}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    <span className="tabular-nums">{priceStr(line.totalPrice)}</span>
                    {onVoidItem && (
                      <button
                        type="button"
                        onClick={() => onVoidItem(order, line.id, line.productName)}
                        className="min-h-8 rounded px-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                        aria-label={`ยกเลิก ${line.productName}`}
                      >
                        ยกเลิก
                      </button>
                    )}
                  </span>
                </li>
              );
            }),
        )}
      </ul>
    </div>
  );
}

function ticketMetaLabel(ticket: SavedOrderTicket) {
  const parts = [
    ticket.tableNumber ? `โต๊ะ ${ticket.tableNumber}` : null,
    ticket.customerName || null,
    ticket.note || null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "ยังไม่มีข้อมูลโต๊ะ/ลูกค้า";
}

function ticketItemSummary(ticket: SavedOrderTicket) {
  const items = ticket.cart.items.slice(0, 3).map((item) => {
    const details = [
      item.variant?.name,
      ...item.modifiers.map(modifierDetail),
      item.note ? `หมายเหตุ: ${item.note}` : null,
    ].filter(Boolean);
    const suffix = details.length > 0 ? ` (${details.join(" · ")})` : "";
    return `${item.quantity}x ${item.productName}${suffix}`;
  });
  const hiddenCount = ticket.cart.items.length - items.length;
  if (hiddenCount > 0) items.push(`+${hiddenCount} รายการอื่น`);
  return items.join(" · ") || "ยังไม่มีรายการสินค้า";
}

function orderItemSummary(order: Order) {
  const items = order.items.slice(0, 3).map((item) => {
    const details = [
      item.variantName,
      ...item.modifiers.map(modifierDetail),
      item.note ? `หมายเหตุ: ${item.note}` : null,
    ].filter(Boolean);
    const suffix = details.length > 0 ? ` (${details.join(" · ")})` : "";
    return `${item.quantity}x ${item.productName}${suffix}`;
  });
  const hiddenCount = order.items.length - items.length;
  if (hiddenCount > 0) items.push(`+${hiddenCount} รายการอื่น`);
  return items.join(" · ") || "ไม่มีรายละเอียดรายการ";
}

function ticketTimeLabel(iso?: string) {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function ticketSyncBadge(syncState: SavedOrderTicket["syncState"] | undefined) {
  if (syncState === "sync_failed") {
    return { label: "ซิงค์ไม่สำเร็จ", className: "bg-red-50 text-red-700" };
  }
  if (syncState === "local") {
    return { label: "ในเครื่อง", className: "bg-gray-100 text-gray-600" };
  }
  return { label: "ซิงค์แล้ว", className: "bg-emerald-50 text-emerald-700" };
}

function ticketPanelMessageTone(message: string): "success" | "warning" | "error" | "info" {
  const normalized = message.toLowerCase();
  if (/ไม่สำเร็จ|ล้มเหลว|fail|error|ไม่สามารถ|กรุณาตรวจ/.test(normalized)) return "error";
  if (/กำลัง/.test(message)) return "info";
  if (/แล้ว|สำเร็จ/.test(message)) return "success";
  return "warning";
}

function ticketPanelMessageClass(tone: ReturnType<typeof ticketPanelMessageTone>) {
  if (tone === "error") return "text-red-700";
  if (tone === "success") return "text-teal-700";
  if (tone === "info") return "text-teal-700";
  return "text-amber-700";
}

function ticketPanelStatusShellClass(tones: Array<ReturnType<typeof ticketPanelMessageTone>>) {
  if (tones.includes("error")) return "border-red-200 bg-red-50";
  if (tones.includes("warning")) return "border-amber-200 bg-amber-50";
  return "border-teal-200 bg-teal-50";
}

const ORDER_STATUS_LABEL: Record<string, string> = {
  draft: "ร่าง",
  open: "ยังไม่ชำระ",
  pending_payment: "ยังไม่ชำระ",
  paid: "ชำระแล้ว",
  voided: "ยกเลิกแล้ว",
  cancelled: "ยกเลิกแล้ว",
  refunded: "คืนเงินแล้ว",
};

function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABEL[status] ?? status;
}

function historyPaymentLabel(order: Order) {
  const paid = order.payments.find((payment) => payment.status === "completed") ?? order.payments[0];
  // บิลที่ยกเลิก/ถูกรวมไปแล้วไม่ใช่บิลค้าง — ห้ามขึ้นว่ายังไม่ชำระ
  if (!paid) return orderStatusLabel(order.status);
  return posPaymentLabel(paid);
}

function modifierDetail(modifier: CartItem["modifiers"][number]) {
  const price = modifier.option.priceAdjustment;
  const suffix = price !== 0 ? ` (${price > 0 ? "+" : ""}${price})` : "";
  return `${modifier.modifierGroupName}: ${modifier.option.name}${suffix}`;
}

// ─── Modifier Picker ──────────────────────────────────────────────

function ModifierGroupPicker({
  group,
  selected,
  onToggle,
  coveredOptionIds,
}: {
  group: ModifierGroup;
  selected: ModifierOption[];
  onToggle: (opt: ModifierOption) => void;
  /** ใช้แพ็ก: ตัวเลือกที่รวมในแพ็ก (แสดงป้าย "รวมในแพ็ก") */
  coveredOptionIds?: ReadonlySet<string>;
}) {
  const max = group.selectionType === "single" ? 1 : group.maxSelections;
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-gray-600">
        {group.name}
        {group.isRequired && <span className="text-red-600 ml-1">*</span>}
        <span className="ml-1 text-gray-400 font-normal text-xs">
          ({group.selectionType === "single" ? "เลือก 1" : "หลายอัน"})
        </span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        {group.options.map((opt) => (
          <ModifierOptionButton
            key={opt.id}
            option={coveredOptionIds?.has(opt.id) ? { ...opt, name: `${opt.name} 🎟️รวมในแพ็ก` } : opt}
            selected={selected.some((item) => item.id === opt.id)}
            disabled={
              group.selectionType === "multiple" &&
              selected.length >= max &&
              !selected.some((item) => item.id === opt.id)
            }
            onToggle={() => onToggle(opt)}
          />
        ))}
      </div>
    </div>
  );
}

function ModifierOptionButton({
  option,
  selected,
  disabled,
  onToggle,
}: {
  option: ModifierOption;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      className={`min-h-11 px-3 py-2 text-sm rounded border transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
        selected
          ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary)] text-[var(--tenant-on-primary)]"
          : "border-gray-300 text-gray-700 hover:border-gray-500"
      }`}
    >
      {option.name}
      {option.priceAdjustment !== 0 && (
        <span className="ml-1 opacity-70">
          {option.priceAdjustment > 0 ? "+" : ""}
          {option.priceAdjustment}
        </span>
      )}
    </button>
  );
}

// ─── Product Picker Modal ─────────────────────────────────────────

/** U21 — จับคู่ชื่อตัวเลือกจากคำพูด: ตัดช่องว่าง/วงเล็บ/ตัวพิมพ์ ไม่มี fuzzy ที่เดาผิดได้ */
function ProductPickerModal({
  picker,
  onAdd,
  onClose,
}: {
  picker: PickerState;
  onAdd: (input: AddToCartInput) => void;
  onClose: () => void;
}) {
  const { product } = picker;
  const [selectedVariant, setSelectedVariant] = useState<ProductVariant | null>(
    product.variants.length === 1 ? product.variants[0] : picker.selectedVariant,
  );
  const [selectedModifiers, setSelectedModifiers] = useState<Record<string, ModifierOption[]>>(
    picker.selectedModifiers,
  );
  const [note, setNote] = useState("");

  const coveredOptionIds = picker.pass ? new Set(picker.pass.coveredOptionIds) : undefined;
  const coveredVariantIds = picker.pass ? new Set(picker.pass.coveredVariantIds) : undefined;
  const unitPrice = picker.pass
    ? passLineExtraPrice({
        variant: selectedVariant,
        modifierOptions: Object.values(selectedModifiers).flat(),
        coveredVariantIds: coveredVariantIds!,
        coveredOptionIds: coveredOptionIds!,
      })
    : product.basePrice +
      (selectedVariant?.priceAdjustment ?? 0) +
      Object.values(selectedModifiers).flat().reduce((s, o) => s + o.priceAdjustment, 0);

  const requiredGroupsMet = product.modifierGroups
    .filter((g) => g.isRequired)
    .every((g) => (selectedModifiers[g.id]?.length ?? 0) >= Math.max(1, g.minSelections));

  const variantRequired = product.variants.length > 0 && !selectedVariant;
  const canAdd = !variantRequired && requiredGroupsMet;

  function handleAdd() {
    onAdd({
      product,
      variant: selectedVariant,
      modifiers: Object.entries(selectedModifiers).flatMap(([groupId, options]) => {
        const group = product.modifierGroups.find((g) => g.id === groupId)!;
        return options.map((option) => ({ groupId, groupName: group.name, option }));
      }),
      note: note.trim() || undefined,
    });
    onClose();
  }

  function toggleModifier(group: ModifierGroup, option: ModifierOption) {
    setSelectedModifiers((prev) => {
      const current = prev[group.id] ?? [];
      if (group.selectionType === "single") {
        return { ...prev, [group.id]: [option] };
      }
      const selected = current.some((item) => item.id === option.id);
      if (selected) {
        return { ...prev, [group.id]: current.filter((item) => item.id !== option.id) };
      }
      if (current.length >= group.maxSelections) return prev;
      return { ...prev, [group.id]: [...current, option] };
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40">
      <div className="bg-white rounded-t-2xl sm:rounded-xl w-full max-w-md max-h-[80vh] flex flex-col shadow-xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">{picker.pass ? `🎟️ ${product.name}` : product.name}</h3>
            <p className="text-xs text-gray-400">
              {picker.pass ? `ใช้${picker.pass.planName} · จ่ายเพิ่ม ${priceStr(unitPrice)}` : priceStr(unitPrice)}
            </p>
          </div>
          <button onClick={onClose} className="min-w-11 min-h-11 text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {product.variants.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-gray-600">
                ขนาด / ตัวเลือก
                <span className="text-red-600 ml-1">*</span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {product.variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVariant(v)}
                    className={`min-h-11 px-3 py-2 text-sm rounded border transition-colors ${
                      selectedVariant?.id === v.id
                        ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary)] text-[var(--tenant-on-primary)]"
                        : "border-gray-300 text-gray-700 hover:border-gray-500"
                    }`}
                  >
                    {v.name}
                    {coveredVariantIds?.has(v.id) && <span className="ml-1">🎟️</span>}
                    {v.priceAdjustment !== 0 && (
                      <span className="ml-1 opacity-70">
                        {v.priceAdjustment > 0 ? "+" : ""}
                        {v.priceAdjustment}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
          {product.modifierGroups.map((group) => (
            <ModifierGroupPicker
              key={group.id}
              group={group}
              selected={selectedModifiers[group.id] ?? []}
              onToggle={(opt) => toggleModifier(group, opt)}
              coveredOptionIds={coveredOptionIds}
            />
          ))}
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-gray-600">หมายเหตุรายการ</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              rows={2}
              placeholder="เช่น ไม่หวาน แยกน้ำแข็ง รีบเสิร์ฟ"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-[var(--tenant-primary)] focus:outline-none"
            />
          </label>
        </div>
        <div className="p-4 border-t border-gray-100">
          <button
            type="button"
            disabled={!canAdd}
            onClick={handleAdd}
            className="btn-primary w-full disabled:cursor-not-allowed disabled:opacity-40"
          >
            {picker.pass ? `ใช้แพ็ก — จ่ายเพิ่ม ${priceStr(unitPrice)}` : `เพิ่มในออร์เดอร์ — ${priceStr(unitPrice)}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Cart Panel ───────────────────────────────────────────────────

function CartPanel({
  cart,
  displayCart,
  appliedCoupon,
  selectedCustomerName,
  memberSlot,
  couponNotice,
  couponRecalcPending = false,
  onDismissCouponNotice,
  onOpenCustomerTools,
  onUpdateQty,
  onRemove,
  onCheckout,
  onClear,
  onApplyItemDiscount,
  onClearItemDiscount,
  itemDiscountResetKey,
  canDiscount,
  requireDiscountReason = false,
  deliveryApps,
  onToggleDeliveryApp,
  onOpenDiscountTools,
  activeTicket,
  isTicketSyncPending,
  savedTicketCount,
  billHistoryCount,
  ticketMessage,
  printStatusMessage,
  onSaveTicket,
  onOpenTickets,
  onOpenBillHistory,
  onClose,
  tableQr = null,
  onSettleTable,
  onReviewTable,
  onVoidQrItem,
}: {
  cart: Cart;
  displayCart?: Cart;
  appliedCoupon?: AppliedCoupon | null;
  /** ชื่อลูกค้าที่ผูกกับบิลนี้ — โชว์บนปุ่มเพื่อไม่ให้ข้อมูลหายไปกับการพับ */
  selectedCustomerName?: string | null;
  /** ช่องผูกสมาชิกสะสมแต้มแบบเร็ว (null = แพ็กเกจไม่รองรับ) */
  memberSlot?: ReactNode;
  /** คูปองหลุดหลังแก้ตะกร้า — โชว์ให้เห็นก่อนกดชำระ */
  couponNotice?: string | null;
  couponRecalcPending?: boolean;
  onDismissCouponNotice?: () => void;
  onOpenCustomerTools: () => void;
  onUpdateQty: (key: string, qty: number) => void;
  onRemove: (key: string) => void;
  onCheckout: () => void;
  onClear: () => void;
  onApplyItemDiscount: (key: string, type: DiscountType, value: number, note?: string) => void;
  onClearItemDiscount: (key: string) => void;
  itemDiscountResetKey: number;
  canDiscount: boolean;
  requireDiscountReason?: boolean;
  deliveryApps: DeliveryApp[];
  onToggleDeliveryApp: (app: DeliveryApp) => void;
  onOpenDiscountTools: () => void;
  activeTicket: SavedOrderTicket | null;
  isTicketSyncPending: boolean;
  savedTicketCount: number;
  billHistoryCount: number;
  ticketMessage: string | null;
  printStatusMessage: string | null;
  onSaveTicket: () => void;
  onOpenTickets: () => void;
  onOpenBillHistory: () => void;
  onClose?: () => void;
  /** ตั๋วของโต๊ะ: ออเดอร์ QR ที่เปิดอยู่ของโต๊ะนั้น (null = ไม่ใช่ตั๋วโต๊ะ) */
  tableQr?: TableQrSummary | null;
  /** ชำระทั้งโต๊ะ: รวมบิลเป็นออเดอร์เดียวแล้วเข้าหน้าจ่ายเงินปกติ (แทนการชำระเฉพาะตะกร้า) */
  onSettleTable?: () => void;
  /** ตรวจ/พิมพ์รายการทั้งโต๊ะให้ลูกค้าเช็คก่อนจ่าย */
  onReviewTable?: () => void;
  onVoidQrItem?: (order: QrOrderView, itemId: string, name: string) => void;
}) {
  const summaryCart = displayCart ?? cart;
  // ตั๋วของโต๊ะ: ปุ่มชำระ = เช็คบิลทั้งโต๊ะเสมอ (มีหรือไม่มีออเดอร์ QR) → จ่ายแล้วปิดโต๊ะ
  const settleWholeTable = !!tableQr && !!onSettleTable;
  const kitchenWaiting = tableQr ? tableQr.orders.filter((order) => order.prepStatus === "new").length : 0;
  const tableHasItems = !!tableQr && (tableQr.orders.length > 0 || cart.items.length > 0);

  return (
    <div className="flex flex-col h-full">
      {/* หัวแผงเป็นแถวเดียว — เดิมซ้อนสามแถว (ชื่อ / ปุ่มนับ 2 ปุ่ม / ปุ่มบันทึกตั๋ว)
          กินความสูงพอ ๆ กับช่องรายการเอง ปุ่มยังครบเท่าเดิม แค่เรียงในแถวเดียวกัน */}
      <div className="space-y-2 border-b border-gray-100 px-3 py-2">
        <div className="flex items-center gap-1">
          <span className="shrink-0 text-sm font-semibold text-gray-800">ออร์เดอร์</span>
          {activeTicket && (
            <span className="min-w-0 shrink-[999] truncate text-[11px] text-amber-700">
              · แก้ {activeTicket.ticketNumber}
            </span>
          )}
          {/* ปกติแถวเดียว — ตัวเลขตั๋ว/บิลหลายหลักจนไม่พอ 320px ให้ขึ้นแถวใหม่ ไม่ใช่ล้นขอบจอ */}
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
            <button
              type="button"
              onClick={onOpenTickets}
              title="ตั๋วที่เปิดค้างไว้"
              className="min-h-11 rounded-lg border border-amber-200 bg-amber-50 px-2 text-xs font-semibold text-amber-800"
            >
              ตั๋ว
              <span className="ml-1 rounded-full bg-white/80 px-1.5 py-0.5 text-[10px] text-amber-700">
                {savedTicketCount}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenBillHistory}
              title="ประวัติบิล"
              className="min-h-11 rounded-lg border border-gray-200 bg-gray-50 px-2 text-xs font-semibold text-gray-700"
            >
              บิล
              <span className="ml-1 rounded-full bg-white px-1.5 py-0.5 text-[10px] text-gray-500">
                {billHistoryCount}
              </span>
            </button>
            <Button
              loading={isTicketSyncPending}
              loadingText="..."
              disabled={cart.items.length === 0}
              onClick={onSaveTicket}
              title={activeTicket ? "บันทึกตั๋วกลับ" : "บันทึกตั๋วใหม่"}
              className="min-h-11 rounded-lg border border-amber-300 bg-amber-100 px-2 text-xs font-semibold text-amber-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {activeTicket ? "เก็บตั๋ว" : "เก็บตั๋ว"}
            </Button>
            {cart.items.length > 0 && (
              <button
                type="button"
                onClick={onClear}
                title="ล้างออร์เดอร์"
                className="min-h-11 px-2 text-xs text-red-400 hover:text-red-600"
              >
                ล้าง
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 px-2 text-xs text-gray-500 hover:text-gray-800 lg:hidden"
              >
                ปิด
              </button>
            )}
          </div>
        </div>
        {(ticketMessage || printStatusMessage) && (
          <div className="space-y-1">
            {ticketMessage && (
              <p aria-live="polite" className="text-xs text-amber-700">
                {ticketMessage}
              </p>
            )}
            {printStatusMessage && (
              <p aria-live="polite" className="text-xs text-teal-700">
                {printStatusMessage}
              </p>
            )}
          </div>
        )}
      </div>
      <div className="flex-1 overflow-y-auto">
        {tableQr && tableQr.orders.length > 0 && <TableQrLines tableQr={tableQr} onVoidItem={onVoidQrItem} />}
        {cart.items.length === 0 ? (
          <div className="flex items-center justify-center h-24 px-3 text-center text-xs text-gray-400">
            {tableQr
              ? tableQr.orders.length > 0
                ? "เพิ่มรายการจากหน้าร้านได้ตามปกติ"
                : "รอออเดอร์จากลูกค้า (QR) หรือเพิ่มรายการได้เลย"
              : "ยังไม่มีรายการ"}
          </div>
        ) : (
          <ul className="divide-y divide-gray-50 px-3 py-1">
            {cart.items.map((item) => (
              <CartItemRow
                key={`${item.key}-${itemDiscountResetKey}`}
                item={item}
                onUpdateQty={onUpdateQty}
                onRemove={onRemove}
                onApplyItemDiscount={onApplyItemDiscount}
                onClearItemDiscount={onClearItemDiscount}
                canDiscount={canDiscount}
                requireDiscountReason={requireDiscountReason}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-gray-100 px-4 py-3 space-y-2">
        {memberSlot}
        {/* ลูกค้า/คูปอง/จอลูกค้า พับเป็นปุ่มเดียว — แผงเต็มกินความสูงจนช่องรายการ
            ในออร์เดอร์แคบเกินใช้งาน (ปกติแคชเชียร์แตะไม่บ่อย เพราะลูกค้ารับแต้ม
            เองผ่าน QR ท้ายใบเสร็จอยู่แล้ว) สถานะที่เลือกไว้ยังโชว์บนปุ่ม */}
        <button
          type="button"
          onClick={onOpenCustomerTools}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-left transition-colors hover:bg-slate-100 motion-reduce:transition-none"
        >
          <span className="min-w-0">
            <span className="block text-[11px] font-semibold text-slate-600">ลูกค้า / คูปอง / จอลูกค้า</span>
            <span className="block truncate text-[11px] text-slate-500">
              {selectedCustomerName || appliedCoupon
                ? [selectedCustomerName, appliedCoupon ? `คูปอง ${appliedCoupon.code}` : null]
                    .filter(Boolean)
                    .join(" · ")
                : "แตะเพื่อใช้คูปอง / โค้ดแลกรางวัล หรือเปิด/จับคู่จอลูกค้า"}
            </span>
          </span>
          <span aria-hidden="true" className="shrink-0 text-xs text-slate-400">
            ›
          </span>
        </button>
        {/* บิลโต๊ะไม่มีปุ่มนี้ (รวมบิลแล้วแยก GP ไม่ออก) เว้นแต่กดไว้ก่อนผูกโต๊ะ — ต้องกดยกเลิกได้ */}
        {canDiscount && deliveryApps.length > 0 && (!tableQr || cart.deliveryGp) && (
          <div role="group" aria-label="แอปเดลิเวอรี หักค่า GP" className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
            {deliveryApps.map((app) => {
              const active = cart.deliveryGp?.appId === app.id;
              return (
                <button
                  key={app.id}
                  type="button"
                  aria-pressed={active}
                  disabled={cart.items.length === 0}
                  onClick={() => onToggleDeliveryApp(app)}
                  className={`min-h-11 rounded-lg border px-3 !text-sm font-semibold tabular-nums disabled:cursor-not-allowed disabled:opacity-40 ${
                    active ? "border-sky-700 bg-sky-700 text-white" : "border-sky-200 bg-white text-sky-900 hover:bg-sky-50"
                  }`}
                >
                  {app.name} -{app.gpPercent}%
                </button>
              );
            })}
          </div>
        )}
        {canDiscount && (
          /* ส่วนลดท้ายบิลพับเป็นปุ่มเช่นกัน — ฟอร์มเต็ม (บาท/% + เหตุผล) ย้ายไป sheet
             ปุ่มยังโชว์ยอดที่ลดไว้แล้ว จึงไม่ต้องเปิดดูเพื่อรู้ว่ามีส่วนลดอยู่ */
          <button
            type="button"
            onClick={onOpenDiscountTools}
            disabled={cart.items.length === 0 && cart.discount === 0}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-teal-100 bg-teal-50/50 px-3 py-2 text-left transition-colors hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none"
          >
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold text-teal-900">ส่วนลดท้ายบิล</span>
              <span className="block truncate text-[11px] text-teal-700">
                {cart.discount > 0
                  ? `-${priceStr(cart.discount)}${cart.discountNote ? ` · ${cart.discountNote}` : ""}`
                  : "ลดจากยอดรวมทั้งออร์เดอร์"}
              </span>
            </span>
            <span aria-hidden="true" className="shrink-0 text-xs text-teal-400">
              ›
            </span>
          </button>
        )}
        <div className="flex justify-between text-xs text-gray-500">
          <span>ยอดรวม</span>
          <span className="tabular-nums">{priceStr(summaryCart.subtotal)}</span>
        </div>
        {cart.discount > 0 && (
          <div className="flex justify-between text-xs text-green-700">
            <span>{cart.deliveryGp ? cart.discountNote : "ส่วนลดท้ายบิล"}</span>
            <span className="tabular-nums">-{priceStr(cart.discount)}</span>
          </div>
        )}
        {appliedCoupon && (
          <div className="flex justify-between text-xs text-green-700">
            <span>คูปอง {appliedCoupon.code}</span>
            <span className="tabular-nums">-{priceStr(appliedCoupon.discount)}</span>
          </div>
        )}
        {couponRecalcPending && appliedCoupon && (
          <p aria-live="polite" className="text-[11px] text-slate-500">กำลังคำนวณคูปอง {appliedCoupon.code} ใหม่…</p>
        )}
        {couponNotice && (
          <div role="status" className="flex items-start justify-between gap-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] font-medium text-amber-900">
            <span>⚠️ {couponNotice}</span>
            {onDismissCouponNotice && (
              <button type="button" onClick={onDismissCouponNotice} aria-label="ปิดคำเตือนคูปอง" className="min-h-6 shrink-0 px-1 text-amber-700">
                ✕
              </button>
            )}
          </div>
        )}
        <div className="flex justify-between text-sm font-semibold text-gray-900 pt-1 border-t border-gray-100">
          <span>{settleWholeTable ? "รวมตั๋วนี้" : "รวมทั้งหมด"}</span>
          <span className="tabular-nums">{priceStr(summaryCart.total)}</span>
        </div>
        {settleWholeTable && tableQr && tableQr.orders.length > 0 && (
          <>
            <div className="flex justify-between text-xs text-sky-700">
              <span>ออเดอร์ QR (ส่งครัวแล้ว)</span>
              <span className="tabular-nums">{priceStr(tableQr.total)}</span>
            </div>
            <div className="flex justify-between text-sm font-semibold text-gray-900">
              <span>รวมทั้งโต๊ะ</span>
              <span className="tabular-nums">{priceStr(cart.total + tableQr.total)}</span>
            </div>
          </>
        )}
        {settleWholeTable && kitchenWaiting > 0 && (
          <p className="rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] font-medium text-amber-800">
            รอครัวรับ {kitchenWaiting} ออเดอร์ — ให้ครัวรับหรือปฏิเสธก่อนเช็คบิล
          </p>
        )}
        {settleWholeTable && onReviewTable && tableHasItems && (
          <button
            type="button"
            onClick={onReviewTable}
            className="min-h-11 w-full rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            ตรวจ / พิมพ์รายการทั้งโต๊ะให้ลูกค้าเช็ค
          </button>
        )}
        <button
          type="button"
          disabled={settleWholeTable ? !tableHasItems || kitchenWaiting > 0 : cart.items.length === 0}
          onClick={settleWholeTable ? onSettleTable : onCheckout}
          className="btn-primary mt-2 w-full disabled:cursor-not-allowed disabled:opacity-40"
        >
          {settleWholeTable && tableQr ? `ชำระเงินทั้งโต๊ะ ${priceStr(cart.total + tableQr.total)}` : "ชำระเงิน"}
        </button>
      </div>
    </div>
  );
}

/**
 * ฟอร์มส่วนลดท้ายบิล — อยู่ใน sheet ไม่ใช่ท้ายแผงออร์เดอร์ เพราะฟอร์มเต็ม
 * (เลือกบาท/% + ช่องกรอก + เหตุผล) กินความสูงจนช่องรายการเหลือไม่กี่บรรทัด
 */
function BillDiscountPanel({
  cart,
  discountMode,
  discountAmount,
  discountPercentage,
  discountNote,
  appliedCouponCode = null,
  requireReason = false,
  onDiscountDraftChange,
  onApplyDiscount,
  onClose,
}: {
  cart: Cart;
  /** ร้านบังคับเหตุผล: ยังไม่แตะเหตุผล = ใช้ส่วนลดไม่ได้ */
  requireReason?: boolean;
  /** มีคูปองอยู่ → เตือนว่าส่วนลดอาจทำให้คูปองใช้ไม่ได้ (D2) */
  appliedCouponCode?: string | null;
  discountMode: DiscountType;
  discountAmount: string;
  discountPercentage: string;
  discountNote: string;
  onDiscountDraftChange: (patch: Partial<DiscountDraft>) => void;
  onApplyDiscount: (type: DiscountType, value: number, note?: string) => void;
  onClose: () => void;
}) {
  const discountInputValue = discountMode === "percentage" ? discountPercentage : discountAmount;
  const parsedDiscountValue = Number(discountInputValue);
  const percentagePreview =
    discountMode === "percentage" && Number.isFinite(parsedDiscountValue)
      ? Math.min(cart.subtotal, Math.max(0, percentOfBaht(cart.subtotal, parsedDiscountValue)))
      : 0;
  const reasonMissing = requireReason && !normalizeReason(discountNote);
  const canApplyDiscount =
    !reasonMissing &&
    cart.items.length > 0 &&
    discountInputValue.trim() !== "" &&
    Number.isFinite(parsedDiscountValue) &&
    parsedDiscountValue > 0 &&
    (discountMode === "amount" || parsedDiscountValue <= 100);

  function handleApplyDiscount() {
    if (!canApplyDiscount) return;
    onApplyDiscount(discountMode, parsedDiscountValue, discountNote.trim() || undefined);
    onClose();
  }

  function handleClearDiscount() {
    onApplyDiscount("amount", 0);
    onClose();
  }

  // ปุ่มลัด: แตะครั้งเดียวใช้ส่วนลดเลย (D1)
  const presets = availableDiscountPresets(cart.subtotal);
  function handlePreset(type: DiscountType, value: number) {
    if (cart.items.length === 0 || reasonMissing) return;
    onApplyDiscount(type, value, discountNote.trim() || undefined);
    onClose();
  }

  const previewAmount = !canApplyDiscount
    ? 0
    : discountMode === "percentage"
      ? percentagePreview
      : Math.min(cart.subtotal, parsedDiscountValue);
  const previewTotal = Math.max(0, cart.subtotal - previewAmount);

  function handleKeypad(key: KeypadKey) {
    const next = applyKeypadKey(discountInputValue, key, { allowDecimal: true, maxLength: 8 });
    onDiscountDraftChange(discountMode === "percentage" ? { percentage: next } : { amount: next });
  }

  return (
    <div className="space-y-4">
      {cart.discount > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-teal-50 p-3 text-sm text-teal-900">
          <span className="min-w-0 truncate">
            ลดอยู่ <span className="text-base font-semibold tabular-nums">-{priceStr(cart.discount)}</span>
            {cart.discountNote ? ` · ${cart.discountNote}` : ""}
          </span>
          <button
            type="button"
            onClick={handleClearDiscount}
            className="min-h-12 shrink-0 rounded-lg border border-red-200 bg-white px-4 text-sm font-semibold text-red-600 hover:bg-red-50"
          >
            ล้างส่วนลด
          </button>
        </div>
      )}
      {appliedCouponCode && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          บิลนี้ใช้คูปอง {appliedCouponCode} อยู่ — ใส่ส่วนลดแล้วระบบจะคำนวณคูปองใหม่ (บางคูปองใช้ร่วมกับส่วนลดไม่ได้)
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <section className="min-w-0 space-y-3">
          <h3 className={`text-sm font-semibold ${reasonMissing ? "text-red-700" : "text-slate-700"}`}>
            {requireReason ? "เหตุผล — แตะเลือกก่อนใช้ส่วนลด" : "เหตุผล (ไม่บังคับ)"}
          </h3>
          <div className="flex flex-wrap gap-2" role="group" aria-label="เหตุผลที่ใช้บ่อย">
            {DISCOUNT_REASON_PRESETS.map((reason) => (
              <button
                key={reason}
                type="button"
                aria-pressed={discountNote.trim() === reason}
                disabled={cart.items.length === 0}
                onClick={() => onDiscountDraftChange({ note: discountNote.trim() === reason ? "" : reason })}
                className={`min-h-11 rounded-full border px-4 text-sm font-semibold disabled:opacity-40 ${
                  discountNote.trim() === reason
                    ? "border-teal-700 bg-teal-700 text-white"
                    : "border-teal-200 bg-white text-teal-800 hover:bg-teal-50"
                }`}
              >
                {reason}
              </button>
            ))}
          </div>
          <input
            value={discountNote}
            onChange={(event) => onDiscountDraftChange({ note: event.target.value })}
            placeholder="เหตุผล/โปรโมชัน"
            aria-label="เหตุผลส่วนลด"
            disabled={cart.items.length === 0}
            style={{ fontSize: 16 }}
            className="min-h-12 w-full rounded-xl border border-teal-200 bg-white px-3 text-base text-gray-800 placeholder:text-gray-400 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-300"
          />
          <h3 className="pt-1 text-sm font-semibold text-slate-700">ส่วนลดลัด — แตะแล้วใช้ทันที</h3>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="ส่วนลดลัด">
            {presets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={cart.items.length === 0 || reasonMissing}
                onClick={() => handlePreset(preset.type, preset.value)}
                className="min-h-14 rounded-xl border border-teal-200 bg-white text-lg font-bold tabular-nums text-teal-800 hover:bg-teal-50 active:scale-[0.97] disabled:opacity-40 motion-reduce:active:scale-100"
              >
                -{preset.label}
              </button>
            ))}
          </div>
        </section>

        <section className="min-w-0 space-y-3">
          <h3 className="text-sm font-semibold text-slate-700">หรือกรอกเอง</h3>
          <div
            role="group"
            aria-label="ประเภทส่วนลด"
            className="grid grid-cols-2 gap-1 rounded-xl border border-teal-200 bg-white p-1"
          >
            <button
              type="button"
              aria-pressed={discountMode === "amount"}
              onClick={() => onDiscountDraftChange({ mode: "amount" })}
              className={`min-h-11 rounded-lg px-3 text-base font-semibold transition-colors ${
                discountMode === "amount" ? "bg-teal-700 text-white" : "text-teal-800 hover:bg-teal-50"
              }`}
            >
              บาท
            </button>
            <button
              type="button"
              aria-pressed={discountMode === "percentage"}
              onClick={() => onDiscountDraftChange({ mode: "percentage" })}
              className={`min-h-11 rounded-lg px-3 text-base font-semibold transition-colors ${
                discountMode === "percentage" ? "bg-teal-700 text-white" : "text-teal-800 hover:bg-teal-50"
              }`}
            >
              %
            </button>
          </div>
          {discountMode === "amount" ? (
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              min="0"
              max={cart.subtotal}
              step="0.01"
              value={discountAmount}
              onChange={(event) => onDiscountDraftChange({ amount: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleApplyDiscount();
              }}
              placeholder="0"
              aria-label="จำนวนส่วนลด"
              disabled={cart.items.length === 0}
              style={{ fontSize: 24 }}
              className="min-h-14 w-full rounded-xl border border-teal-200 bg-white px-4 text-right text-2xl font-semibold tabular-nums text-gray-900 placeholder:text-gray-300 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-300"
            />
          ) : (
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              min="0"
              max="100"
              step="0.01"
              value={discountPercentage}
              onChange={(event) => onDiscountDraftChange({ percentage: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleApplyDiscount();
              }}
              placeholder="0"
              aria-label="เปอร์เซ็นต์ส่วนลด"
              disabled={cart.items.length === 0}
              style={{ fontSize: 24 }}
              className="min-h-14 w-full rounded-xl border border-teal-200 bg-white px-4 text-right text-2xl font-semibold tabular-nums text-gray-900 placeholder:text-gray-300 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-300"
            />
          )}
          <NumericKeypad label="แป้นตัวเลขส่วนลด" allowDecimal disabled={cart.items.length === 0} onKey={handleKeypad} />
          <p className="text-sm text-teal-800" aria-live="polite">
            {previewAmount > 0 ? (
              <>
                ลด <span className="font-semibold tabular-nums">{priceStr(previewAmount)}</span> · เหลือ{" "}
                <span className="font-semibold tabular-nums">{priceStr(previewTotal)}</span>
              </>
            ) : (
              <>ยอดรวม <span className="tabular-nums">{priceStr(cart.subtotal)}</span></>
            )}
          </p>
          <button
            type="button"
            disabled={!canApplyDiscount}
            onClick={handleApplyDiscount}
            className="min-h-14 w-full rounded-xl bg-teal-700 text-base font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            ใช้ส่วนลด{previewAmount > 0 ? ` ${priceStr(previewAmount)}` : ""}
          </button>
        </section>
      </div>
    </div>
  );
}

/**
 * ปุ่มตัวเลขบนจอสำหรับแผงเลื่อน (จอสัมผัสร้าน / iPad) — ซ่อนบนมือถือที่มีคีย์บอร์ดอยู่แล้ว
 */
function NumericKeypad({
  allowDecimal = false,
  disabled = false,
  label,
  onKey,
}: {
  allowDecimal?: boolean;
  disabled?: boolean;
  label: string;
  onKey: (key: KeypadKey) => void;
}) {
  const keys: KeypadKey[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", allowDecimal ? "." : "clear", "0", "back"];
  return (
    <div role="group" aria-label={label} className="hidden grid-cols-3 gap-2 sm:grid">
      {keys.map((key) => (
        <button
          key={key}
          type="button"
          disabled={disabled}
          onClick={() => onKey(key)}
          aria-label={key === "back" ? "ลบตัวสุดท้าย" : key === "clear" ? "ล้างทั้งหมด" : key}
          className={`min-h-14 rounded-xl border text-xl font-semibold tabular-nums transition-colors active:scale-[0.97] disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100 ${
            key === "back" || key === "clear"
              ? "border-slate-200 bg-slate-100 text-base text-slate-600 hover:bg-slate-200"
              : "border-slate-200 bg-white text-slate-900 hover:bg-slate-50"
          }`}
        >
          {key === "back" ? "⌫" : key === "clear" ? "ล้าง" : key}
        </button>
      ))}
    </div>
  );
}

interface MemberPassesControl {
  passes: MemberPass[];
  products: Product[];
  creditsInCart: (passId: string) => number;
  onUse: (pass: MemberPass, product: Product) => void;
}

/** แพ็กล่วงหน้าของสมาชิก — แตะเมนูเพื่อใส่บรรทัด ฿0 (ตัดสิทธิ์จริงตอนจ่าย) */
function MemberPassList({ control, isPending }: { control: MemberPassesControl; isPending: boolean }) {
  if (control.passes.length === 0) {
    return <p className="text-sm text-slate-500">สมาชิกไม่มีแพ็กที่ใช้ได้ที่สาขานี้</p>;
  }
  const productsById = new Map(control.products.map((product) => [product.id, product]));
  return (
    <div className="space-y-2" aria-label="แพ็กล่วงหน้าของสมาชิก">
      <p className="text-sm font-semibold text-slate-700">แพ็กล่วงหน้า — แตะเมนูเพื่อใช้สิทธิ์ในบิลนี้</p>
      {control.passes.map((pass) => {
        const left = pass.creditsRemaining - control.creditsInCart(pass.id);
        const products = pass.productIds
          .map((id) => productsById.get(id))
          .filter((product): product is Product => !!product && product.isActive && product.availableForPos);
        return (
          <div key={pass.id} className="rounded-xl border border-violet-200 bg-violet-50 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="truncate text-sm font-semibold text-violet-900">🎟️ {pass.planName}</p>
              <p className="shrink-0 text-sm font-semibold tabular-nums text-violet-800">
                เหลือ {left}/{pass.creditsTotal}
              </p>
            </div>
            <p className="text-xs text-violet-700">{formatPassExpiry(pass.expiresAt)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {products.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  disabled={isPending || left <= 0}
                  onClick={() => control.onUse(pass, product)}
                  className="min-h-12 rounded-lg border border-violet-300 bg-white px-3 text-sm font-semibold text-violet-900 hover:bg-violet-100 disabled:opacity-40"
                >
                  + {product.name}
                </button>
              ))}
              {products.length === 0 && <p className="text-xs text-slate-500">เมนูของแพ็กนี้ไม่พร้อมขายที่สาขานี้</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface MemberCodeControl {
  value: string;
  verified: boolean;
  /** ระดับสมาชิกหลังยืนยันรหัส */
  tier?: { name: string; color: string; rank: number } | null;
  /** โค้ดสิทธิ์ตามระดับเดือนนี้ — แตะเพื่อใช้กับบิล (ฐานข้อมูลตรวจระดับ+ผลยืนยันซ้ำ) */
  tierCoupons?: Array<{ benefitId: string; name: string; code: string; remaining: number; discountType: "amount" | "percentage"; discountValue: number; minSubtotal: number }>;
  onUseTierCoupon?: (code: string) => void;
  onChange: (value: string) => void;
  onVerify: () => void;
}

/**
 * ยืนยันสมาชิกด้วยรหัส 6 หลักจากหน้าสมาชิกในมือถือลูกค้า (อายุ 5 นาที ใช้ครั้งเดียว)
 * เครื่องสแกนแบบคีย์บอร์ดยิงตัวเลข + Enter ลงช่องนี้ได้เลย ไม่มีมือถือ = ใช้สิทธิ์ไม่ได้
 */
function MemberCodeVerifyBox({ control, isPending }: { control: MemberCodeControl; isPending: boolean }) {
  const digits = control.value.replace(/[^0-9]/g, "");
  const ready = digits.length === 6;
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
      <p className="text-sm font-semibold text-emerald-900">ยืนยันด้วยรหัสสมาชิก (ใช้สิทธิ์แพ็ก/ระดับ)</p>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <input
          value={control.value}
          onChange={(event) => control.onChange(event.target.value.replace(/[^0-9\s-]/g, "").slice(0, 9))}
          onKeyDown={(event) => {
            if (event.key === "Enter" && ready && !isPending) control.onVerify();
          }}
          inputMode="numeric"
          autoComplete="off"
          placeholder="สแกน QR หรือพิมพ์รหัส 6 หลัก"
          aria-label="รหัสสมาชิก 6 หลัก"
          style={{ fontSize: 16 }}
          className="min-h-12 rounded-xl border border-emerald-300 bg-white px-3 text-base tabular-nums tracking-widest text-slate-900 placeholder:tracking-normal placeholder:text-slate-400"
        />
        <button
          type="button"
          disabled={isPending || !ready}
          onClick={control.onVerify}
          className="min-h-12 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          ยืนยัน
        </button>
      </div>
      <p className="mt-1 text-xs text-emerald-800">ลูกค้าไม่มีมือถือ: ค้นด้วยเบอร์ได้เพื่อสะสมแต้ม แต่ใช้สิทธิ์สมาชิกไม่ได้</p>
    </div>
  );
}

interface PosMissionLine {
  enrollmentId: string;
  name: string;
  progress: number;
  targetCount: number;
  thisBill: number;
  countMode: "items" | "spend" | "orders";
}

/**
 * สมาชิกสะสมแต้มในแผงเลื่อน (จอใหญ่/iPad) — ตัวอักษร ≥16px กัน Safari ซูม,
 * ปุ่มสูง ≥48px, แป้นเบอร์โทรบนจอ, ผลค้นหา/โค้ดแลกรางวัลเป็นการ์ดแตะง่าย
 */
function MemberSheetSection({
  selectedCustomer,
  vouchers,
  customerQuery,
  customerResults,
  searchedQuery,
  registerName,
  isPending,
  onCustomerQueryChange,
  onSearchCustomer,
  onSelectCustomer,
  onClearCustomer,
  onRegisterNameChange,
  onRegister,
  onUseVoucher,
  memberCode = null,
  memberPasses = null,
  codeOnly = false,
  missions = [],
}: {
  selectedCustomer: CustomerProfile | null;
  vouchers: PosRewardVoucher[];
  /** ภารกิจสะสมที่ลูกค้ากำลังทำ */
  missions?: PosMissionLine[];
  customerQuery: string;
  customerResults: CustomerProfile[];
  searchedQuery: string | null;
  registerName: string;
  isPending: boolean;
  onCustomerQueryChange: (value: string) => void;
  onSearchCustomer: () => void;
  onSelectCustomer: (customer: CustomerProfile) => void;
  onClearCustomer: () => void;
  onRegisterNameChange: (value: string) => void;
  onRegister: () => void;
  onUseVoucher: (voucher: PosRewardVoucher) => void;
  /** null = สาขานี้ไม่ได้เปิดรหัสยืนยันสมาชิก */
  memberCode?: MemberCodeControl | null;
  /** แพ็กของสมาชิกที่ยืนยันรหัสแล้ว — null = ยังไม่ยืนยัน */
  memberPasses?: MemberPassesControl | null;
  /** โหมดหมด Enterprise (มีแพ็กค้าง): ไม่มีค้น/สมัครสมาชิก/แต้ม เหลือยืนยันรหัสอย่างเดียว */
  codeOnly?: boolean;
}) {
  if (selectedCustomer) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-amber-900">⭐ {selectedCustomer.name}</p>
            {memberCode && (
              <p className={`text-xs font-semibold ${memberCode.verified ? "text-emerald-700" : "text-slate-500"}`}>
                {memberCode.verified ? "✓ ยืนยันด้วยรหัสแล้ว — ใช้สิทธิ์สมาชิกได้" : "ยังไม่ยืนยันรหัส — ใช้สิทธิ์สมาชิกไม่ได้"}
              </p>
            )}
            {memberCode?.verified && memberCode.tier && (
              <span
                className="mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold text-white"
                style={{ background: memberCode.tier.color }}
              >
                {memberCode.tier.name}
              </span>
            )}
            {memberCode?.verified && (memberCode.tierCoupons?.length ?? 0) > 0 && (
              <div className="mt-2 flex flex-wrap gap-2" aria-label="สิทธิ์ตามระดับ">
                {memberCode.tierCoupons!.map((coupon) => (
                  <button
                    key={coupon.benefitId}
                    type="button"
                    disabled={isPending || coupon.remaining <= 0}
                    onClick={() => memberCode.onUseTierCoupon?.(coupon.code)}
                    className="min-h-11 rounded-lg border border-amber-300 bg-white px-3 text-left text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
                  >
                    🏷️ {coupon.name}
                    <span className="block font-normal text-amber-700">
                      {coupon.discountType === "percentage" ? `ลด ${coupon.discountValue}%` : `ลด ฿${coupon.discountValue}`}
                      {coupon.minSubtotal > 0 ? ` ขั้นต่ำ ฿${coupon.minSubtotal}` : ""} · เหลือ {coupon.remaining}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <p className="text-sm text-amber-800">
              {selectedCustomer.phone ?? "ไม่มีเบอร์"} · แต้มสะสม{" "}
              <span className="font-semibold tabular-nums">{formatPoints(selectedCustomer.pointsBalance ?? 0)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClearCustomer}
            className="min-h-12 shrink-0 rounded-lg border border-red-200 bg-white px-4 text-sm font-semibold text-red-600 hover:bg-red-50"
          >
            เปลี่ยนสมาชิก
          </button>
        </div>
        {missions.length > 0 && (
          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3" aria-label="ภารกิจสะสมของลูกค้า">
            {missions.map((mission) => {
              const after = Math.min(mission.progress + mission.thisBill, mission.targetCount);
              return (
                <div key={mission.enrollmentId} className="text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-semibold text-slate-800">🎯 {mission.name}</span>
                    <span className="shrink-0 tabular-nums text-slate-700">
                      {missionProgressText(mission.countMode, mission.progress, mission.targetCount)}
                      {mission.thisBill > 0 && (
                        <span className="ml-1 font-semibold text-emerald-700">
                          บิลนี้ +{mission.countMode === "spend" ? `฿${mission.thisBill.toLocaleString("th-TH")}` : mission.thisBill}
                        </span>
                      )}
                    </span>
                  </div>
                  {after >= mission.targetCount && mission.thisBill > 0 && (
                    <p className="text-xs font-semibold text-emerald-700">จ่ายบิลนี้แล้วครบภารกิจ — ลูกค้าได้คูปองรางวัลทันที</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {memberPasses && <MemberPassList control={memberPasses} isPending={isPending} />}
        {vouchers.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-slate-700">รางวัลที่แลกไว้ — แตะเพื่อใช้กับบิลนี้</p>
            <div className="grid gap-2 sm:grid-cols-2" aria-label="โค้ดแลกรางวัลของลูกค้า">
              {vouchers.map((voucher) => (
                <button
                  key={voucher.redemptionId}
                  type="button"
                  disabled={isPending}
                  onClick={() => onUseVoucher(voucher)}
                  className="flex min-h-14 items-center gap-3 rounded-xl border border-green-200 bg-green-50 px-3 text-left hover:bg-green-100 disabled:opacity-50"
                >
                  <span aria-hidden="true" className="text-2xl">
                    {voucher.rewardType === "discount" ? "🏷️" : "🎁"}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-green-900">{voucher.rewardName}</span>
                    <span className="block text-xs text-green-700">โค้ด {voucher.code} · แตะใช้</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">สมาชิกยังไม่มีรางวัลที่แลกไว้</p>
        )}
      </div>
    );
  }

  if (codeOnly) {
    return memberCode ? (
      <div className="space-y-2">
        <MemberCodeVerifyBox control={memberCode} isPending={isPending} />
        <p className="text-xs text-slate-500">แพ็กเกจร้านไม่รองรับสะสมแต้มแล้ว — ลูกค้าที่มีแพ็กค้างยังใช้สิทธิ์ได้จนแพ็กหมดอายุ</p>
      </div>
    ) : null;
  }

  const trimmed = customerQuery.trim();
  const searchedEmpty = searchedQuery !== null && searchedQuery === trimmed && customerResults.length === 0;
  const canRegister = searchedEmpty && isRegistrablePhone(trimmed);

  return (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
      <div className="min-w-0 space-y-3">
        {memberCode && <MemberCodeVerifyBox control={memberCode} isPending={isPending} />}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <input
            data-autofocus="true"
            value={customerQuery}
            onChange={(event) => onCustomerQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onSearchCustomer();
            }}
            inputMode={/^[\d\s-]*$/.test(customerQuery) ? "tel" : "text"}
            placeholder="ค้นชื่อลูกค้าหรือเบอร์โทร"
            aria-label="ค้นชื่อลูกค้าหรือเบอร์โทร"
            style={{ fontSize: 16 }}
            className="min-h-12 rounded-xl border border-slate-300 bg-white px-3 text-base tabular-nums text-slate-900 placeholder:text-slate-400"
          />
          <button
            type="button"
            disabled={isPending || trimmed.length === 0}
            onClick={onSearchCustomer}
            className="min-h-12 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            ค้นหา
          </button>
        </div>
        {customerResults.length > 0 && (
          <div className="max-h-64 space-y-2 overflow-y-auto overscroll-contain">
            {customerResults.map((customer) => (
              <button
                key={customer.id}
                type="button"
                onClick={() => onSelectCustomer(customer)}
                className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 text-left hover:border-amber-300 hover:bg-amber-50"
              >
                <span className="min-w-0">
                  <span className="block truncate text-base font-semibold text-slate-900">{customer.name}</span>
                  <span className="block text-sm text-slate-500">{customer.phone ?? customer.email ?? "ไม่มีข้อมูลติดต่อ"}</span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-amber-700">
                  {formatPoints(customer.pointsBalance ?? 0)} แต้ม
                </span>
              </button>
            ))}
          </div>
        )}
        {canRegister && (
          <div className="space-y-2 rounded-xl border border-dashed border-amber-300 bg-amber-50/70 p-3">
            <p className="text-sm text-amber-900">
              ไม่พบสมาชิกเบอร์ <span className="font-semibold tabular-nums">{trimmed}</span> — สมัครให้เลยไหม?
            </p>
            <input
              value={registerName}
              onChange={(event) => onRegisterNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") onRegister();
              }}
              maxLength={120}
              placeholder="ชื่อ (ไม่ใส่ก็ได้)"
              aria-label="ชื่อสมาชิกใหม่"
              style={{ fontSize: 16 }}
              className="min-h-12 w-full rounded-xl border border-amber-200 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400"
            />
            <button
              type="button"
              disabled={isPending}
              onClick={onRegister}
              className="min-h-12 w-full rounded-xl bg-amber-500 text-base font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
            >
              สมัครสมาชิก
            </button>
          </div>
        )}
        {!trimmed && <p className="text-sm text-slate-500">พิมพ์เบอร์ครบ 10 หลัก ระบบผูกสมาชิกให้อัตโนมัติ</p>}
      </div>
      <NumericKeypad
        label="แป้นเบอร์โทร"
        disabled={isPending}
        onKey={(key) => onCustomerQueryChange(applyKeypadKey(customerQuery, key, { maxLength: 10 }))}
      />
    </div>
  );
}

/**
 * ผูกสมาชิกสะสมแต้มแบบเร็ว (L1–L3) — ใช้ทั้งท้ายแผงออร์เดอร์และใน sheet ลูกค้า
 * - พิมพ์เบอร์/ชื่อแล้วค้นเอง · เบอร์ครบ 10 หลักเจอคนเดียวผูกให้เลย
 * - ไม่เจอ → สมัครด้วยเบอร์นี้ได้ทันที (ชื่อไม่บังคับ)
 * - ผูกแล้วโชว์แต้ม + โค้ดแลกรางวัลที่ยังไม่ใช้ แตะเพื่อใช้กับบิลนี้
 */
function MemberQuickBar({
  compact = false,
  selectedCustomer,
  vouchers,
  customerQuery,
  customerResults,
  searchedQuery,
  registerName,
  isPending,
  onCustomerQueryChange,
  onSearchCustomer,
  onSelectCustomer,
  onClearCustomer,
  onRegisterNameChange,
  onRegister,
  onUseVoucher,
}: {
  compact?: boolean;
  selectedCustomer: CustomerProfile | null;
  vouchers: PosRewardVoucher[];
  customerQuery: string;
  customerResults: CustomerProfile[];
  searchedQuery: string | null;
  registerName: string;
  isPending: boolean;
  onCustomerQueryChange: (value: string) => void;
  onSearchCustomer: () => void;
  onSelectCustomer: (customer: CustomerProfile) => void;
  onClearCustomer: () => void;
  onRegisterNameChange: (value: string) => void;
  onRegister: () => void;
  onUseVoucher: (voucher: PosRewardVoucher) => void;
}) {
  if (selectedCustomer) {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs">
          <div className="min-w-0">
            <p className="truncate font-semibold text-amber-900">⭐ {selectedCustomer.name}</p>
            <p className="text-[11px] text-amber-800">
              {selectedCustomer.phone ?? "ไม่มีเบอร์"} · แต้ม {formatPoints(selectedCustomer.pointsBalance ?? 0)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClearCustomer}
            className="min-h-9 shrink-0 px-2 text-[11px] font-semibold text-red-600"
          >
            ล้าง
          </button>
        </div>
        {vouchers.length > 0 && (
          <div className="flex flex-wrap gap-1" aria-label="โค้ดแลกรางวัลของลูกค้า">
            {vouchers.map((voucher) => (
              <button
                key={voucher.redemptionId}
                type="button"
                disabled={isPending}
                onClick={() => onUseVoucher(voucher)}
                title={`โค้ด ${voucher.code}`}
                className="min-h-9 max-w-full truncate rounded-full border border-green-200 bg-green-50 px-3 text-[11px] font-semibold text-green-800 hover:bg-green-100 disabled:opacity-50"
              >
                {voucher.rewardType === "discount" ? "🏷️" : "🎁"} {voucher.rewardName} · แตะใช้
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const trimmed = customerQuery.trim();
  const searchedEmpty = searchedQuery !== null && searchedQuery === trimmed && customerResults.length === 0;
  const canRegister = searchedEmpty && isRegistrablePhone(trimmed);

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <input
          value={customerQuery}
          onChange={(event) => onCustomerQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") onSearchCustomer();
          }}
          inputMode={/^[\d\s-]*$/.test(customerQuery) ? "tel" : "text"}
          placeholder={compact ? "📱 เบอร์สมาชิก (สะสมแต้ม)" : "ค้นชื่อลูกค้าหรือเบอร์โทร"}
          aria-label="ค้นชื่อลูกค้าหรือเบอร์โทร"
          style={{ fontSize: 16 }}
          className="min-h-10 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 placeholder:text-slate-400"
        />
        <button
          type="button"
          disabled={isPending || trimmed.length === 0}
          onClick={onSearchCustomer}
          className="min-h-10 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          ค้นหา
        </button>
      </div>
      {customerResults.length > 0 && (
        <div className={`${compact ? "max-h-24" : "max-h-28"} space-y-1 overflow-y-auto`}>
          {customerResults.map((customer) => (
            <button
              key={customer.id}
              type="button"
              onClick={() => onSelectCustomer(customer)}
              className="min-h-10 w-full rounded-lg border border-slate-100 bg-white px-2 py-1 text-left text-xs text-slate-700 hover:bg-slate-50"
            >
              <span className="block truncate font-semibold">{customer.name}</span>
              <span className="block text-[11px] text-slate-500">
                {customer.phone ?? customer.email ?? "ไม่มีข้อมูลติดต่อ"} · แต้ม {formatPoints(customer.pointsBalance ?? 0)}
              </span>
            </button>
          ))}
        </div>
      )}
      {canRegister && (
        <div className="space-y-1.5 rounded-lg border border-dashed border-amber-300 bg-amber-50/60 p-2">
          <p className="text-[11px] text-amber-900">ไม่พบสมาชิกเบอร์ {trimmed} — สมัครให้เลยไหม?</p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <input
              value={registerName}
              onChange={(event) => onRegisterNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") onRegister();
              }}
              maxLength={120}
              placeholder="ชื่อ (ไม่ใส่ก็ได้)"
              aria-label="ชื่อสมาชิกใหม่"
              style={{ fontSize: 16 }}
              className="min-h-10 rounded-lg border border-amber-200 bg-white px-2 text-xs text-slate-800 placeholder:text-slate-400"
            />
            <button
              type="button"
              disabled={isPending}
              onClick={onRegister}
              className="min-h-10 rounded-lg bg-amber-500 px-3 text-[11px] font-semibold text-white hover:bg-amber-600 disabled:opacity-50"
            >
              สมัครสมาชิก
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function CustomerCouponPanel({
  cart,
  loyaltyEnabled,
  loyaltyUnavailableMessage,
  couponEnabled,
  couponUnavailableMessage,
  customerDisplayEnabled,
  customerDisplayUnavailableMessage,
  memberSection,
  couponCode,
  appliedCoupon,
  message,
  isPending,
  onCouponCodeChange,
  onApplyCoupon,
  onClearCoupon,
  onDone,
}: {
  cart: Cart;
  loyaltyEnabled: boolean;
  loyaltyUnavailableMessage: string | null;
  couponEnabled: boolean;
  couponUnavailableMessage: string | null;
  customerDisplayEnabled: boolean;
  customerDisplayUnavailableMessage: string | null;
  memberSection: ReactNode;
  couponCode: string;
  appliedCoupon: AppliedCoupon | null;
  message: string | null;
  isPending: boolean;
  onCouponCodeChange: (value: string) => void;
  onApplyCoupon: () => void;
  onClearCoupon: () => void;
  onDone: () => void;
}) {
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
        <h3 className="text-base font-semibold text-slate-900">⭐ สมาชิกสะสมแต้ม</h3>
        {loyaltyEnabled ? (
          memberSection
        ) : (
          <p className="text-sm text-slate-500">{loyaltyUnavailableMessage ?? "แพ็กเกจนี้ยังไม่รองรับสะสมแต้ม"}</p>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
        <h3 className="text-base font-semibold text-slate-900">🎟️ คูปอง / โค้ดแลกรางวัล</h3>
        {couponEnabled ? (
          appliedCoupon ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-green-200 bg-green-50 p-3">
              <span className="min-w-0">
                <span className="block truncate text-base font-semibold text-green-800">ใช้คูปอง {appliedCoupon.code}</span>
                <span className="block text-sm text-green-700 tabular-nums">ลด {priceStr(appliedCoupon.discount)}</span>
              </span>
              <button
                type="button"
                onClick={onClearCoupon}
                className="min-h-12 shrink-0 rounded-lg border border-red-200 bg-white px-4 text-sm font-semibold text-red-600 hover:bg-red-50"
              >
                ล้างคูปอง
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <input
                value={couponCode}
                onChange={(event) => onCouponCodeChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onApplyCoupon();
                }}
                disabled={cart.items.length === 0}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                placeholder="รหัสคูปอง / โค้ดแลกรางวัล"
                aria-label="รหัสคูปองหรือโค้ดแลกรางวัล"
                style={{ fontSize: 16 }}
                className="min-h-12 rounded-xl border border-slate-300 bg-white px-3 text-base uppercase tracking-wide text-slate-900 placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 disabled:cursor-not-allowed disabled:bg-slate-100"
              />
              <button
                type="button"
                disabled={isPending || cart.items.length === 0 || couponCode.trim().length === 0}
                onClick={() => onApplyCoupon()}
                className="min-h-12 rounded-xl bg-green-700 px-5 text-base font-semibold text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                ใช้คูปอง
              </button>
            </div>
          )
        ) : (
          <p className="text-sm text-slate-500">{couponUnavailableMessage ?? "แพ็กเกจนี้ยังไม่รองรับคูปอง"}</p>
        )}
        {couponEnabled && cart.items.length === 0 && <p className="text-sm text-slate-500">เพิ่มสินค้าในออร์เดอร์ก่อนใช้คูปอง</p>}
      </section>

      {message && (
        <p aria-live="polite" className="rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-700">
          {message}
        </p>
      )}

      {customerDisplayEnabled ? <DisplayPairingPanel /> : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        {customerDisplayEnabled ? (
          <a
            href="/pos/display"
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-12 items-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            🖥️ เปิดจอลูกค้า
          </a>
        ) : (
          <span
            title={customerDisplayUnavailableMessage ?? undefined}
            className="inline-flex min-h-12 items-center rounded-xl border border-slate-100 bg-white px-4 text-sm font-semibold text-slate-300"
          >
            🖥️ จอลูกค้า
          </span>
        )}
        <button
          type="button"
          onClick={onDone}
          className="min-h-12 rounded-xl bg-slate-900 px-6 text-base font-semibold text-white hover:bg-slate-800"
        >
          เสร็จ
        </button>
      </div>
    </div>
  );
}

function PosUtilitySheet({
  open,
  title,
  onClose,
  children,
  size = "default",
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** wide = แผงสองคอลัมน์สำหรับจอคอม/แท็บเล็ต/iPad (ลูกค้า-คูปอง, ส่วนลด) */
  size?: "default" | "wide";
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // โฟกัสช่องหลักของแผง (data-autofocus) ถ้ามี เช่น ช่องค้นสมาชิก — ไม่มีก็โฟกัสปุ่มปิด
    const frame = requestAnimationFrame(() => {
      const preferred = sheetRef.current?.querySelector<HTMLElement>('[data-autofocus="true"]');
      (preferred ?? closeButtonRef.current)?.focus();
    });

    return () => {
      cancelAnimationFrame(frame);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  if (!open) return null;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;

    const focusable = Array.from(
      sheetRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
      // ตัดปุ่มที่ซ่อนอยู่ (เช่น แป้นตัวเลขบนมือถือ) ไม่งั้น Tab วนรอบหลุดออกจากแผง
    ).filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/35"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={sheetRef}
        data-pos-utility-sheet="true"
        className={`absolute inset-x-0 bottom-0 flex max-h-[88dvh] w-full max-w-full min-w-0 flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:left-1/2 sm:top-1/2 sm:bottom-auto sm:max-w-[calc(100vw-1.5rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl ${
          size === "wide" ? "sm:w-[760px]" : "sm:w-[420px]"
        }`}
        // เพดานความสูงแบบ inline กัน class arbitrary ถูก tree-shake (เคยเกิดกับ Tailwind v4 ในโปรเจกต์นี้)
        // ระบบตั๋วบนจอโน้ตบุ๊กร้านล้นจนปุ่มล่างหายใต้ taskbar — ต้องไม่สูงเกินจอเสมอ
        style={{ maxHeight: "min(88dvh, calc(100vh - 1.5rem))" }}
      >
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
          <p className={`${size === "wide" ? "text-base" : "text-sm"} font-semibold text-gray-900`}>{title}</p>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-lg px-3 text-xs font-semibold text-gray-500 hover:text-gray-800"
          >
            ปิด
          </button>
        </div>
        {/* min-h-0 + flex-1: ให้ส่วนเนื้อหาหดแล้วเลื่อนในแผ่นเอง แทนที่จะสูงเท่าเนื้อหาจนล้นจอ */}
        <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-4">
          {children}
        </div>
      </div>
    </div>
  );
}

function TicketPanel({
  cart,
  savedTickets,
  activeTicketId,
  activeTicket,
  ticketDraft,
  ticketMessage,
  printStatusMessage,
  isTicketSyncPending,
  isPrintingTicket,
  printingTicketId = null,
  onSaveTicket,
  onPrintTicket,
  onLoadTicket,
  onDeleteTicket,
  onTicketDraftChange,
  qrByTable,
}: {
  cart: Cart;
  savedTickets: SavedOrderTicket[];
  activeTicketId: string | null;
  activeTicket: SavedOrderTicket | null;
  ticketDraft: TicketDraft;
  ticketMessage: string | null;
  printStatusMessage: string | null;
  isTicketSyncPending: boolean;
  isPrintingTicket: boolean;
  printingTicketId?: string | null;
  onSaveTicket: () => void;
  onPrintTicket: (ticket?: SavedOrderTicket) => void;
  onLoadTicket: (ticket: SavedOrderTicket) => void;
  onDeleteTicket: (ticketId: string) => void;
  /** ออเดอร์ QR ที่เปิดอยู่ต่อโต๊ะ — โชว์ป้ายยอด QR บนตั๋วของโต๊ะ */
  qrByTable?: Map<string, TableQrSummary>;
  onTicketDraftChange: (patch: Partial<TicketDraft>) => void;
}) {
  const [ticketSearch, setTicketSearch] = useState("");
  const normalizedSearch = ticketSearch.trim().toLowerCase();
  const filteredSavedTickets = normalizedSearch
    ? savedTickets.filter((ticket) => {
      const syncLabel = ticketSyncBadge(ticket.syncState).label;
      return [
        ticket.ticketNumber,
        ticket.label,
        ticket.tableNumber,
        ticket.customerName,
        ticket.note,
        ticket.syncState,
        syncLabel,
      ].some((value) => (value ?? "").toLowerCase().includes(normalizedSearch));
    })
    : savedTickets;
  const statusMessages = [
    ticketMessage ? { key: "ticket", text: ticketMessage } : null,
    printStatusMessage ? { key: "print", text: printStatusMessage } : null,
  ].filter(Boolean) as Array<{ key: string; text: string }>;
  const statusTones = statusMessages.map((entry) => ticketPanelMessageTone(entry.text));

  return (
    <div className="relative space-y-4" aria-busy={isTicketSyncPending}>
      {isTicketSyncPending && (
        <LocalizedLoading
          variant="overlay"
          message="กำลังซิงค์ตั๋ว"
          detail="อัปเดตเฉพาะระบบตั๋ว หน้าขายยังไม่ต้องโหลดใหม่"
        />
      )}
      {/* min-w-0: fieldset มีค่าเริ่มต้น min-inline-size: min-content — ข้อความ truncate ในรายการตั๋ว
          (สรุปรายการยาว) ดันให้กว้างเกินแผ่น จนช่องลูกค้า/ปุ่มพิมพ์ใบสั่ง/ช่องค้นหาถูกตัดขวา */}
      <fieldset disabled={isTicketSyncPending} aria-disabled={isTicketSyncPending} className="min-w-0 space-y-4 disabled:opacity-60">
      <div className="space-y-1.5">
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] font-semibold text-gray-500">
            โต๊ะ
            <input
              value={ticketDraft.tableNumber ?? ""}
              onChange={(event) => onTicketDraftChange({ tableNumber: event.target.value })}
              placeholder="เช่น 12"
              className="mt-1 w-full rounded-lg border border-gray-200 px-2 py-2 text-xs font-normal text-gray-800"
            />
          </label>
          <label className="text-[11px] font-semibold text-gray-500">
            ลูกค้า
            <input
              value={ticketDraft.customerName ?? ""}
              onChange={(event) => onTicketDraftChange({ customerName: event.target.value })}
              placeholder="ชื่อลูกค้า"
              className="mt-1 w-full rounded-lg border border-gray-200 px-2 py-2 text-xs font-normal text-gray-800"
            />
          </label>
          <label className="col-span-2 text-[11px] font-semibold text-gray-500">
            หมายเหตุ
            <input
              value={ticketDraft.note ?? ""}
              onChange={(event) => onTicketDraftChange({ note: event.target.value })}
              placeholder="หมายเหตุของตั๋ว"
              className="mt-1 w-full rounded-lg border border-gray-200 px-2 py-2 text-xs font-normal text-gray-800"
            />
          </label>
        </div>
        <p className="text-[11px] leading-snug text-gray-400">
          โต๊ะใช้เรียกครัว — ลูกค้า/หมายเหตุไม่บังคับ
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          loading={isTicketSyncPending}
          loadingText="กำลังบันทึก..."
          disabled={cart.items.length === 0}
          onClick={onSaveTicket}
          className="min-h-11 px-3 text-xs disabled:cursor-not-allowed disabled:opacity-40"
        >
          {activeTicket ? "บันทึกทับตั๋ว" : "บันทึกตั๋ว"}
        </Button>
        <Button
          variant="primary"
          loading={isPrintingTicket && !printingTicketId}
          loadingText="กำลังพิมพ์..."
          disabled={cart.items.length === 0 || isPrintingTicket}
          onClick={() => onPrintTicket()}
          className="min-h-11 px-3 text-xs disabled:cursor-not-allowed disabled:opacity-40"
        >
          พิมพ์ใบสั่ง
        </Button>
      </div>
      <div className="space-y-2">
        <span className="inline-flex rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-medium text-gray-500">
          ใบสั่งออเดอร์ — ไม่ใช่ใบเสร็จ
        </span>
        {statusMessages.length > 0 && (
          <div
            aria-live="polite"
            className={`space-y-1 rounded-lg border px-3 py-2 ${ticketPanelStatusShellClass(statusTones)}`}
          >
            {statusMessages.map((entry) => (
              <p key={entry.key} className={`text-xs leading-snug ${ticketPanelMessageClass(ticketPanelMessageTone(entry.text))}`}>
                {entry.text}
              </p>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold text-gray-500">ตั๋วที่บันทึก</p>
          <input
            value={ticketSearch}
            onChange={(event) => setTicketSearch(event.target.value)}
            placeholder="ค้นหาตั๋ว/โต๊ะ/ลูกค้า"
            className="min-h-9 w-36 rounded-lg border border-gray-200 px-2 text-[11px]"
          />
        </div>
        {filteredSavedTickets.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-200 py-4 text-center text-xs text-gray-400">
            ยังไม่มีตั๋วที่บันทึก
          </p>
        ) : (
          <ul className="max-h-[45dvh] min-w-0 space-y-2 overflow-y-auto overflow-x-hidden pr-1">
            {filteredSavedTickets.map((ticket) => {
              const syncBadge = ticketSyncBadge(ticket.syncState);
              return (
              <li
                key={ticket.id}
                className={`min-w-0 overflow-hidden rounded-lg border ${
                  ticket.id === activeTicketId ? "border-amber-300 bg-amber-50" : "border-gray-200 bg-white"
                }`}
              >
                <button
                  type="button"
                  onClick={() => onLoadTicket(ticket)}
                  className={`min-h-11 w-full min-w-0 px-3 py-2.5 text-left text-xs ${
                    ticket.id === activeTicketId ? "text-amber-800" : "text-gray-700"
                  }`}
                >
                  <span className="flex min-w-0 items-center justify-between gap-2 font-semibold">
                    <span className="min-w-0 truncate">{ticket.ticketNumber}</span>
                    <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${syncBadge.className}`}>
                      {syncBadge.label}
                    </span>
                  </span>
                  <span className="mt-1 block text-[11px] text-gray-500">
                    {ticket.cart.items.length} รายการ · {priceStr(ticket.cart.total)}
                  </span>
                  {ticket.tableId && qrByTable?.get(ticket.tableId) && (
                    <span className="mt-0.5 block text-[11px] font-medium text-sky-700">
                      QR {qrByTable.get(ticket.tableId)!.orders.length} ออเดอร์ · {priceStr(qrByTable.get(ticket.tableId)!.total)} (ส่งครัวแล้ว)
                    </span>
                  )}
                  <span className="mt-0.5 block truncate text-[11px] leading-relaxed text-gray-600">
                    {ticketItemSummary(ticket)}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-gray-500">
                    {ticketMetaLabel(ticket)}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-gray-400">
                    แก้ล่าสุด {ticketTimeLabel(ticket.updatedAt)} · ซิงค์ {ticketTimeLabel(ticket.lastSyncedAt)}
                  </span>
                </button>
                <div className="flex min-w-0 gap-1 border-t border-gray-100 p-1.5">
                  <button
                    type="button"
                    disabled={isTicketSyncPending || isPrintingTicket || ticket.cart.items.length === 0}
                    onClick={(event) => {
                      event.stopPropagation();
                      void onPrintTicket(ticket);
                    }}
                    className="min-h-11 min-w-0 flex-1 rounded-lg border border-teal-200 bg-teal-50 px-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label={`พิมพ์ใบสั่ง ${ticket.ticketNumber}`}
                    aria-busy={printingTicketId === ticket.id || undefined}
                  >
                    {printingTicketId === ticket.id ? "พิมพ์..." : "พิมพ์"}
                  </button>
                  <button
                    type="button"
                    disabled={isTicketSyncPending}
                    onClick={() => onDeleteTicket(ticket.id)}
                    className="min-h-11 shrink-0 rounded-lg px-3 text-xs text-red-600 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label={ticket.tableId ? `ลบตั๋วและเคลียร์โต๊ะ ${ticket.ticketNumber}` : `ลบตั๋ว ${ticket.ticketNumber}`}
                  >
                    ลบ
                  </button>
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </div>
      </fieldset>
    </div>
  );
}

function BillHistoryPanel({
  orders,
  isPending,
  historyRange,
  storeTimezone,
  onHistoryRangeChange,
  onRefresh,
  onPrint,
  onVoid,
  onChangePayment,
  onResume,
  historyMode = "compact",
}: {
  orders: Order[];
  isPending: boolean;
  historyRange: BillHistoryRange;
  storeTimezone: string;
  onHistoryRangeChange: (range: BillHistoryRange) => void;
  onRefresh: (range?: BillHistoryRange) => void;
  onPrint: (order: Order) => void;
  onVoid: (order: Order) => void;
  onChangePayment: (order: Order) => void;
  onResume: (order: Order) => void;
  historyMode?: "compact" | "sheet";
}) {
  const compactBillHistoryLimit = 8;
  const visibleOrders = historyMode === "sheet" ? orders : orders.slice(0, compactBillHistoryLimit);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);

  return (
    <div className="relative space-y-1.5 rounded-lg border border-gray-100 bg-gray-50 p-2" aria-busy={isPending}>
      {isPending && (
        <LocalizedLoading
          variant="overlay"
          message="กำลังโหลดประวัติบิล"
          detail="โหลดเฉพาะรายการบิลในช่วงที่เลือก"
        />
      )}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold text-gray-600">บิลย้อนหลัง</p>
          <p className="text-[10px] text-gray-400">{historyRangeLabel(historyRange)}</p>
        </div>
        <button
          type="button"
          onClick={() => onRefresh()}
          disabled={isPending}
          className="min-h-8 rounded border border-gray-200 bg-white px-2 text-[11px] text-gray-600 disabled:opacity-50"
        >
          {isPending ? "กำลังโหลด..." : "รีเฟรช"}
        </button>
      </div>
      {historyMode === "sheet" && (
        <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-2">
          <div className="grid grid-cols-3 gap-1" role="group" aria-label="ช่วงประวัติบิล">
            <button
              type="button"
              value="today"
              onClick={() => onHistoryRangeChange(createHistoryRange("today", storeTimezone))}
              className={`min-h-9 rounded-lg px-2 text-[11px] font-semibold ${
                historyRange.mode === "today" ? "bg-teal-700 text-white" : "bg-gray-50 text-gray-600"
              }`}
            >
              วันนี้
            </button>
            <button
              type="button"
              value="7d"
              onClick={() => onHistoryRangeChange(createHistoryRange("7d", storeTimezone))}
              className={`min-h-9 rounded-lg px-2 text-[11px] font-semibold ${
                historyRange.mode === "7d" ? "bg-teal-700 text-white" : "bg-gray-50 text-gray-600"
              }`}
            >
              7 วัน
            </button>
            <button
              type="button"
              value="30d"
              onClick={() => onHistoryRangeChange(createHistoryRange("30d", storeTimezone))}
              className={`min-h-9 rounded-lg px-2 text-[11px] font-semibold ${
                historyRange.mode === "30d" ? "bg-teal-700 text-white" : "bg-gray-50 text-gray-600"
              }`}
            >
              30 วัน
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[10px] font-semibold text-gray-500">
              จากวันที่
              <input
                type="date"
                value={historyRange.fromDate}
                onChange={(event) => onHistoryRangeChange(normalizeHistoryRange({ ...historyRange, mode: "custom", fromDate: event.target.value }, storeTimezone))}
                className="mt-1 min-h-10 w-full rounded-lg border border-gray-200 px-2 text-xs text-gray-700"
              />
            </label>
            <label className="text-[10px] font-semibold text-gray-500">
              ถึงวันที่
              <input
                type="date"
                value={historyRange.toDate}
                onChange={(event) => onHistoryRangeChange(normalizeHistoryRange({ ...historyRange, mode: "custom", toDate: event.target.value }, storeTimezone))}
                className="mt-1 min-h-10 w-full rounded-lg border border-gray-200 px-2 text-xs text-gray-700"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={() => onRefresh(historyRange)}
            disabled={isPending}
            className="min-h-10 w-full rounded-lg border border-teal-100 bg-teal-50 px-3 text-xs font-semibold text-teal-800 disabled:opacity-50"
          >
            ดูบิลช่วงนี้
          </button>
        </div>
      )}
      {orders.length === 0 ? (
        <p className="py-2 text-center text-[11px] text-gray-400">ยังไม่มีบิลในช่วงนี้</p>
      ) : (
        <ul className={`${historyMode === "sheet" ? "max-h-[60dvh]" : "max-h-28"} space-y-1 overflow-y-auto pr-1`}>
          {visibleOrders.map((order) => (
            <li key={order.id} className="rounded-lg border border-gray-200 bg-white p-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-gray-800">
                    {order.orderNumber}
                    {order.tableBill && (
                      <span className="ml-1 rounded bg-sky-100 px-1 py-0.5 text-[10px] font-semibold text-sky-800">
                        {TABLE_BILL_LABEL}
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {order.tableNumber ? `โต๊ะ ${order.tableNumber} · ` : ""}{historyPaymentLabel(order)} · {priceStr(order.total)}
                  </p>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-gray-600">
                    {orderItemSummary(order)}
                  </p>
                </div>
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  order.status === "paid" ? "bg-green-50 text-green-700" : order.status === "voided" ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-700"
                }`}>
                  {orderStatusLabel(order.status)}
                </span>
              </div>
              <div className="mt-2 space-y-1">
                <button
                  type="button"
                  onClick={() => setDetailOrder(order)}
                  className="min-h-9 w-full rounded border border-teal-100 bg-teal-50 px-2 text-[11px] font-semibold text-teal-800"
                >
                  ดูรายละเอียด
                </button>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => onPrint(order)}
                    className="min-h-9 rounded border border-gray-200 px-2 text-[11px] text-gray-700"
                  >
                    พิมพ์ซ้ำ
                  </button>
                  <button
                    type="button"
                    disabled={order.status !== "open" && order.status !== "pending_payment"}
                    onClick={() => onVoid(order)}
                    className="min-h-9 rounded border border-red-100 px-2 text-[11px] text-red-600 disabled:opacity-40"
                  >
                    ยกเลิก
                  </button>
                </div>
                {/* บิลที่จ่ายแล้วยกเลิกจากตรงนี้ไม่ได้ ทางแก้เดียวเมื่อลงช่องทางผิด
                    (เช่น ลูกค้าโอนแต่กดเงินสด) คือแก้ช่องทางชำระของบิลนั้น */}
                {(order.status === "open" || order.status === "pending_payment") && (
                  <button
                    type="button"
                    onClick={() => onResume(order)}
                    disabled={isPending}
                    className="min-h-11 w-full rounded border border-orange-300 bg-orange-50 px-2 text-sm font-semibold text-orange-800 disabled:opacity-50"
                  >
                    เปิดบิลนี้เพื่อชำระ
                  </button>
                )}
                {order.status === "paid" && (
                  <button
                    type="button"
                    onClick={() => onChangePayment(order)}
                    className="min-h-9 w-full rounded border border-amber-200 bg-amber-50 px-2 text-[11px] font-semibold text-amber-800"
                  >
                    แก้ช่องทางชำระ
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {detailOrder && (
        <BillDetailModal
          order={detailOrder}
          storeTimezone={storeTimezone}
          onClose={() => setDetailOrder(null)}
        />
      )}
    </div>
  );
}

const CHANGEABLE_PAYMENT_METHODS: PaymentMethod[] = [
  "cash",
  "qr_promptpay",
  "bank_transfer",
  "credit_card",
  "other",
];

/**
 * แก้ช่องทางชำระของบิลที่จ่ายแล้ว — ใช้ตอนพนักงานลงผิดประเภท (ลูกค้าโอนแต่กดเงินสด)
 * ยอดขายไม่เปลี่ยน เปลี่ยนแค่ประเภทเงินที่รับ ระบบจะปรับเงินสดในลิ้นชักให้เอง
 */
function ChangePaymentModal({
  order,
  isPending,
  error,
  onClose,
  onSubmit,
}: {
  order: Order;
  isPending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (method: PaymentMethod, reason: string) => void;
}) {
  const currentMethod = order.payments[0]?.method;
  const [method, setMethod] = useState<PaymentMethod>(
    CHANGEABLE_PAYMENT_METHODS.find((option) => option !== currentMethod) ?? "bank_transfer",
  );
  const [reason, setReason] = useState("");

  return (
    <ModalDialog
      open
      title={`แก้ช่องทางชำระ ${order.orderNumber}`}
      description={`ยอด ${priceStr(order.total)} บาท · ตอนนี้บันทึกเป็น ${currentMethod ? paymentMethodLabel(currentMethod) : "ไม่ทราบ"}`}
      onClose={onClose}
      size="sm"
    >
      <div className="space-y-3">
        <div className="grid gap-1">
          {CHANGEABLE_PAYMENT_METHODS.filter((option) => option !== currentMethod).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setMethod(option)}
              className={`min-h-10 rounded-lg border px-3 text-left text-sm ${
                method === option
                  ? "border-teal-600 bg-teal-50 font-semibold text-teal-800"
                  : "border-gray-200 text-gray-700"
              }`}
            >
              {paymentMethodLabel(option)}
            </button>
          ))}
        </div>
        <label className="block text-xs font-semibold text-gray-600">
          เหตุผล (บันทึกไว้ตรวจย้อนหลัง)
          <input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="เช่น ลูกค้าโอน แต่กดเงินสด"
            className="mt-1 min-h-10 w-full rounded-lg border border-gray-200 px-2 text-sm"
          />
        </label>
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-snug text-amber-800">
          แก้ได้เฉพาะบิลในรอบเงินสดที่เปิดอยู่ · เงินสดในลิ้นชักจะถูกปรับให้อัตโนมัติ
          และบันทึกไว้ในบัญชีรายวัน · หลังแก้เสร็จ ระบบจะพิมพ์ใบใหม่ที่มีป้าย REPRINT ให้ทันที
        </p>
        {error && (
          <div
            role="alert"
            aria-live="assertive"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            <p className="font-semibold">แก้ช่องทางชำระไม่สำเร็จ</p>
            <p className="mt-1 text-xs leading-relaxed">สาเหตุ: {error}</p>
          </div>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 flex-1 rounded-lg border border-gray-200 text-sm text-gray-600"
          >
            ยกเลิก
          </button>
          <Button
            className="flex-1"
            loading={isPending}
            onClick={() => onSubmit(method, reason.trim())}
          >
            บันทึกช่องทางใหม่
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}

function paymentMethodLabel(method: string) {
  if (method === "cash") return "เงินสด";
  if (method === "qr_promptpay") return "QR พร้อมเพย์";
  if (method === "credit_card") return "บัตรเครดิต";
  if (method === "bank_transfer") return "โอนธนาคาร";
  if (method === "truemoney") return "TrueMoney";
  if (method === "beam") return "Beam QR";
  if (method === "delivery_app") return "แอปเดลิเวอรีโอนให้ร้าน";
  return method;
}

function BillDetailModal({
  order,
  storeTimezone,
  onClose,
}: {
  order: Order;
  storeTimezone: string;
  onClose: () => void;
}) {
  const dateLabel = (() => {
    try {
      return new Intl.DateTimeFormat("th-TH", {
        timeZone: storeTimezone,
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(order.createdAt));
    } catch {
      return order.createdAt;
    }
  })();
  const cashPayment = order.payments.find((payment) => payment.method === "cash");
  const statusClass =
    order.status === "paid"
      ? "bg-green-50 text-green-700"
      : order.status === "voided"
        ? "bg-red-50 text-red-600"
        : "bg-amber-50 text-amber-700";

  return (
    <ModalDialog
      open
      title={order.tableBill ? `บิล ${order.orderNumber} · ${tableBillLabel(order.tableNumber)}` : `บิล ${order.orderNumber}`}
      onClose={onClose}
      size="md"
    >
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-gray-500">{dateLabel}</span>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusClass}`}>{orderStatusLabel(order.status)}</span>
        </div>
        {order.tableNumber && <p className="text-xs text-gray-500">โต๊ะ {order.tableNumber}</p>}
        {order.note && <p className="text-xs text-gray-600">หมายเหตุ: {order.note}</p>}

        <div className="divide-y divide-gray-100 rounded-lg border border-gray-200">
          {order.items.map((item) => {
            const details = [
              item.variantName,
              ...item.modifiers.map(modifierDetail),
              item.note ? `หมายเหตุ: ${item.note}` : null,
            ].filter(Boolean);
            return (
              <div key={item.id} className="p-2">
                <div className="flex justify-between gap-2">
                  <span className="font-medium text-gray-800">
                    {item.quantity}x {item.productName}
                  </span>
                  <span className="shrink-0 tabular-nums text-gray-700">{priceStr(item.totalPrice)}</span>
                </div>
                {details.length > 0 && (
                  <p className="mt-0.5 text-[11px] leading-snug text-gray-500">{details.join(" · ")}</p>
                )}
                <p className="text-[11px] text-gray-400">
                  @ {priceStr(item.unitPrice)}
                  {item.discount ? ` · ส่วนลด -${priceStr(item.discount)}` : ""}
                </p>
              </div>
            );
          })}
        </div>

        <div className="space-y-0.5">
          <div className="flex justify-between text-xs text-gray-600">
            <span>ยอดรวม</span>
            <span className="tabular-nums">{priceStr(order.subtotal)}</span>
          </div>
          {order.discount > 0 && (
            <div className="flex justify-between text-xs text-gray-600">
              <span>ส่วนลด</span>
              <span className="tabular-nums">-{priceStr(order.discount)}</span>
            </div>
          )}
          {order.couponDiscountAmount ? (
            <div className="flex justify-between text-xs text-gray-600">
              <span>คูปอง</span>
              <span className="tabular-nums">-{priceStr(order.couponDiscountAmount)}</span>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-gray-100 pt-1 text-sm font-semibold text-gray-900">
            <span>สุทธิ</span>
            <span className="tabular-nums">{priceStr(order.total)}</span>
          </div>
        </div>

        {order.payments.length > 0 && (
          <div className="space-y-0.5 rounded-lg border border-gray-200 p-2 text-xs">
            {order.payments.map((payment) => (
              <div key={payment.id} className="flex justify-between text-gray-700">
                <span>
                  {posPaymentLabel(payment)}
                  {payment.status !== "completed" ? ` (${payment.status})` : ""}
                </span>
                <span className="tabular-nums">{priceStr(payment.amount)}</span>
              </div>
            ))}
            {cashPayment?.receivedAmount !== undefined && (
              <div className="flex justify-between text-gray-400">
                <span>รับเงิน</span>
                <span className="tabular-nums">{priceStr(cashPayment.receivedAmount)}</span>
              </div>
            )}
            {cashPayment?.changeAmount !== undefined && (
              <div className="flex justify-between text-gray-400">
                <span>เงินทอน</span>
                <span className="tabular-nums">{priceStr(cashPayment.changeAmount)}</span>
              </div>
            )}
          </div>
        )}

        {(order.loyaltyPointsEarned || order.loyaltyPointsRedeemed) ? (
          <p className="text-[11px] text-gray-500">
            {order.loyaltyPointsEarned ? `ได้แต้ม +${formatPoints(order.loyaltyPointsEarned)} ` : ""}
            {order.loyaltyPointsRedeemed ? `ใช้แต้ม -${formatPoints(order.loyaltyPointsRedeemed)}` : ""}
          </p>
        ) : null}
      </div>
    </ModalDialog>
  );
}

function CartItemRow({
  item,
  onUpdateQty,
  onRemove,
  onApplyItemDiscount,
  onClearItemDiscount,
  canDiscount,
  requireDiscountReason = false,
}: {
  item: CartItem;
  onUpdateQty: (key: string, qty: number) => void;
  onRemove: (key: string) => void;
  onApplyItemDiscount: (key: string, type: DiscountType, value: number, note?: string) => void;
  onClearItemDiscount: (key: string) => void;
  canDiscount: boolean;
  requireDiscountReason?: boolean;
}) {
  const itemDiscountFingerprint = [
    item.key,
    item.discount ?? 0,
    item.discountType ?? "",
    item.discountValue ?? 0,
    item.discountNote ?? "",
  ].join("|");
  const [itemDiscountFormOpen, setItemDiscountFormOpen] = useState(false);
  const [itemDiscountDraftState, setItemDiscountDraftState] = useState<{
    fingerprint: string;
    draft: DiscountDraft;
  }>(() => ({
    fingerprint: itemDiscountFingerprint,
    draft: discountDraftFromItem(item),
  }));
  const itemDiscountDraft =
    itemDiscountDraftState.fingerprint === itemDiscountFingerprint
      ? itemDiscountDraftState.draft
      : discountDraftFromItem(item);
  const itemDiscountInputValue =
    itemDiscountDraft.mode === "percentage"
      ? itemDiscountDraft.percentage
      : itemDiscountDraft.amount;
  const parsedItemDiscountValue = Number(itemDiscountInputValue);
  const itemLineSubtotal = item.unitPrice * item.quantity;
  const itemDiscountPreview =
    itemDiscountDraft.mode === "percentage" && Number.isFinite(parsedItemDiscountValue)
      ? Math.min(itemLineSubtotal, Math.max(0, itemLineSubtotal * (parsedItemDiscountValue / 100)))
      : 0;
  const itemReasonMissing = requireDiscountReason && !normalizeReason(itemDiscountDraft.note);
  const canApplyItemDiscount =
    canDiscount &&
    !itemReasonMissing &&
    itemDiscountInputValue.trim() !== "" &&
    Number.isFinite(parsedItemDiscountValue) &&
    parsedItemDiscountValue > 0 &&
    (itemDiscountDraft.mode === "percentage"
      ? parsedItemDiscountValue <= 100
      : parsedItemDiscountValue <= itemLineSubtotal);

  function updateItemDiscountDraft(patch: Partial<DiscountDraft>) {
    setItemDiscountDraftState({
      fingerprint: itemDiscountFingerprint,
      draft: { ...itemDiscountDraft, ...patch },
    });
  }

  function handleApplyItemDiscount() {
    if (!canApplyItemDiscount) return;
    onApplyItemDiscount(
      item.key,
      itemDiscountDraft.mode,
      parsedItemDiscountValue,
      itemDiscountDraft.note.trim() || undefined,
    );
    setItemDiscountFormOpen(false);
  }

  function handleClearItemDiscount() {
    onClearItemDiscount(item.key);
    setItemDiscountFormOpen(false);
  }

  return (
    <li className="py-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900">
            {item.productName}
            {item.variant && <span className="text-gray-500 ml-1">({item.variant.name})</span>}
          </p>
          {item.modifiers.length > 0 && (
            <div className="mt-1 space-y-0.5">
              {item.modifiers.map((modifier) => (
                <p key={`${item.key}-${modifier.modifierGroupId}-${modifier.option.id}`} className="text-xs text-gray-500">
                  + {modifierDetail(modifier)}
                </p>
              ))}
            </div>
          )}
          {item.note && (
            <p className="mt-1 text-xs text-amber-700">
              หมายเหตุ: {item.note}
            </p>
          )}
          {(item.discount ?? 0) > 0 && (
            <p className="mt-1 text-xs text-teal-700">
              ส่วนลดรายการนี้ -{priceStr(item.discount ?? 0)}
              {item.discountNote ? ` · ${item.discountNote}` : ""}
            </p>
          )}
        </div>
        <span className="text-sm tabular-nums text-gray-700 shrink-0">
          {priceStr(item.totalPrice)}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-gray-400">
          {priceStr(item.unitPrice)} × {item.quantity}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <div className="flex items-center border border-gray-200 rounded">
            <button
              type="button"
              onClick={() => onUpdateQty(item.key, item.quantity - 1)}
              className="min-w-11 min-h-11 flex items-center justify-center text-gray-500 hover:bg-gray-50 text-sm"
            >
              −
            </button>
            <span className="w-7 text-center text-xs tabular-nums">{item.quantity}</span>
            <button
              type="button"
              onClick={() => onUpdateQty(item.key, item.quantity + 1)}
              className="min-w-11 min-h-11 flex items-center justify-center text-gray-500 hover:bg-gray-50 text-sm"
            >
              +
            </button>
          </div>
          <button
            type="button"
            onClick={() => onRemove(item.key)}
            className="min-h-11 px-3 text-xs text-red-400 hover:text-red-600"
          >
            ลบ
          </button>
        </div>
        {canDiscount && (
          <div className="basis-full">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-expanded={itemDiscountFormOpen}
                onClick={() => setItemDiscountFormOpen((open) => !open)}
                className="min-h-9 rounded-lg border border-teal-100 bg-teal-50 px-2 text-[11px] font-semibold text-teal-800"
              >
                {itemDiscountFormOpen
                  ? "ปิด"
                  : (item.discount ?? 0) > 0
                    ? "แก้ส่วนลดรายการนี้"
                    : "เรียกส่วนลดรายการนี้"}
              </button>
              {(item.discount ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={handleClearItemDiscount}
                  className="min-h-9 rounded-lg px-2 text-[11px] font-semibold text-red-600 hover:text-red-600"
                >
                  ล้างส่วนลดรายการนี้
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {canDiscount && itemDiscountFormOpen && (
        <div className="space-y-2 rounded-lg border border-teal-100 bg-teal-50/60 p-2">
          <div
            role="group"
            aria-label="ประเภทส่วนลดรายการ"
            className="grid grid-cols-2 gap-1 rounded-lg border border-teal-100 bg-white p-1"
          >
            <button
              type="button"
              aria-pressed={itemDiscountDraft.mode === "amount"}
              onClick={() => updateItemDiscountDraft({ mode: "amount" })}
              className={`min-h-10 rounded-md px-3 text-xs font-semibold transition-colors ${
                itemDiscountDraft.mode === "amount"
                  ? "bg-teal-700 text-white"
                  : "text-teal-800 hover:bg-teal-50"
              }`}
            >
              บาท
            </button>
            <button
              type="button"
              aria-pressed={itemDiscountDraft.mode === "percentage"}
              onClick={() => updateItemDiscountDraft({ mode: "percentage" })}
              className={`min-h-10 rounded-md px-3 text-xs font-semibold transition-colors ${
                itemDiscountDraft.mode === "percentage"
                  ? "bg-teal-700 text-white"
                  : "text-teal-800 hover:bg-teal-50"
              }`}
            >
              %
            </button>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            {itemDiscountDraft.mode === "amount" ? (
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max={item.unitPrice * item.quantity}
                step="0.01"
                value={itemDiscountDraft.amount}
                onChange={(event) => updateItemDiscountDraft({ amount: event.target.value })}
                placeholder="0"
                aria-label="จำนวนส่วนลดรายการ"
                className="min-h-11 w-full rounded-lg border border-teal-100 bg-white px-3 text-sm font-semibold tabular-nums text-gray-900 placeholder:text-gray-300"
              />
            ) : (
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="0.01"
                value={itemDiscountDraft.percentage}
                onChange={(event) => updateItemDiscountDraft({ percentage: event.target.value })}
                placeholder="0"
                aria-label="เปอร์เซ็นต์ส่วนลดรายการ"
                className="min-h-11 w-full rounded-lg border border-teal-100 bg-white px-3 text-sm font-semibold tabular-nums text-gray-900 placeholder:text-gray-300"
              />
            )}
            <button
              type="button"
              disabled={!canApplyItemDiscount}
              onClick={handleApplyItemDiscount}
              className="min-h-11 rounded-lg border border-teal-200 bg-white px-3 text-xs font-semibold text-teal-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              ใช้ส่วนลด
            </button>
          </div>
          {itemDiscountDraft.mode === "percentage" &&
            itemDiscountPreview > 0 &&
            parsedItemDiscountValue <= 100 && (
              <p className="text-[11px] text-teal-700">
                ลดประมาณ <span className="font-semibold tabular-nums">{priceStr(itemDiscountPreview)}</span>
              </p>
            )}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="เหตุผลส่วนลดรายการที่ใช้บ่อย">
            {DISCOUNT_REASON_PRESETS.map((reason) => (
              <button
                key={reason}
                type="button"
                aria-pressed={itemDiscountDraft.note.trim() === reason}
                onClick={() => updateItemDiscountDraft({ note: itemDiscountDraft.note.trim() === reason ? "" : reason })}
                className={`min-h-10 rounded-full border px-3 text-xs font-semibold ${
                  itemDiscountDraft.note.trim() === reason ? "border-teal-700 bg-teal-700 text-white" : "border-teal-200 bg-white text-teal-800"
                }`}
              >
                {reason}
              </button>
            ))}
          </div>
          {itemReasonMissing && <p className="text-[11px] font-semibold text-red-700">แตะเลือกเหตุผลก่อนใช้ส่วนลด</p>}
          <input
            value={itemDiscountDraft.note}
            onChange={(event) => updateItemDiscountDraft({ note: event.target.value })}
            placeholder="เหตุผล/โปรโมชัน"
            aria-label="เหตุผลส่วนลดรายการ"
            className="min-h-10 w-full rounded-lg border border-teal-100 bg-white px-3 text-xs text-gray-700 placeholder:text-gray-300"
          />
        </div>
      )}
    </li>
  );
}

// ─── Payment Panel ────────────────────────────────────────────────

function PaymentPanel({
  cart,
  onConfirm,
  onBack,
  onShowPromptPayOnCustomerDisplay,
  isPending,
  error,
  hasPendingOrder,
  isTableBill,
  promptpayId,
  customerDisplayEnabled,
  customerDisplayUnavailableMessage,
  cashSessionRequired,
  trueMoneyEnabled,
  beamEnabled,
  hidePromptPayQr,
}: {
  cart: Cart;
  onConfirm: (method: PayMethodChoice, received?: number, opts?: PayConfirmOpts) => void;
  onBack: () => void;
  onShowPromptPayOnCustomerDisplay: (payment: CustomerDisplayPayment) => void;
  isPending: boolean;
  error: string | null;
  hasPendingOrder: boolean;
  /** บิลรวมโต๊ะ — ถอยกลับไปบิลโต๊ะได้ เพราะบิลยังเปิดอยู่และเช็คบิลซ้ำได้ยอดเดิม */
  isTableBill: boolean;
  promptpayId?: string;
  customerDisplayEnabled: boolean;
  customerDisplayUnavailableMessage: string | null;
  cashSessionRequired: boolean;
  trueMoneyEnabled?: boolean;
  beamEnabled?: boolean;
  hidePromptPayQr?: boolean;
}) {
  const [method, setMethod] = useState<PayMethodChoice>("cash");
  const [received, setReceived] = useState<string>("");
  // "พอดี" = ยอดที่ระบบเติมให้ ไม่ใช่ธนบัตรที่รับมา — กดธนบัตรต่อต้องเริ่มนับใหม่ ไม่งั้นทอนเกิน
  const [receivedIsExact, setReceivedIsExact] = useState(false);
  // isPending ใช้ร่วมกับงานเตรียมบิล (รวมบิลโต๊ะ/โหลดข้อมูล) — แยกว่ากดยืนยันรับเงินแล้วหรือยัง
  const [paymentSubmitted, setPaymentSubmitted] = useState(false);
  const [qrPaymentVerified, setQrPaymentVerified] = useState(false);
  const [customerDisplayNotice, setCustomerDisplayNotice] = useState<string | null>(null);
  const [trueMoneyPayload, setTrueMoneyPayload] = useState<string | null>(null);
  const [trueMoneyError, setTrueMoneyError] = useState<string | null>(null);
  const [trueMoneyLoading, setTrueMoneyLoading] = useState(false);
  const [beamAttempt, setBeamAttempt] = useState(0);
  // One QR per (amount, attempt); results are keyed so a stale response never shows.
  const beamKey = method === "beam" && beamEnabled && cart.total > 0 ? `${cart.total}|${beamAttempt}` : null;
  const [beamResult, setBeamResult] = useState<{ key: string; qr: BeamQrView | null; error: string | null } | null>(null);
  const beamCurrent = beamKey && beamResult?.key === beamKey ? beamResult : null;
  const beamQr = beamCurrent?.qr ?? null;
  const beamError = beamCurrent?.error ?? null;
  const beamLoading = Boolean(beamKey) && !beamCurrent;
  const beamAutoConfirmedRef = useRef<string | null>(null);

  const receivedNum = parseFloat(received) || 0;
  // บิลแอปที่ไรเดอร์จ่ายสด: เศษต่างไม่ถึง 1 บาทรับตามจริง ไม่ทอน/ไม่เตือนขาด
  const riderRounding = method === "cash" && cart.deliveryGp ? cashRoundingBaht(receivedNum, cart.total) : 0;
  const riderHint = method === "cash" && cart.deliveryGp
    ? riderCashHint(received.trim() === "" ? null : Math.round(receivedNum * 100), Math.round(cart.total * 100))
    : null;
  const change = method === "cash" && received.trim() !== "" && !riderRounding ? receivedNum - cart.total : null;
  const shortfall = method === "cash" && !riderRounding ? cashShortfall(received, cart.total) : null;
  const zeroTotalPass = cart.total === 0 && cartHasPassItems(cart);
  const cashReady = method !== "cash" || (!cashSessionRequired && (receivedNum >= cart.total || riderRounding !== 0));
  const qrReady =
    method !== "qr_promptpay" || (!!promptpayId && qrPaymentVerified);
  const trueMoneyReady =
    method !== "truemoney" ||
    (!!trueMoneyPayload && qrPaymentVerified);
  // Beam: the server confirms payment with Beam itself — no staff checkbox.
  const beamPaid = beamQr?.status === "PAID";
  const beamReady = method !== "beam" || beamPaid;

  // กำลังเก็บเงิน/ลูกค้าจ่าย Beam แล้ว = ห้ามถอย (ตรวจซ้ำหลังกล่องยืนยันปิด เพราะลูกค้าอาจจ่ายระหว่างนั้น)
  const backLocked = isTableBill ? isPending || beamPaid : hasPendingOrder;
  const backLockedRef = useRef(backLocked);
  // layout effect: ค่าต้องทันก่อนผู้ใช้กดปุ่มในกล่องยืนยัน
  useLayoutEffect(() => {
    backLockedRef.current = backLocked;
  }, [backLocked]);
  const { confirm: confirmBack, confirmDialog: backDialog } = useConfirm();
  async function handleBack() {
    if (isTableBill && method !== "cash") {
      const ok = await confirmBack({
        title: "กลับไปบิลโต๊ะ?",
        message: "ถ้าลูกค้าสแกนจ่ายแล้ว อย่าเพิ่งกลับ ให้รอยืนยันยอดก่อน กลับไปแล้ว QR นี้จะใช้ไม่ได้",
        confirmLabel: "ยังไม่ได้จ่าย กลับไปบิลโต๊ะ",
        cancelLabel: "อยู่หน้านี้ต่อ",
      });
      if (!ok || backLockedRef.current) return;
    }
    onBack();
  }
  const backLabel = isTableBill ? "← กลับไปบิลโต๊ะ" : "← กลับ";

  let promptPayPayload: string | null = null;
  if (method === "qr_promptpay" && promptpayId && cart.total > 0) {
    try {
      promptPayPayload = buildPromptPayPayload({ recipientId: promptpayId, amount: cart.total });
    } catch {
      promptPayPayload = null;
    }
  }

  useEffect(() => {
    if (method !== "truemoney" || !trueMoneyEnabled || !(cart.total > 0)) {
      return;
    }
    let cancelled = false;
    setTrueMoneyLoading(true);
    setTrueMoneyError(null);
    setTrueMoneyPayload(null);
    void prepareTrueMoneyQrAction(cart.total).then((res) => {
      if (cancelled) return;
      setTrueMoneyLoading(false);
      if (res.error || !res.payload) {
        setTrueMoneyError(res.error ?? "สร้าง TrueMoney QR ไม่สำเร็จ");
        setTrueMoneyPayload(null);
        return;
      }
      setTrueMoneyPayload(res.payload);
    });
    return () => {
      cancelled = true;
    };
  }, [method, trueMoneyEnabled, cart.total]);

  // ส่ง QR + ยอดไปจอลูกค้าอัตโนมัติเมื่อพร้อม
  useEffect(() => {
    if (method !== "truemoney" || !trueMoneyPayload || !customerDisplayEnabled) return;
    onShowPromptPayOnCustomerDisplay({
      method: "truemoney",
      amount: cart.total,
      promptPayPayload: trueMoneyPayload,
    });
    setCustomerDisplayNotice("ส่ง QR ไปจอลูกค้าแล้ว");
  }, [method, trueMoneyPayload, customerDisplayEnabled, cart.total, onShowPromptPayOnCustomerDisplay]);

  // ตะกร้าล่าสุดสำหรับตรวจกับเมนูฝั่ง server ก่อนออก QR Beam (ไม่ใส่ใน deps — QR ผูกกับยอด/ครั้งที่ลอง)
  const beamCartRef = useRef(cart);
  useEffect(() => {
    beamCartRef.current = cart;
  }, [cart]);

  // Beam: one QR (charge) per method/amount/attempt; abandoning it cancels the charge row
  // so a payment that still lands shows up as LATE_PAID instead of silently closing a bill.
  useEffect(() => {
    if (!beamKey) return;
    const amount = Number(beamKey.split("|")[0]);
    let cancelled = false;
    let createdId: string | null = null;
    void prepareBeamQrAction(amount, createTicketId(), beamCartRef.current).then((res) => {
      if (cancelled) {
        if (res.qr) void cancelBeamQrAction(res.qr.gatewayPaymentId);
        return;
      }
      if (res.error || !res.qr) {
        setBeamResult({ key: beamKey, qr: null, error: res.error ?? "สร้าง QR Beam ไม่สำเร็จ" });
        return;
      }
      createdId = res.qr.gatewayPaymentId;
      setBeamResult({
        key: beamKey,
        error: null,
        qr: {
          gatewayPaymentId: res.qr.gatewayPaymentId,
          status: res.qr.status,
          qrPayload: res.qr.qrPayload,
          qrImageBase64: res.qr.qrImageBase64,
        },
      });
    });
    return () => {
      cancelled = true;
      // No-op on the server once the charge is PAID.
      if (createdId) void cancelBeamQrAction(createdId);
    };
  }, [beamKey]);

  const beamPollId = beamQr && BEAM_OPEN_STATUSES.has(beamQr.status) ? beamQr.gatewayPaymentId : null;
  useEffect(() => {
    if (!beamPollId) return;
    let stopped = false;
    const timer = window.setInterval(() => {
      void getBeamPaymentStatusAction(beamPollId).then((res) => {
        if (stopped || !res.status) return;
        setBeamResult((current) =>
          current?.qr && current.qr.gatewayPaymentId === beamPollId
            ? { ...current, qr: { ...current.qr, status: res.status as string } }
            : current,
        );
      });
    }, 3000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [beamPollId]);

  // Paid on Beam → close the bill without waiting for the cashier to press anything.
  useEffect(() => {
    if (method !== "beam" || !beamQr || beamQr.status !== "PAID" || isPending) return;
    if (beamAutoConfirmedRef.current === beamQr.gatewayPaymentId) return;
    beamAutoConfirmedRef.current = beamQr.gatewayPaymentId;
    onConfirm("beam", undefined, { beamGatewayPaymentId: beamQr.gatewayPaymentId });
  }, [method, beamQr, isPending, onConfirm]);

  const beamQrPayload = method === "beam" ? beamQr?.qrPayload ?? null : null;
  useEffect(() => {
    if (!beamQrPayload || !customerDisplayEnabled) return;
    onShowPromptPayOnCustomerDisplay({
      method: "qr_promptpay",
      amount: cart.total,
      promptPayPayload: beamQrPayload,
    });
  }, [beamQrPayload, customerDisplayEnabled, cart.total, onShowPromptPayOnCustomerDisplay]);

  const methodOptions: PayMethodChoice[] = [
    "cash",
    ...(hidePromptPayQr && beamEnabled ? [] : (["qr_promptpay"] as const)),
    ...(trueMoneyEnabled ? (["truemoney"] as const) : []),
    ...(beamEnabled ? (["beam"] as const) : []),
    ...(cart.deliveryGp ? (["delivery_app"] as const) : []),
  ];

  // ใช้แพ็กทั้งบิล ยอด ฿0 — ไม่มีการรับเงิน server ปิดบิลด้วย RPC เฉพาะ (ไม่บันทึกยอดขาย/เงินสด)
  if (zeroTotalPass) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 border-b border-gray-100 px-4 py-3">
          <button
            onClick={() => void handleBack()}
            disabled={backLocked}
            className="min-h-12 rounded-lg border border-gray-200 px-3 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40"
          >
            {backLabel}
          </button>
          <h2 className="text-lg font-bold text-gray-900">ยืนยันใช้แพ็ก</h2>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-4xl" aria-hidden="true">🎟️</p>
          <p className="text-lg font-semibold text-gray-900">ใช้แพ็กล่วงหน้าทั้งบิล — ไม่มียอดชำระ</p>
          <p className="text-sm text-gray-600">กดยืนยันเพื่อตัดสิทธิ์จากแพ็กของลูกค้าและส่งออเดอร์</p>
          {error && <p className="alert-danger w-full text-sm" role="alert">{error}</p>}
          <button
            type="button"
            disabled={isPending}
            onClick={() => onConfirm("cash", 0)}
            className="min-h-14 w-full max-w-sm rounded-xl bg-violet-600 text-base font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
          >
            {isPending ? "กำลังบันทึก…" : "ยืนยันใช้แพ็ก"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100">
        <button
          onClick={() => void handleBack()}
          disabled={backLocked}
          title={backLocked ? "สร้างออร์เดอร์แล้ว กรุณาชำระเงินให้จบก่อน" : undefined}
          className="min-h-11 px-3 text-gray-600 hover:text-gray-900 text-sm disabled:cursor-not-allowed disabled:opacity-40"
        >
          {backLabel}
        </button>
        <span className="text-sm font-semibold text-gray-800">ชำระเงิน</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="bg-gray-50 rounded-lg p-3 text-center">
          <p className="text-xs text-gray-500">ยอดที่ต้องชำระ</p>
          <p className="text-2xl font-bold text-gray-900 tabular-nums mt-1">
            {priceStr(cart.total)}
          </p>
          {cart.deliveryGp && (
            <p className="mt-1 text-xs text-gray-600 tabular-nums">
              {priceStr(cart.subtotal)} − {cart.discountNote} {priceStr(cart.discount)}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-gray-600">วิธีชำระ</p>
          <div
            className={`grid gap-2 ${
              methodOptions.length > 3 ? "grid-cols-2 sm:grid-cols-4" : methodOptions.length > 2 ? "grid-cols-3" : "grid-cols-2"
            }`}
          >
            {methodOptions.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMethod(m);
                  setPaymentSubmitted(false);
                  setQrPaymentVerified(false);
                  setCustomerDisplayNotice(null);
                }}
                className={`min-h-11 py-2.5 text-xs font-medium rounded-lg border transition-colors ${
                  method === m
                    ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary)] text-[var(--tenant-on-primary)]"
                    : "border-gray-300 text-gray-700 hover:border-gray-500"
                }`}
              >
                {m === "cash" ? (cart.deliveryGp ? "ไรเดอร์จ่ายสด" : "เงินสด") : m === "delivery_app" ? `${cart.deliveryGp?.name} โอนให้ร้าน` : m === "qr_promptpay" ? "QR พร้อมเพย์" : m === "beam" ? "Beam QR" : "TrueMoney"}
              </button>
            ))}
          </div>
        </div>

        {method === "delivery_app" && (
          <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
            ปิดบิลโดยไม่รับเงินตอนนี้ — {cart.deliveryGp?.name} จะโอน {priceStr(cart.total)} ให้ร้านทีหลัง ยอดนี้ไม่เข้าลิ้นชักเงินสด
          </p>
        )}

        {method === "cash" && (
          <div className="space-y-1.5">
            {cashSessionRequired && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                ต้องเปิดรอบเงินสดก่อนรับเงินสด
              </p>
            )}
            <label className="block text-xs font-semibold text-gray-600">รับเงินมา (บาท)</label>
            <input
              type="number"
              value={received}
              onChange={(e) => {
                setReceived(e.target.value);
                setReceivedIsExact(false);
              }}
              min={cart.total}
              step="1"
              placeholder={String(cart.total)}
              className="w-full px-3 py-2 text-lg font-mono border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-gray-400 tabular-nums"
              autoFocus
            />
            {change !== null && change >= 0 && (
              <p className="text-sm font-semibold text-green-700 text-center">
                {changeStr(receivedNum, cart.total)}
              </p>
            )}
            {riderHint && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800" role="status">
                {riderHint}
              </p>
            )}
            {riderRounding !== 0 && (
              <p className="text-sm font-semibold text-sky-900 text-center" role="status">
                รับเงินจริง {priceStr(receivedNum)} {riderRounding > 0 ? "เกิน" : "ขาด"}เศษ {priceStr(Math.abs(riderRounding))} · ไม่ต้องทอน
              </p>
            )}
            {shortfall !== null && (
              <p className="text-sm font-semibold text-red-600 text-center" role="status">
                รับเงินไม่พอ ขาด {priceStr(shortfall)}
              </p>
            )}
            <div className="grid grid-cols-4 gap-1.5 pt-1">
              {CASH_NOTES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setReceived((current) => addCashNote(receivedIsExact ? "" : current, preset));
                    setReceivedIsExact(false);
                  }}
                  aria-label={`รับธนบัตร ${preset} บาทเพิ่ม 1 ใบ`}
                  className="min-h-11 py-2 px-2 text-xs border border-gray-200 rounded hover:bg-gray-50"
                >
                  +฿{preset}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setReceived(String(cart.total));
                  setReceivedIsExact(true);
                }}
                className="min-h-11 py-2 px-2 text-xs border border-blue-200 text-blue-600 rounded hover:bg-blue-50"
              >
                พอดี
              </button>
              <button
                type="button"
                onClick={() => {
                  setReceived("");
                  setReceivedIsExact(false);
                }}
                disabled={received === ""}
                className="min-h-11 py-2 px-2 text-xs border border-gray-200 text-gray-600 rounded hover:bg-gray-50 disabled:opacity-40"
              >
                ล้าง
              </button>
            </div>
          </div>
        )}

        {method === "qr_promptpay" && (
          <div className="flex flex-col items-center gap-2 py-4">
            {promptPayPayload ? (
              <>
                <QrCode value={promptPayPayload} size={200} />
                <p className="text-sm font-semibold text-gray-700">ให้ลูกค้าสแกนเพื่อชำระ {priceStr(cart.total)}</p>
                <p className="text-xs text-gray-400">PromptPay จาก ตั้งค่า › เครื่องพิมพ์: {promptpayId}</p>
                <button
                  type="button"
                  onClick={() => {
                    onShowPromptPayOnCustomerDisplay({
                      method: "qr_promptpay",
                      amount: cart.total,
                      promptPayPayload,
                    });
                    setCustomerDisplayNotice("ส่ง QR ล็อกยอดไปจอลูกค้าแล้ว");
                  }}
                  disabled={!customerDisplayEnabled}
                  title={
                    customerDisplayEnabled
                      ? undefined
                      : customerDisplayUnavailableMessage ?? "แพ็กเกจนี้ยังไม่รองรับจอลูกค้า"
                  }
                  className="min-h-11 w-full rounded-lg border border-[var(--tenant-primary)] bg-[var(--tenant-primary-soft)] px-3 text-sm font-semibold text-[var(--tenant-primary-strong)] transition-colors hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  แสดง QR บนจอลูกค้า
                </button>
                {customerDisplayNotice ? (
                  <p className="text-xs font-semibold text-green-700" role="status">
                    {customerDisplayNotice}
                  </p>
                ) : null}
                {!customerDisplayEnabled && customerDisplayUnavailableMessage ? (
                  <p className="text-xs text-amber-700">{customerDisplayUnavailableMessage}</p>
                ) : null}
                <label className="mt-2 flex min-h-11 items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 text-xs font-semibold text-green-700">
                  <input
                    type="checkbox"
                    checked={qrPaymentVerified}
                    onChange={(event) => setQrPaymentVerified(event.target.checked)}
                  />
                  ยืนยันว่าได้รับเงิน QR แล้ว
                </label>
              </>
            ) : (
              <div className="w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-4 text-center text-xs text-amber-700">
                ยังไม่ได้ตั้งค่าเลข PromptPay ของร้าน — ไปที่ ตั้งค่า › เครื่องพิมพ์ เพื่อเพิ่มเลขพร้อมเพย์
              </div>
            )}
          </div>
        )}

        {method === "truemoney" && (
          <div className="flex flex-col items-center gap-2 py-4">
            {trueMoneyLoading ? (
              <p className="text-xs text-gray-500">กำลังสร้าง TrueMoney QR ล็อกยอด...</p>
            ) : trueMoneyPayload ? (
              <>
                <QrCode value={trueMoneyPayload} size={200} />
                <p className="text-sm font-semibold text-gray-700">
                  ให้ลูกค้าสแกนชำระ {priceStr(cart.total)}
                </p>
                <p className="text-xs text-amber-700 text-center">
                  โหมดยืนยันด้วยพนักงาน — ตรวจสลิปโอนก่อนกดยืนยัน
                </p>
                {customerDisplayEnabled ? (
                  <p className="text-xs text-gray-400 text-center">
                    {customerDisplayNotice ?? "กำลังส่ง QR ไปจอลูกค้า…"}
                  </p>
                ) : customerDisplayUnavailableMessage ? (
                  <p className="text-xs text-gray-400 text-center">{customerDisplayUnavailableMessage}</p>
                ) : null}
                <label className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 text-xs font-semibold text-green-700">
                  <input
                    type="checkbox"
                    checked={qrPaymentVerified}
                    onChange={(event) => setQrPaymentVerified(event.target.checked)}
                  />
                  ยืนยันว่าตรวจสลิปแล้ว ได้รับเงินครบ
                </label>
              </>
            ) : (
              <div className="w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-4 text-center text-xs text-amber-700">
                {trueMoneyError ??
                  "ยังไม่ได้ตั้งค่า TrueMoney Shop QR — ไปที่ ตั้งค่า › ชำระเงินลูกค้า"}
              </div>
            )}
          </div>
        )}

        {method === "beam" && (
          <div className="flex flex-col items-center gap-2 py-4">
            {beamLoading ? (
              <p className="text-xs text-gray-500">กำลังสร้าง QR ผ่าน Beam...</p>
            ) : beamQr && (BEAM_OPEN_STATUSES.has(beamQr.status) || beamQr.status === "PAID") ? (
              <>
                {beamQr.qrPayload ? (
                  <QrCode value={beamQr.qrPayload} size={200} />
                ) : beamQr.qrImageBase64 ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`data:image/png;base64,${beamQr.qrImageBase64}`}
                    alt="QR ชำระเงินผ่าน Beam"
                    width={200}
                    height={200}
                    className="h-[200px] w-[200px]"
                  />
                ) : null}
                <p className="text-sm font-semibold text-gray-700">
                  ให้ลูกค้าสแกนชำระ {priceStr(cart.total)}
                </p>
                {beamPaid ? (
                  <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-700" role="status">
                    Beam ยืนยันรับเงินแล้ว — กำลังปิดบิล
                  </p>
                ) : (
                  <p className="text-xs text-gray-500 text-center" role="status">
                    รอ Beam ยืนยันการชำระ… ระบบจะปิดบิลให้อัตโนมัติ ไม่ต้องตรวจสลิป
                  </p>
                )}
                {customerDisplayEnabled && beamQr.qrPayload ? (
                  <p className="text-xs text-gray-400 text-center">แสดง QR บนจอลูกค้าแล้ว</p>
                ) : null}
              </>
            ) : (
              <div className="w-full space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-4 text-center text-xs text-amber-700">
                <p>
                  {beamError ??
                    (beamQr?.status === "EXPIRED"
                      ? "QR หมดอายุแล้ว"
                      : beamQr?.status === "FAILED"
                        ? "Beam แจ้งว่าชำระไม่สำเร็จ"
                        : beamQr
                          ? "QR นี้ใช้ต่อไม่ได้"
                          : "ยังไม่ได้ตั้งค่า Beam — ไปที่ ตั้งค่า › ชำระเงินลูกค้า")}
                </p>
                {beamEnabled ? (
                  <button
                    type="button"
                    onClick={() => setBeamAttempt((n) => n + 1)}
                    className="min-h-11 rounded-lg border border-amber-300 bg-white px-3 font-semibold text-amber-800"
                  >
                    สร้าง QR ใหม่
                  </button>
                ) : null}
              </div>
            )}
          </div>
        )}

        {error && (
          <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1.5">
            {error}
          </p>
        )}
        {hasPendingOrder && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
            {isTableBill
              ? "รวมบิลทั้งโต๊ะแล้ว ถ้าลูกค้าขอเพิ่มหรือแก้รายการ กด “กลับไปบิลโต๊ะ” ได้ บิลจะไม่หาย"
              : "สร้างออร์เดอร์แล้ว หากชำระเงินไม่สำเร็จให้ลองยืนยันอีกครั้ง ห้ามกลับไปแก้ตะกร้าระหว่างรอปิดบิล"}
          </p>
        )}
        {backDialog}
      </div>

      <div className="p-4 border-t border-gray-100">
        <Button
          variant="primary"
          loading={isPending}
          loadingText={paymentSubmitted || beamPaid ? "กำลังชำระเงิน..." : "กำลังเตรียมบิล..."}
          disabled={
            !cashReady ||
            !qrReady ||
            !trueMoneyReady ||
            !beamReady ||
            (method === "qr_promptpay" && !promptPayPayload) ||
            (method === "truemoney" && !trueMoneyPayload)
          }
          onClick={() => {
            setPaymentSubmitted(true);
            onConfirm(
              method,
              method === "cash" ? receivedNum : undefined,
              {
                qrPaymentVerified:
                  method === "qr_promptpay" || method === "truemoney"
                    ? qrPaymentVerified
                    : undefined,
                beamGatewayPaymentId: method === "beam" ? beamQr?.gatewayPaymentId : undefined,
              },
            );
          }}
          className="w-full disabled:opacity-40"
        >
          ยืนยันการชำระ
        </Button>
      </div>
    </div>
  );
}

// ─── Receipt Panel ────────────────────────────────────────────────

/**
 * Cross-tab guard so one order's receipt isn't auto-printed twice when the POS
 * is open in multiple tabs/windows on the same device (localStorage is shared).
 * Returns true only for the tab that wins the claim.
 */
/** เวลาที่ใช้ขึ้นคำเตือนเมื่อ QR รับแต้มช้า — ไม่ปลดล็อกการพิมพ์จนกว่าจะรู้ผล */
const AUTO_PRINT_CLAIM_WAIT_MS = 4000;
/** Receipt screen returns to a fresh order by itself when nobody touches it. */
const AUTO_NEW_ORDER_SECONDS = 10;

function claimReceiptAutoPrint(orderNumber: string): boolean {
  if (typeof window === "undefined") return true;
  try {
    const key = `pos-autoprint:${orderNumber}`;
    const now = Date.now();
    const prev = localStorage.getItem(key);
    if (prev && now - Number(prev) < 5 * 60_000) return false;
    localStorage.setItem(key, String(now));
    return true;
  } catch {
    return true;
  }
}

function ReceiptPanel({
  order,
  receiptSettings,
  storeName,
  printers,
  preferredPrinterId,
  printerLoadError,
  onNewOrder,
}: {
  order: ReceiptOrder;
  receiptSettings: ReceiptSettings | null;
  storeName: string;
  printers: Printer[];
  preferredPrinterId: string | null;
  printerLoadError: string | null;
  onNewOrder: () => void;
}) {
  const [isPrinting, setIsPrinting] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);
  const autoPrintedRef = useRef(false);
  const [autoNewOrderCancelled, setAutoNewOrderCancelled] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(AUTO_NEW_ORDER_SECONDS);
  const onNewOrderRef = useRef(onNewOrder);
  useEffect(() => {
    onNewOrderRef.current = onNewOrder;
  }, [onNewOrder]);

  async function handlePrint() {
    setPrintError(null);
    setPrintNotice(null);
    // The countdown restarts in full once this print finishes.
    setSecondsLeft(AUTO_NEW_ORDER_SECONDS);
    if (order.loyaltyClaimPending) {
      setPrintError("กำลังรอ QR รับแต้มจากระบบ กรุณารอสักครู่");
      return;
    }
    if (order.loyaltyClaimError) {
      setPrintError(`QR รับแต้มไม่พร้อม: ${order.loyaltyClaimError} กรุณาพิมพ์ซ้ำจากประวัติบิล`);
      return;
    }
    setIsPrinting(true);
    try {
      const settings: ReceiptSettings = receiptSettings ?? {
        id: "",
        storeId: "",
        organizationId: "",
        storeName,
        showTaxId: false,
        showQrPayment: false,
        autoPrintReceipt: false,
        autoPrintStationTickets: false,
        paperWidth: "80mm",
        printCopies: 1,
        showVatBreakdown: false,
        vatRate: 7,
        updatedAt: new Date().toISOString(),
      };
      const receiptData = {
        storeName: settings.storeName,
        address: settings.address,
        phone: settings.phone,
        taxId: settings.taxId,
        showTaxId: settings.showTaxId,
        orderNumber: order.orderNumber,
        billLabel: order.billLabel,
        items: order.items.map((item) => ({
          name: item.productName,
          variantName: item.variant?.name,
          modifierNames: item.modifiers?.map(modifierDetail) ?? [],
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          discount: item.discount,
          discountType: item.discountType,
          discountValue: item.discountValue,
          discountNote: item.discountNote,
          note: item.note,
        })),
        subtotal: order.subtotal,
        discount: order.discount,
        discountNote: order.discountNote,
        total: order.total,
        payments: [{
          method: order.method,
          amount: order.total,
          receivedAmount: order.receivedAmount,
          changeAmount: order.changeAmount,
        }],
        paymentStatus: "paid" as const,
        loyaltyPointsEarned: order.loyaltyPointsEarned,
        loyaltyPointsBalance: order.loyaltyPointsBalance,
        missionProgress: order.missionProgress,
        // QR รับแต้ม — มีเฉพาะบิลที่ยังไม่ผูกลูกค้า
        loyaltyClaim: order.loyaltyClaim,
        vatRate: settings.showVatBreakdown && settings.vatRate > 0 ? settings.vatRate : undefined,
        footerText: settings.footerText,
        headerText: settings.headerText,
        showQrPayment: false,
        promptpayId: settings.promptpayId,
        // รูปที่ร้านอัปโหลดไว้ (โลโก้หัวใบ / QR ท้ายใบ) ต้องส่งไปกับข้อมูลใบเสร็จด้วย
        // ไม่งั้น renderer ไม่มีอะไรให้วาด — ใบเสร็จจาก POS จึงออกมาไม่มีรูปทั้งที่ตั้งค่าไว้แล้ว
        logoUrl: settings.logoUrl,
        footerImageUrl: settings.footerImageUrl,
        footerImageLabel: settings.footerImageLabel,
        hideFooterImageWithSystemQr: settings.hideFooterImageWithSystemQr,
        paperWidth: settings.paperWidth,
        printCopies: settings.printCopies,
        printedAt: new Date().toISOString(),
      };
      const result = await printReceiptWithFallback({
        printers,
        preferredPrinterId,
        escpos: {
          storeName: receiptData.storeName,
          address: receiptData.address,
          phone: receiptData.phone,
          headerText: receiptData.headerText,
          orderNumber: receiptData.orderNumber,
          billLabel: receiptData.billLabel,
          items: receiptData.items.map((it) => ({
            name: it.name,
            variantName: it.variantName,
            modifierNames: it.modifierNames,
            quantity: it.quantity,
            totalPrice: it.totalPrice,
            discount: it.discount,
            discountNote: it.discountNote,
          })),
          subtotal: receiptData.subtotal,
          discount: receiptData.discount,
          discountNote: receiptData.discountNote,
          total: receiptData.total,
          payments: receiptData.payments,
          loyaltyPointsEarned: receiptData.loyaltyPointsEarned,
          loyaltyPointsBalance: receiptData.loyaltyPointsBalance,
          missionProgress: receiptData.missionProgress,
          footerText: receiptData.footerText,
          paperWidth: receiptData.paperWidth,
          printedAt: receiptData.printedAt,
        },
        browser: receiptData,
      });
      setPrintNotice(printSuccessMessage("พิมพ์ใบเสร็จแล้ว", result, printerLoadError));
    } catch (err) {
      setPrintError(describePrintError(err, "พิมพ์ไม่สำเร็จ"));
    } finally {
      setIsPrinting(false);
    }
  }

  // QR รับแต้มถูกขอจาก server แบบไม่บล็อกหลังจ่ายเงิน ถ้าพิมพ์ทันทีใบเสร็จจะออกมา
  // "ไม่มี QR" ทั้งที่ข้อความชวนสแกนพิมพ์ไปแล้ว จึงรอผล QR ก่อนเสมอ
  // เมื่อเกินเวลานี้จะแจ้งสถานะให้แคชเชียร์ทราบ แต่ยังไม่ปล่อยใบเสร็จที่ข้อมูลไม่ครบ
  const [claimWaitElapsed, setClaimWaitElapsed] = useState(false);
  useEffect(() => {
    if (!order.loyaltyClaimPending) return;
    const timer = setTimeout(() => setClaimWaitElapsed(true), AUTO_PRINT_CLAIM_WAIT_MS);
    return () => clearTimeout(timer);
  }, [order.loyaltyClaimPending]);

  // Auto-print the receipt once when the store has it enabled (fires on the
  // payment-success receipt screen). The ref guards against a double print.
  useEffect(() => {
    if (!receiptSettings?.autoPrintReceipt || autoPrintedRef.current) return;
    if (order.loyaltyClaimPending) return;
    if (order.loyaltyClaimError) return;
    autoPrintedRef.current = true;
    // Only auto-print if another tab/window on this device hasn't already.
    // handlePrint is fire-and-forget async — its setState runs off-cycle.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (claimReceiptAutoPrint(order.orderNumber)) void handlePrint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.loyaltyClaimPending, order.loyaltyClaimError, claimWaitElapsed]);

  // Countdown to a fresh order. Paused while a print is running or the auto-print
  // is still waiting for the loyalty QR (leaving early would skip that print);
  // stopped for good when there is an error the cashier must read, or on request.
  // Each resume starts a full AUTO_NEW_ORDER_SECONDS again.
  const autoNewOrderPaused =
    isPrinting || (Boolean(receiptSettings?.autoPrintReceipt) && Boolean(order.loyaltyClaimPending));
  const autoNewOrderStopped =
    autoNewOrderCancelled || Boolean(printError) || Boolean(order.loyaltyClaimError);
  const autoNewOrderRunning = !autoNewOrderPaused && !autoNewOrderStopped;
  useEffect(() => {
    if (!autoNewOrderRunning) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const left = AUTO_NEW_ORDER_SECONDS - Math.floor((Date.now() - startedAt) / 1000);
      if (left <= 0) {
        window.clearInterval(timer);
        onNewOrderRef.current();
        return;
      }
      setSecondsLeft(left);
    }, 250);
    return () => window.clearInterval(timer);
  }, [autoNewOrderRunning]);

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-gray-100 text-center">
        <span className="text-sm font-semibold text-green-700">ชำระเงินสำเร็จ</span>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <div className="text-center">
          <p className="text-xs text-gray-400">เลขออร์เดอร์</p>
          <p className="text-lg font-mono font-bold text-gray-900">{order.orderNumber}</p>
          {order.billLabel && (
            <span className="mt-1 inline-block rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
              {order.billLabel}
            </span>
          )}
        </div>
        <ul className="divide-y divide-gray-50 text-sm">
          {order.items.map((item) => (
            <li key={item.key} className="py-2">
              <div className="flex justify-between gap-2">
                <span className="text-gray-700">
                  {item.productName}
                  {item.variant && <span className="text-gray-400"> ({item.variant.name})</span>}
                  <span className="ml-1 text-gray-400">×{item.quantity}</span>
                </span>
                <span className="tabular-nums shrink-0">{priceStr(item.totalPrice)}</span>
              </div>
              {item.modifiers.length > 0 && (
                <div className="mt-1 space-y-0.5">
                  {item.modifiers.map((modifier) => (
                    <p key={`${item.key}-receipt-${modifier.modifierGroupId}-${modifier.option.id}`} className="text-xs text-gray-500">
                      + {modifierDetail(modifier)}
                    </p>
                  ))}
                </div>
              )}
              {item.note && (
                <p className="mt-1 text-xs text-amber-700">หมายเหตุ: {item.note}</p>
              )}
              {(item.discount ?? 0) > 0 && (
                <p className="mt-1 text-xs text-teal-700">
                  ส่วนลดรายการ -{priceStr(item.discount ?? 0)}
                  {item.discountNote ? ` · ${item.discountNote}` : ""}
                </p>
              )}
            </li>
          ))}
        </ul>
        <div className="pt-2 border-t border-gray-100 flex justify-between font-semibold">
          <span>รวม</span>
          <span className="tabular-nums">{priceStr(order.total)}</span>
        </div>
        {order.method === "cash" && order.receivedAmount !== undefined && (
          <p className="text-sm text-gray-600 font-medium text-center">
            รับเงิน {priceStr(order.receivedAmount)}
          </p>
        )}
        {order.changeAmount !== undefined && order.changeAmount >= 0 && (
          <p className="text-sm text-green-700 font-medium text-center">
            เงินทอน {priceStr(order.changeAmount)}
          </p>
        )}
        {(order.loyaltyPointsEarned ?? 0) > 0 && (
          <p className="text-sm text-teal-700 font-medium text-center">
            ได้รับแต้ม +{formatPoints(order.loyaltyPointsEarned)}
            {order.loyaltyPointsBalance !== undefined
              ? ` · แต้มคงเหลือ ${formatPoints(order.loyaltyPointsBalance)}`
              : ""}
          </p>
        )}
        {printError && (
          <p className="text-xs text-red-600 text-center">{printError}</p>
        )}
        {order.loyaltyClaimError && !printError && (
          <p role="alert" className="text-xs font-medium text-red-600 text-center">
            QR รับแต้มไม่พร้อม: {order.loyaltyClaimError} กรุณาพิมพ์ซ้ำจากประวัติบิล
          </p>
        )}
        {order.loyaltyClaimPending && claimWaitElapsed && !printError && (
          <p role="status" className="text-xs font-medium text-amber-700 text-center">
            กำลังรอ QR รับแต้มจากระบบ ใบเสร็จจะพิมพ์เมื่อ QR พร้อม
          </p>
        )}
        {printNotice && (
          <p className="text-xs text-amber-700 text-center">{printNotice}</p>
        )}
      </div>
      <div className="p-4 border-t border-gray-100 space-y-2">
        <button
          type="button"
          onClick={handlePrint}
          disabled={isPrinting || order.loyaltyClaimPending || Boolean(order.loyaltyClaimError)}
          className="w-full min-h-11 py-2.5 text-sm font-semibold text-gray-900 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50"
        >
          {isPrinting ? "กำลังพิมพ์..." : "พิมพ์ใบเสร็จ"}
        </button>
        <button
          type="button"
          onClick={onNewOrder}
          className="btn-primary w-full"
        >
          {autoNewOrderRunning ? `ออร์เดอร์ใหม่ (${secondsLeft})` : "ออร์เดอร์ใหม่"}
        </button>
        {autoNewOrderRunning ? (
          <p className="text-center text-xs text-gray-500" role="status" aria-live="polite">
            เริ่มออร์เดอร์ใหม่อัตโนมัติใน {secondsLeft} วินาที ·{" "}
            <button
              type="button"
              onClick={() => setAutoNewOrderCancelled(true)}
              className="min-h-11 font-semibold text-gray-700 underline"
            >
              อยู่หน้านี้ต่อ
            </button>
          </p>
        ) : null}
      </div>
    </div>
  );
}

// ─── Main POS Terminal ────────────────────────────────────────────

export function PosTerminal({
  storeId,
  storeName,
  categories,
  products,
  receiptSettings,
  exitHref,
  cashSession,
  cashSalesPreview,
  cashMovementPreview,
  currency,
  canDiscount,
  requireTicketDeleteReason = false,
  requireDiscountReason = false,
  canRecordCashflow,
  storeTimezone,
  printers,
  printerLoadError,
  couponEnabled,
  couponUnavailableMessage,
  loyaltyEnabled,
  loyaltyUnavailableMessage,
  memberCodeEnabled = false,
  passSaleProducts = [],
  passGraceMode = false,
  customerDisplayEnabled,
  customerDisplayUnavailableMessage,
  trueMoneyEnabled = false,
  beamEnabled = false,
  hidePromptPayQr = false,
  deliveryApps = [],
  stationPrinters = [],
  onlineOrdersEnabled = false,
}: Props) {
  const [cart, setCart] = useState<Cart>(() => emptyCart(storeId));
  const [discountDraft, setDiscountDraft] = useState<DiscountDraft>(EMPTY_DISCOUNT_DRAFT);
  const [discountFormOpen, setDiscountFormOpen] = useState(false);
  const [itemDiscountResetKey, setItemDiscountResetKey] = useState(0);
  const [phase, setPhase] = useState<Phase>("ordering");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    categories[0]?.id ?? null,
  );
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  // Deep link /pos?tableBill=<id> → เปิดบิลโต๊ะนั้นทันที
  const searchParams = useSearchParams();
  const initialTableBillId = searchParams.get("tableBill");
  const [showTableBill, setShowTableBill] = useState(() => Boolean(initialTableBillId));
  const [billTableId, setBillTableId] = useState<string | null>(() => initialTableBillId);
  /** เลขโต๊ะของ billTableId (รู้เมื่อมาจากหน้าเปิดโต๊ะ — deep link ไม่รู้) */
  const [billTableNumber, setBillTableNumber] = useState<string | null>(null);
  const [showTableOpen, setShowTableOpen] = useState(false);
  const [initialOpenTableId,setInitialOpenTableId]=useState<string|null>(null);
  const [quickPrintTable,setQuickPrintTable]=useState<{id:string;label:string}|null>(null);
  // ตั๋วออนไลน์ (R1): deep link /pos?online=<id> = เปิดตั๋วนั้นทันที (มาจากกดรับ/กดแจ้งเตือน)
  const onlineParam = searchParams.get("online");
  const [onlineFocusId, setOnlineFocusId] = useState<string | null>(() => (onlineOrdersEnabled ? onlineParam : null));
  const [lastOnlineParam, setLastOnlineParam] = useState(onlineParam);
  if (onlineParam !== lastOnlineParam) {
    // ค่าใน URL เปลี่ยนระหว่างอยู่หน้า POS (กดแจ้งเตือนซ้ำ) — ปรับ state ระหว่าง render ตามแบบที่ React แนะนำ
    setLastOnlineParam(onlineParam);
    if (onlineOrdersEnabled && onlineParam) setOnlineFocusId(onlineParam);
  }
  const {
    orders: onlineOrders,
    refresh: refreshOnlineOrders,
    awaiting: onlineAwaiting,
    awaitingAt: onlineAwaitingAt,
    cashHeld: onlineCashHeld,
  } = useOnlineOrderTickets(onlineOrdersEnabled);
  // เงินสดเก็บปลายทางค้างที่คนส่ง → แถบสีเขียว (ไม่มีเสียง) · แตะดูแล้วซ่อน 10 นาที (คนส่งอาจคืนเงินตอนเลิกกะ ไม่บังจอทั้งวัน)
  const [ackCashAt, setAckCashAt] = useState<Record<string, number>>({});
  const visibleCashHeld = onlineCashHeld.filter((c) => {
    const at = ackCashAt[c.id];
    return at === undefined || onlineAwaitingAt - at > COD_CASH_ACK_SNOOZE_MS;
  });
  const openCashHeldOrder = (id: string) => {
    setAckCashAt((prev) => {
      // updater บริสุทธิ์ (ไม่อ่าน state นอก prev) · ตัดรายการที่พ้นช่วงซ่อนแล้วทิ้ง ไม่สะสมทั้งวัน
      const now = Date.now();
      const next: Record<string, number> = {};
      for (const [key, at] of Object.entries(prev)) if (now - at <= COD_CASH_ACK_SNOOZE_MS) next[key] = at;
      next[id] = now;
      return next;
    });
    setOnlineFocusId(id);
  };
  // ออเดอร์ออนไลน์รอรับที่ยังไม่มีใครแตะดู → แถบเตือน + เสียงซ้ำ (แคชเชียร์ไม่มีสิทธิ์เห็นแจ้งเตือนกลาง)
  // แตะดูแล้วปิดโดยไม่กดรับ → เงียบ 60 วิ แล้วเตือนใหม่ (กันร้านเงียบเพราะแค่เปิดดู)
  const [ackOnlineAt, setAckOnlineAt] = useState<Record<string, number>>({});
  const unackOnline = onlineAwaiting.filter((o) => {
    const at = ackOnlineAt[o.id];
    return at === undefined || onlineAwaitingAt - at > ONLINE_ACK_SNOOZE_MS;
  });
  // ในโปรแกรม StoreOS POS (Windows) โปรแกรมเล่นเสียงยาวของ JDC เอง (ออเดอร์ออนไลน์ + QR) — ที่อื่นหน้าเว็บดังเสียงเดิม
  const onlineAlertActive = onlineOrdersEnabled && unackOnline.length > 0;
  const onlineAlertMode = usePosLongAlert(onlineAlertActive);
  useRepeatingAlert(onlineAlertActive && onlineAlertMode === "web", "order", { announcement: "มีออเดอร์ออนไลน์ใหม่" });
  const openOnlineOrder = (id: string) => {
    // เก็บเฉพาะใบที่ยังรอรับ (ใบที่รับไปแล้วตัดทิ้ง ไม่สะสมทั้งวัน)
    setAckOnlineAt((prev) => {
      const next: Record<string, number> = {};
      for (const o of onlineAwaiting) if (prev[o.id] !== undefined) next[o.id] = prev[o.id];
      next[id] = Date.now();
      return next;
    });
    setOnlineFocusId(id);
  };
  const focusedOnlineOrder = onlineFocusId ? (onlineOrders.find((o) => o.id === onlineFocusId) ?? null) : null;
  /** เมนูโต๊ะ — เดิมเป็นสองปุ่มบนแถบหัว (เปิดโต๊ะ / เช็คบิลโต๊ะ) เบียดที่ปุ่มอื่น */
  const [tableMenuOpen, setTableMenuOpen] = useState(false);
  // ช่องแถบหัวของ shell รวม (อ่านจาก DOM) — null = เปิด POS เดี่ยว ต้องวาดแถบเอง
  // ใช้ useSyncExternalStore แทน setState-ใน-effect (ISSUE-20260802-002)
  const topbarHost = useSyncExternalStore(
    (onStoreChange) => {
      if (typeof document === "undefined") return () => {};
      if (document.getElementById(POS_TOPBAR_ACTIONS_ID)) {
        queueMicrotask(onStoreChange);
        return () => {};
      }
      const observer = new MutationObserver(() => {
        if (document.getElementById(POS_TOPBAR_ACTIONS_ID)) onStoreChange();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      return () => observer.disconnect();
    },
    () => (typeof document === "undefined" ? null : document.getElementById(POS_TOPBAR_ACTIONS_ID)),
    () => null,
  )

  // เปิดโต๊ะ/เช็คบิลโต๊ะ ถูกยุบไปอยู่ใน dialog "โต๊ะ / ครัว / บิล" ของ shell รวม
  // ซึ่งอยู่คนละต้นไม้กับ PosTerminal — คำสั่งจึงวิ่งมาทาง section-bus
  useEffect(() => onPosCommand((command) => {
    if (command === "open-table") {setInitialOpenTableId(null);setShowTableOpen(true);}
    if (command === "settle-table") setShowTableBill(true);
  }), []);
  useEffect(()=>onPosTableSelection((selection)=>{
    if(selection.kind==="quick-print")setQuickPrintTable({id:selection.tableId,label:""});
    else {setInitialOpenTableId(selection.tableId);setShowTableOpen(true);}
  }),[]);
  /** โต๊ะที่กำลังเพิ่มรายการเข้า (ส่งเข้าครัว) จากบิลโต๊ะ */
  const [dineInTable, setDineInTable] = useState<{ id: string; number: string } | null>(null);
  const [orderPanelOpen, setOrderPanelOpen] = useState(false);
  // จอกว้างถึง 1024 (เช่น หมุน iPad เป็นแนวนอน) = ออร์เดอร์ย้ายไปแผงขวา → ปิดลิ้นชัก
  // ไม่งั้นหมุนกลับแนวตั้งแล้วลิ้นชักเด้งขึ้นมาเองทั้งที่ไม่ได้กด
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const handleChange = (event: MediaQueryListEvent) => {
      if (event.matches) setOrderPanelOpen(false);
    };
    query.addEventListener("change", handleChange);
    return () => query.removeEventListener("change", handleChange);
  }, []);
  // ผู้ช่วย AI "กดปุ่มคิดเงิน" แทนพนักงาน — เส้นทางเดียวกับปุ่ม onCheckout เป๊ะ ๆ
  // (เปิดแผงรับชำระตัวเดิมเท่านั้น: เตรียม QR / จอลูกค้า / การยืนยัน ยังเป็นโค้ดเดิมและเป็นหน้าที่ของคน)
  useEffect(() => onPosCommand((command) => {
    if (command !== "open-checkout") return;
    setPhase("payment");
    setOrderPanelOpen(true);
  }), []);
  const [printerConnectionOpen, setPrinterConnectionOpen] = useState(false);
  const [preferredPrinterId, setPreferredPrinterId] = useState<string | null>(null);
  const [ticketPanelOpen, setTicketPanelOpen] = useState(false);
  const [billHistoryPanelOpen, setBillHistoryPanelOpen] = useState(false);
  const [customerToolsOpen, setCustomerToolsOpen] = useState(false);
  const [savedTickets, setSavedTickets] = useState<SavedOrderTicket[]>([]);
  // ออเดอร์ QR ที่เปิดอยู่ (ทุกโต๊ะ) — ใช้แสดงในตั๋วของโต๊ะ
  const [openQrOrders, setOpenQrOrders] = useState<QrOrderView[]>([]);
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [ticketDraft, setTicketDraft] = useState<TicketDraft>(EMPTY_TICKET_DRAFT);
  const [ticketMessage, setTicketMessage] = useState<string | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const { askReason, reasonDialog } = useReasonPrompt();
  // บิลที่กำลังจะแก้ช่องทางชำระ (null = ไม่ได้เปิด dialog)
  const [changePaymentOrder, setChangePaymentOrder] = useState<Order | null>(null);
  const [changePaymentError, setChangePaymentError] = useState<string | null>(null);
  const [printStatusMessage, setPrintStatusMessage] = useState<string | null>(null);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerResults, setCustomerResults] = useState<CustomerProfile[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerProfile | null>(null);
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [customerCouponMessage, setCustomerCouponMessage] = useState<string | null>(null);
  // คำค้นที่ค้นเสร็จแล้ว (ใช้ตัดสินใจโชว์ปุ่ม "สมัครด้วยเบอร์นี้" เมื่อไม่เจอ)
  const [customerSearchedQuery, setCustomerSearchedQuery] = useState<string | null>(null);
  const [registerName, setRegisterName] = useState("");
  const [customerVouchers, setCustomerVouchers] = useState<{ customerId: string; vouchers: PosRewardVoucher[] } | null>(null);
  const [customerMissions, setCustomerMissions] = useState<{ customerId: string; missions: PosMissionProgress[] } | null>(null);
  // ผลยืนยันรหัสสมาชิก 5 นาที — ผูกกับลูกค้าที่เลือกอยู่ เปลี่ยน/ล้างลูกค้าแล้วถือว่าหมดผล
  const [memberVerification, setMemberVerification] = useState<
    (PosMemberVerification & { customerId: string }) | null
  >(null);
  const [memberCodeInput, setMemberCodeInput] = useState("");
  // แพ็กของสมาชิกที่ยืนยันรหัสแล้ว (โหลดหลังยืนยัน)
  const [memberPasses, setMemberPasses] = useState<{ verificationId: string; passes: MemberPass[] } | null>(null);
  // คูปองที่ใช้ไม่ได้แล้วหลังแก้ตะกร้า — โชว์เหนือปุ่มชำระเงินจนกว่าจะใส่คูปองใหม่/ล้างบิล
  const [couponNotice, setCouponNotice] = useState<string | null>(null);
  const [couponRecalcPending, setCouponRecalcPending] = useState(false);
  const customerSearchSeqRef = useRef(0);
  const couponRecalcSeqRef = useRef(0);
  const [billHistory, setBillHistory] = useState<Order[]>([]);
  const [historyRange, setHistoryRange] = useState<BillHistoryRange>(() => createHistoryRange("today", storeTimezone));
  const [isBillHistoryPending, setIsBillHistoryPending] = useState(false);
  const [isPrintingTicket, setIsPrintingTicket] = useState(false);
  const [printingTicketId, setPrintingTicketId] = useState<string | null>(null);
  const [pendingOrder, setPendingOrder] = useState<{ orderId: string; orderNumber: string } | null>(null);
  /** โต๊ะของบิลรวมที่กำลังเก็บเงิน — มีค่า = ถอยกลับไปบิลโต๊ะได้ */
  const [pendingTable, setPendingTable] = useState<{ id: string; number: string | null } | null>(null);
  const [receipt, setReceipt] = useState<ReceiptOrder | null>(null);
  const preferredPrinterIdForPrint = printers.some((printer) => printer.id === preferredPrinterId) ? preferredPrinterId : null;
  const [isPending, startTransition] = useTransition();
  const [isTicketSyncPending, startTicketTransition] = useTransition();
  const historyRequestIdRef = useRef(0);
  const checkoutIdempotencyKeyRef = useRef<string | null>(null);
  // รหัสคำขอของการรับเงินที่คำตอบหาย — ครั้งต่อไปให้ server ตรวจบิลนั้นก่อน แม้แก้รายการ/ผูกสมาชิกไปแล้ว
  // (checkoutIdempotencyKeyRef ถูกล้างเมื่อบิลเปลี่ยน ถ้าไม่จำตัวนี้ไว้จะได้สองบิลโดยไม่มีใครเตือน)
  const paymentUncertainRef = useRef<string | null>(null);
  // บิลรวมโต๊ะที่กำลังเก็บเงิน (หลังจ่ายสำเร็จ → ปิดโต๊ะ) + คีย์ idempotency ของการรวมบิล
  const tableBillRef = useRef<{ tableId: string; orderId: string } | null>(null);
  const tableBillKeyRef = useRef<string | null>(null);
  const cartRef = useRef(cart);
  const paidDisplayCartRef = useRef<Cart | null>(null);
  const paidCustomerNameRef = useRef<string | undefined>(undefined);
  const paidCustomerRef = useRef<CustomerDisplayCustomer | null>(null);

  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  const filteredProducts = useMemo(() => {
    // โหมดเพิ่มรายการเข้าโต๊ะ (ส่งครัว) ใช้ไปป์ไลน์ QR → แสดงเฉพาะเมนูที่ขายผ่าน QR ได้
    const base = dineInTable
      ? products.filter((p) => p.isActive && p.availableForQr)
      : products.filter((p) => p.isActive && p.availableForPos);
    return selectedCategoryId ? base.filter((p) => p.categoryId === selectedCategoryId) : base;
  }, [products, selectedCategoryId, dineInTable]);
  const cartLocked = phase !== "ordering" || pendingOrder !== null;
  const tileSize = useSyncExternalStore(subscribeTileSize, getTileSnapshot, serverTileSize);
  const cartQtyByProduct = useMemo(() => {
    const qty = new Map<string, number>();
    for (const item of cart.items) {
      if (item.rewardVoucherCode) continue; // ของรางวัล ฿0 ไม่นับเป็นการกดเมนู
      qty.set(item.productId, (qty.get(item.productId) ?? 0) + item.quantity);
    }
    return qty;
  }, [cart.items]);
  const activeTicket = activeTicketId ? (savedTickets.find((ticket) => ticket.id === activeTicketId) ?? null) : null;

  // ตั๋วครัวจาก POS: สถานีของแต่ละรายการมาจากสินค้า (order_items ได้ค่าเดียวกันจาก trigger)
  const productStationById = useMemo(
    () => new Map(products.map((product) => [product.id, product.kitchenStationId])),
    [products],
  );
  const stationTicketsEnabled =
    Boolean(receiptSettings?.autoPrintStationTickets) && stationPrinters.some((station) => station.printerId);

  /** ส่งตั๋วครัวของรอบนี้เข้า Hub — ไม่บล็อกการขาย; คีย์ (ออเดอร์, สถานี) กันซ้ำกับจออื่น */
  function sendStationTickets(order: { orderId: string; orderNumber: string }, items: CartItem[], tableNumber?: string) {
    if (!stationTicketsEnabled || items.length === 0) return;
    void dispatchOrderStationTickets({
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      tableNumber,
      paperWidth: receiptSettings?.paperWidth === "58mm" ? "58mm" : "80mm",
      items: items.map((item) => ({
        name: item.productName,
        variantName: item.variant?.name || undefined,
        modifierNames: item.modifiers.map((modifier) => modifier.option.name),
        quantity: item.quantity,
        note: item.note,
        kitchenStationId: productStationById.get(item.productId),
      })),
      stations: stationPrinters,
    })
      .then((res) => {
        if (res && stationPrintNeedsAttention(res)) setTicketMessage(describeStationPrintResult(res));
      })
      .catch((e: unknown) => {
        setTicketMessage(`ส่งตั๋วครัวไม่สำเร็จ: ${e instanceof Error ? e.message : "เชื่อมต่อไม่ได้"}`);
      });
  }
  const qrByTable = useMemo(() => summarizeTableQr(openQrOrders), [openQrOrders]);
  const activeTableQr: TableQrSummary | null = activeTicket?.tableId
    ? (qrByTable.get(activeTicket.tableId) ?? { orders: [], total: 0 })
    : null;
  const utilitySheetOpen =
    ticketPanelOpen || billHistoryPanelOpen || customerToolsOpen || discountFormOpen || tableMenuOpen;
  const displayCart = useMemo(
    () => buildCouponPreviewCart(cart, appliedCoupon?.discount ?? 0),
    [cart, appliedCoupon?.discount],
  );

  const commitCart = useCallback((nextCart: Cart, options: { resetItemDiscountForms?: boolean } = {}) => {
    checkoutIdempotencyKeyRef.current = null;
    cartRef.current = nextCart;
    setCart(nextCart);
    setDiscountDraft(discountDraftFromCart(nextCart));
    // คูปองไม่ล้างทิ้งแล้ว — useEffect คำนวณใหม่ตามตะกร้า (เดิมหายเงียบ ๆ ทุกครั้งที่แก้ตะกร้า)
    if (options.resetItemDiscountForms || nextCart.items.length === 0) {
      setItemDiscountResetKey((current) => current + 1);
    }
    if (nextCart.items.length === 0) {
      setDiscountFormOpen(false);
    }
  }, []);

  function updateDiscountDraft(patch: Partial<DiscountDraft>) {
    setDiscountDraft((current) => ({ ...current, ...patch }));
  }

  function clearCurrentOrder(message = "ล้างออร์เดอร์แล้ว") {
    commitCart(emptyCart(storeId), { resetItemDiscountForms: true });
    setDiscountFormOpen(false);
    setActiveTicketId(null);
    setTicketDraft(EMPTY_TICKET_DRAFT);
    setCouponCode("");
    setAppliedCoupon(null);
    setCouponNotice(null);
    setCustomerResults([]);
    setTicketMessage(message);
  }

  function handleApplyDiscount(type: DiscountType, value: number, note?: string) {
    const nextCart =
      type === "amount"
        ? applyDiscount(cart, value, note)
        : applyOrderDiscount(cart, { type, value, note });
    commitCart(nextCart);
    setDiscountFormOpen(false);
  }

  /** แตะครั้งเดียวหักค่า GP ของแอป แตะซ้ำ = ยกเลิก */
  function handleToggleDeliveryApp(app: DeliveryApp) {
    if (cart.deliveryGp?.appId === app.id) {
      commitCart(applyDiscount(cart, 0));
      return;
    }
    if (appliedCoupon) {
      setCouponNotice(`เอาคูปอง ${appliedCoupon.code} ออกแล้ว — บิลแอปเดลิเวอรีใช้คูปองร่วมไม่ได้`);
      setAppliedCoupon(null);
      setCouponCode("");
    }
    commitCart(applyDeliveryGp(cart, app));
  }

  function handleApplyItemDiscount(key: string, type: DiscountType, value: number, note?: string) {
    commitCart(applyItemDiscount(cart, key, { type, value, note }));
  }

  function handleClearItemDiscount(key: string) {
    commitCart(removeItemDiscount(cart, key));
  }

  const persistSavedTickets = useCallback((next: SavedOrderTicket[]) => {
    if (!writeSavedTickets(storeId, next)) {
      setTicketMessage("บันทึกตั๋วในเครื่องนี้ไม่สำเร็จ กรุณาตรวจ storage ของเบราว์เซอร์");
      return false;
    }
    setSavedTickets(next);
    return true;
  }, [storeId]);

  const refreshBillHistory = useCallback((range: BillHistoryRange) => {
    const normalizedRange = normalizeHistoryRange(range, storeTimezone);
    const requestId = historyRequestIdRef.current + 1;
    historyRequestIdRef.current = requestId;
    startTransition(async () => {
      setIsBillHistoryPending(true);
      try {
        const result = normalizedRange.mode === "today"
          ? await listTodayOrdersAction()
          : await listOrdersHistoryAction({
              fromDate: normalizedRange.fromDate,
              toDate: normalizedRange.toDate,
              limit: normalizedRange.mode === "30d" ? 500 : 300,
            });
        if (historyRequestIdRef.current !== requestId) return;
        if (result.error) {
          setTicketMessage(`โหลดบิลย้อนหลังไม่สำเร็จ: ${result.error}`);
        } else {
          setHistoryRange(normalizedRange);
          setBillHistory(result.orders);
        }
      } catch (error) {
        if (historyRequestIdRef.current !== requestId) return;
        setTicketMessage(error instanceof Error ? `โหลดบิลย้อนหลังไม่สำเร็จ: ${error.message}` : "โหลดบิลย้อนหลังไม่สำเร็จ");
      } finally {
        if (historyRequestIdRef.current === requestId) {
          setIsBillHistoryPending(false);
        }
      }
    });
  }, [storeTimezone]);

  useEffect(() => {
    let cancelled = false;
    startTicketTransition(async () => {
      const result = await listSavedTicketsAction();
      if (cancelled) return;
      if (result.error) {
        setSavedTickets(readSavedTickets(storeId));
        setTicketMessage(`ใช้ตั๋วในเครื่องนี้อยู่: ${result.error}`);
        return;
      }
      persistSavedTickets(mergeServerTickets(result.tickets, readSavedTickets(storeId)));
    });
    return () => {
      cancelled = true;
    };
  }, [persistSavedTickets, storeId]);

  // ตั๋วโต๊ะ + ออเดอร์ QR: ดึงใหม่ทุก 20 วินาทีเฉพาะตอนหน้าจอมองเห็น เพื่อให้ออเดอร์ที่ลูกค้า
  // สแกนสั่งโผล่ในตั๋วของโต๊ะ และตั๋วที่เปิดจากเครื่องอื่นเข้ามาในรายการ
  const ticketSyncPendingRef = useRef(false);
  useEffect(() => {
    ticketSyncPendingRef.current = isTicketSyncPending;
  }, [isTicketSyncPending]);
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const [qrResult, ticketResult] = await Promise.all([
        listOpenQrOrdersAction().catch(() => null),
        listSavedTicketsAction().catch(() => null),
      ]);
      if (cancelled) return;
      if (qrResult && !qrResult.error) {
        setOpenQrOrders((current) =>
          qrOrdersSignature(current) === qrOrdersSignature(qrResult.orders) ? current : qrResult.orders,
        );
      }
      if (ticketResult && !ticketResult.error && !ticketSyncPendingRef.current) {
        const local = readSavedTickets(storeId);
        const merged = mergeServerTickets(ticketResult.tickets, local);
        if (ticketListSignature(merged) !== ticketListSignature(local)) persistSavedTickets(merged);
      }
    };
    void tick();
    const interval = window.setInterval(() => void tick(), 20_000);
    const onVisible = () => void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [persistSavedTickets, storeId]);

  useEffect(() => {
    refreshBillHistory(createHistoryRange("today", storeTimezone));
    // Load once per store/terminal mount; manual refresh handles later updates.
  }, [refreshBillHistory, storeId, storeTimezone]);

  // สลับสาขา/ออกจากหน้าขาย: จอของสาขานี้ต้องไม่ได้รับบิลต่อ
  useEffect(() => () => leaveNetworkDisplay(storeId), [storeId]);

  useEffect(() => {
    if (!customerDisplayEnabled) return;
    const status = phase === "receipt" ? "paid" : phase === "payment" ? "checkout" : displayCart.items.length > 0 ? "scanning" : "idle";
    publishCustomerDisplaySnapshot(resolveCustomerDisplayPublishCart({
      liveCart: displayCart,
      paidCart: paidDisplayCartRef.current,
      status,
    }), {
      storeId,
      status,
      customerName: status === "paid" ? paidCustomerNameRef.current : selectedCustomer?.name,
      customer: status === "paid" ? paidCustomerRef.current : selectedCustomer
        ? {
            name: selectedCustomer.name,
            pointsBalance: selectedCustomer.pointsBalance,
          }
        : null,
    });
  }, [customerDisplayEnabled, displayCart, phase, selectedCustomer, storeId]);

  function handleShowPromptPayOnCustomerDisplay(payment: CustomerDisplayPayment, cart: Cart = displayCart) {
    if (!customerDisplayEnabled) return;
    publishCustomerDisplaySnapshot(cart, {
      storeId,
      status: "checkout",
      customerName: selectedCustomer?.name,
      customer: selectedCustomer
        ? {
            name: selectedCustomer.name,
            pointsBalance: selectedCustomer.pointsBalance,
          }
        : null,
      payment: {
        method: payment.method,
        amount: payment.amount,
        promptPayPayload: payment.promptPayPayload,
      },
    });
  }

  const passSaleByProductId = useMemo(
    () => new Map(passSaleProducts.map((sale) => [sale.productId, sale])),
    [passSaleProducts],
  );

  const handleProductClick = useCallback((product: Product) => {
    if (cartLocked) return;
    if (!product.isActive || !product.availableForPos) return;
    const passSale = passSaleByProductId.get(product.id);
    if (passSale) {
      // ขายแพ็ก: ต้องผูกสมาชิกที่มีเบอร์ + แคชเชียร์อ่านเงื่อนไข (ไม่คืนเงิน) ให้ลูกค้าก่อน
      if (!selectedCustomer?.phone) {
        setCustomerCouponMessage("ขายแพ็กล่วงหน้าต้องผูกสมาชิกที่มีเบอร์โทรก่อน");
        setCustomerToolsOpen(true);
        return;
      }
      void confirm({
        title: `ขาย${passSale.planName} ให้ ${selectedCustomer.name}?`,
        message: `แจ้งเงื่อนไขนี้ให้ลูกค้าก่อนรับเงิน\n\n${passSale.terms}`,
        confirmLabel: "ลูกค้ารับทราบเงื่อนไข · ใส่ตะกร้า",
      }).then((ok) => {
        if (ok) commitCart(addToCart(cartRef.current, { product, variant: null, modifiers: [] }));
      });
      return;
    }
    if (product.variants.length === 0 && product.modifierGroups.length === 0) {
      commitCart(addToCart(cartRef.current, { product, variant: null, modifiers: [] }));
      return;
    }
    setPicker({
      product,
      selectedVariant: null,
      selectedModifiers: buildDefaultModifierSelections(product.modifierGroups),
    });
  }, [cartLocked, commitCart, passSaleByProductId, selectedCustomer, confirm]);

  const handleAddFromPicker = useCallback((input: AddToCartInput) => {
    commitCart(addToCart(cartRef.current, input));
  }, [commitCart]);

  // ── U15/U21 — สะพานให้ปุ่มเสียงของ shell ใช้ (ไม่มี provider = no-op ในเส้นทาง legacy) ──
  // เสียงอ่านสถานะล่าสุดผ่าน ref และ "เขียน" ผ่านฟังก์ชันเดิมของหน้าขายเท่านั้น
  // (commitCart / handleProductClick / handleAddFromPicker) — ไม่มี logic ตะกร้าซ้ำ
  const voiceCartSnapshotRef = useRef({ cart, products, locked: cartLocked });
  useEffect(() => {
    voiceCartSnapshotRef.current = { cart, products, locked: cartLocked };
  }, [cart, products, cartLocked]);
  const voicePickerRef = useRef<PickerState | null>(picker);
  useEffect(() => {
    voicePickerRef.current = picker;
  }, [picker]);

  const voiceCartApi = useMemo<VoiceCartApi>(
    () => ({
      getSnapshot: () => voiceCartSnapshotRef.current,
      commit: (nextCart: Cart) => commitCart(nextCart),
      // เปิดแผงตะกร้า/ออเดอร์ — ปุ่มเดียวกับที่พนักงานกดบนมือถือ (ไม่แตะเงิน)
      openOrderPanel: () => setOrderPanelOpen(true),
      // เปิด dialog ของสินค้า (สินค้าที่มีตัวเลือกบังคับจะเด้งหน้าต่างให้เลือก)
      openProduct: (productId: string) => {
        const product = voiceCartSnapshotRef.current.products.find((item) => item.id === productId);
        if (!product) return false;
        handleProductClick(product);
        // เปิด dialog เมื่อสินค้ามีตัวเลือก — sync ref ทันทีให้ผู้เรียกอ่านต่อได้ในจังหวะเดียวกัน
        if (product.variants.length > 0 || product.modifierGroups.length > 0) {
          voicePickerRef.current = {
            product,
            selectedVariant: null,
            selectedModifiers: buildDefaultModifierSelections(product.modifierGroups),
          };
        }
        return true;
      },
      getPicker: () => {
        const current = voicePickerRef.current;
        if (!current) return null;
        const needsVariant = current.product.variants.length > 0 && !current.selectedVariant;
        const missingGroups = current.product.modifierGroups.filter(
          (group) =>
            group.isRequired &&
            (current.selectedModifiers[group.id]?.length ?? 0) < Math.max(1, group.minSelections),
        );
        return {
          productName: current.product.name,
          needsVariant,
          missingRequiredGroups: missingGroups.map((group) => group.name),
          choices: [
            ...current.product.variants.map((variant) => variant.name),
            ...current.product.modifierGroups.flatMap((group) => group.options.map((option) => option.name)),
          ],
          // เฉพาะสิ่งที่ยังขาดจริง — กลุ่มที่ระบบเลือกค่าเริ่มต้นให้แล้วไม่ต้องถามซ้ำ
          pendingChoices: [
            ...(needsVariant ? current.product.variants.map((variant) => variant.name) : []),
            ...missingGroups.flatMap((group) => group.options.map((option) => option.name)),
          ],
        };
      },
      selectPickerChoice: (phrase: string) => {
        const current = voicePickerRef.current;
        if (!current) return null;
        const target = normalizeVoiceChoicePhrase(phrase);
        if (!target) return null;

        const variant = current.product.variants.find((item) => matchesVoiceChoicePhrase(item.name, target));
        if (variant) {
          const nextPicker = { ...current, selectedVariant: variant };
          // อัปเดต ref ทันที — ผู้เรียกอ่านสถานะต่อในจังหวะเดียวกัน (setPicker ยังไม่ทัน re-render)
          voicePickerRef.current = nextPicker;
          setPicker(nextPicker);
          return variant.name;
        }
        for (const group of current.product.modifierGroups) {
          const option = group.options.find((item) => matchesVoiceChoicePhrase(item.name, target));
          if (!option) continue;
          const next =
            group.selectionType === "single"
              ? [option]
              : [...(current.selectedModifiers[group.id] ?? []).filter((o) => o.id !== option.id), option];
          const nextPicker = {
            ...current,
            selectedModifiers: { ...current.selectedModifiers, [group.id]: next },
          };
          voicePickerRef.current = nextPicker;
          setPicker(nextPicker);
          return option.name;
        }
        return null;
      },
      confirmPicker: () => {
        const current = voicePickerRef.current;
        if (!current) return { ok: false, message: "ยังไม่มีหน้าต่างตัวเลือกเปิดอยู่" };
        if (current.product.variants.length > 0 && !current.selectedVariant) {
          return { ok: false, message: `ยังไม่ได้เลือกตัวเลือกของ ${current.product.name}` };
        }
        const missing = current.product.modifierGroups.filter(
          (group) =>
            group.isRequired &&
            (current.selectedModifiers[group.id]?.length ?? 0) < Math.max(1, group.minSelections),
        );
        if (missing.length > 0) {
          return { ok: false, message: `ยังต้องเลือก ${missing.map((group) => group.name).join(" และ ")}` };
        }
        handleAddFromPicker({
          product: current.product,
          variant: current.selectedVariant,
          modifiers: Object.entries(current.selectedModifiers).flatMap(([groupId, options]) => {
            const group = current.product.modifierGroups.find((item) => item.id === groupId);
            if (!group) return [];
            return options.map((option) => ({ groupId, groupName: group.name, option }));
          }),
        });
        voicePickerRef.current = null;
        setPicker(null);
        return { ok: true, message: `เพิ่ม ${current.product.name} ลงตะกร้าแล้ว` };
      },
    }),
    [commitCart, handleAddFromPicker, handleProductClick],
  );
  useRegisterVoiceCart(voiceCartApi);

  function handleCustomerQueryChange(value: string) {
    setCustomerQuery(value);
    setCustomerSearchedQuery(null);
    if (!value.trim()) setCustomerResults([]);
  }

  async function runCustomerSearch(query: string) {
    const seq = ++customerSearchSeqRef.current;
    const result = await searchPosCustomersAction(query);
    if (seq !== customerSearchSeqRef.current) return;
    if (result.error) {
      setCustomerCouponMessage(result.error);
      setCustomerResults([]);
      return;
    }
    setCustomerResults(result.customers);
    setCustomerSearchedQuery(query);
    const auto = pickAutoSelectCustomer(query, result.customers);
    if (auto) {
      handleSelectCustomer(auto);
      return;
    }
    setCustomerCouponMessage(result.customers.length > 0 ? null : "ไม่พบลูกค้าจากคำค้นนี้");
  }

  function handleSearchCustomer() {
    if (!loyaltyEnabled) {
      setCustomerCouponMessage(loyaltyUnavailableMessage ?? "แพ็กเกจนี้ยังไม่รองรับสะสมแต้ม");
      return;
    }
    const query = customerQuery.trim();
    if (!query) return;
    startTransition(() => runCustomerSearch(query));
  }

  // ค้นหาขณะพิมพ์ — พิมพ์เบอร์มือถือครบ 10 หลักค้นทันที เจอคนเดียวเลือกให้เลย (L1)
  const onAutoCustomerSearch = useEffectEvent((query: string) => {
    void runCustomerSearch(query);
  });
  useEffect(() => {
    if (!loyaltyEnabled || selectedCustomer) return;
    const query = customerQuery.trim();
    if (!shouldAutoSearchCustomer(query)) return;
    const timer = window.setTimeout(() => onAutoCustomerSearch(query), isCompleteThaiMobile(query) ? 0 : 350);
    return () => window.clearTimeout(timer);
  }, [customerQuery, loyaltyEnabled, selectedCustomer]);

  function handleSelectCustomer(customer: CustomerProfile) {
    checkoutIdempotencyKeyRef.current = null;
    setSelectedCustomer(customer);
    setCustomerQuery("");
    setCustomerResults([]);
    setCustomerSearchedQuery(null);
    setRegisterName("");
    // คูปองที่ใช้อยู่ไม่ล้างทิ้ง — ตัวคำนวณใหม่จะตรวจกับลูกค้าคนนี้ให้เอง (L4)
    setCustomerCouponMessage(`ผูกสมาชิก ${customer.name} แล้ว`);
  }

  // ยืนยันแล้วแต่ลูกค้าในบิลเปลี่ยน (ล้างบิล/จ่ายเสร็จ/เลือกคนอื่น) → ผลยืนยันใช้ไม่ได้อีก
  const activeMemberVerification =
    memberVerification && selectedCustomer?.id === memberVerification.customerId ? memberVerification : null;

  // โหลดแพ็กของสมาชิกหลังยืนยันรหัส
  useEffect(() => {
    const verificationId = activeMemberVerification?.verificationId;
    if (!verificationId) return;
    let cancelled = false;
    void listPosMemberPassesAction(verificationId).then((result) => {
      if (cancelled) return;
      setMemberPasses({ verificationId, passes: result.passes });
      if (result.error) setCustomerCouponMessage(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [activeMemberVerification?.verificationId]);

  // ผลยืนยันหมด (เปลี่ยน/ล้างลูกค้า) → เอาบรรทัดใช้แพ็กออก ไม่งั้นจ่ายไม่ผ่าน
  useEffect(() => {
    if (activeMemberVerification) return;
    if (!cartHasPassItems(cartRef.current)) return;
    commitCart(replaceCartItems(cartRef.current, cartRef.current.items.filter((item) => !isPassCartItem(item))));
    setCustomerCouponMessage("เอารายการใช้แพ็กออกแล้ว เพราะสมาชิกในบิลเปลี่ยน");
  }, [activeMemberVerification, commitCart]);

  const visibleMemberPasses =
    activeMemberVerification && memberPasses?.verificationId === activeMemberVerification.verificationId
      ? memberPasses.passes
      : [];

  function passCreditsInCart(passId: string) {
    return cart.items
      .filter((item) => item.prepaidPassId === passId)
      .reduce((sum, item) => sum + item.quantity, 0);
  }

  function handleUsePass(pass: MemberPass, product: Product) {
    if (passCreditsInCart(pass.id) >= pass.creditsRemaining) {
      setCustomerCouponMessage("สิทธิ์ในแพ็กนี้ใช้ครบในบิลนี้แล้ว");
      return;
    }
    // เมนูมีขนาด/ตัวเลือก → เปิดหน้าต่างเลือก (ตัวเลือกที่รวมในแพ็กไม่คิดเงิน ที่ไม่รวมจ่ายส่วนต่าง)
    if (product.variants.length > 0 || product.modifierGroups.length > 0) {
      setPicker({
        product,
        selectedVariant: null,
        selectedModifiers: buildDefaultModifierSelections(product.modifierGroups),
        pass,
      });
      return;
    }
    addPassLine(pass, product, null, [], undefined);
  }

  function addPassLine(
    pass: MemberPass,
    product: Product,
    variant: CartItem["variant"],
    modifiers: CartItem["modifiers"],
    note: string | undefined,
  ) {
    checkoutIdempotencyKeyRef.current = null;
    const extra = passLineExtraPrice({
      variant,
      modifierOptions: modifiers.map((modifier) => modifier.option),
      coveredVariantIds: pass.coveredVariantIds,
      coveredOptionIds: pass.coveredOptionIds,
    });
    const lineKey = `pass:${pass.id}:${product.id}:${variant?.id ?? ""}:${modifiers
      .map((modifier) => modifier.option.id)
      .sort()
      .join(",")}:${note ?? ""}`;
    const same = cartRef.current.items.find((item) => item.key === lineKey);
    if (same) {
      commitCart(updateQuantity(cartRef.current, lineKey, same.quantity + 1));
      setCustomerCouponMessage(`ใช้${pass.planName}: ${product.name} ×${same.quantity + 1}`);
      return;
    }
    const passLine: CartItem = {
      key: lineKey,
      productId: product.id,
      productName: product.name,
      categoryId: product.categoryId,
      variant,
      modifiers,
      quantity: 1,
      unitPrice: extra,
      totalPrice: extra,
      prepaidPassId: pass.id,
      note: [`🎟️ ${pass.planName}`, note].filter(Boolean).join(" · "),
    };
    commitCart(replaceCartItems(cartRef.current, [...cartRef.current.items, passLine]));
    setCustomerCouponMessage(
      `ใช้${pass.planName}: ${product.name}${extra > 0 ? ` (จ่ายเพิ่มตัวเลือก ฿${extra})` : ""} · เหลือ ${pass.creditsRemaining - passCreditsInCart(pass.id) - 1} สิทธิ์หลังบิลนี้`,
    );
  }

  function handleVerifyMemberCode() {
    const raw = memberCodeInput;
    startTransition(async () => {
      const result = await verifyPosMemberCodeAction(raw);
      if (result.error || !result.customer || !result.verification) {
        setCustomerCouponMessage(result.error ?? "ยืนยันรหัสสมาชิกไม่สำเร็จ");
        return;
      }
      setMemberCodeInput("");
      handleSelectCustomer(result.customer);
      setMemberVerification({ ...result.verification, customerId: result.customer.id });
      setCustomerCouponMessage(
        `ยืนยันสมาชิก ${result.customer.name} แล้ว${result.verification.crossBranch ? " (สมาชิกจากสาขาอื่น)" : ""}`,
      );
    });
  }

  function handleClearCustomer() {
    checkoutIdempotencyKeyRef.current = null;
    setSelectedCustomer(null);
    setCustomerResults([]);
    setCustomerVouchers(null);
    setCustomerMissions(null);
    setCustomerCouponMessage("ล้างลูกค้าแล้ว");
  }

  function handleRegisterCustomer() {
    const phone = customerQuery.trim();
    if (!isRegistrablePhone(phone)) {
      setCustomerCouponMessage("พิมพ์เบอร์โทรให้ครบก่อนสมัคร (ขึ้นต้น 0 และ 9–10 หลัก)");
      return;
    }
    startTransition(async () => {
      const result = await registerPosCustomerAction({ phone, name: registerName });
      if (result.error || !result.customer) {
        setCustomerCouponMessage(result.error ?? "สมัครสมาชิกไม่สำเร็จ");
        return;
      }
      handleSelectCustomer(result.customer);
      setCustomerCouponMessage(
        result.existed
          ? `เบอร์นี้เป็นสมาชิกอยู่แล้ว — ผูก ${result.customer.name} ให้แล้ว`
          : `สมัครสมาชิก ${result.customer.name} แล้ว · บิลนี้ได้แต้มเลย`,
      );
    });
  }

  // โค้ดแลกรางวัลที่ลูกค้ายังไม่ได้ใช้ — โหลดเมื่อผูกสมาชิก (L3)
  useEffect(() => {
    const customerId = selectedCustomer?.id;
    if (!customerId || !loyaltyEnabled) return;
    let cancelled = false;
    void listPosCustomerVouchersAction(customerId).then((result) => {
      if (cancelled) return;
      setCustomerVouchers({ customerId, vouchers: result.error ? [] : result.vouchers });
    });
    // ภารกิจสะสมที่กำลังทำ — โหลดคู่กับคูปอง (ร้านปิดภารกิจ = รายการว่าง)
    void listPosMissionProgressAction(customerId).then((result) => {
      if (cancelled) return;
      setCustomerMissions({ customerId, missions: result.error ? [] : result.missions });
    });
    return () => {
      cancelled = true;
    };
  }, [selectedCustomer?.id, loyaltyEnabled]);

  /**
   * ตรวจคูปอง/โค้ดแลกรางวัลกับตะกร้าปัจจุบัน — ใช้ทั้งกด "ใช้คูปอง", แตะโค้ดของลูกค้า
   * และตอนกดชำระเงินโดยยังไม่ได้กดใช้ (C2) คืน true เมื่อพร้อมชำระ
   */
  async function applyCouponCode(rawCode: string): Promise<boolean> {
    if (!couponEnabled) {
      setCustomerCouponMessage(couponUnavailableMessage ?? "แพ็กเกจนี้ยังไม่รองรับคูปอง");
      return false;
    }
    const evalCart = cartRef.current;
    if (evalCart.items.length === 0) {
      setCustomerCouponMessage("กรุณาเพิ่มสินค้าในออร์เดอร์ก่อนใช้คูปอง");
      return false;
    }
    const code = rawCode.trim();
    if (!code) return true;
    const customerId = selectedCustomer?.id ?? null;
    let result: Awaited<ReturnType<typeof evaluatePosCouponAction>>;
    try {
      result = await evaluatePosCouponAction(code, evalCart, customerId);
    } catch {
      setCustomerCouponMessage("ตรวจคูปองไม่สำเร็จ (เชื่อมต่อไม่ได้) — ลองอีกครั้ง");
      return false;
    }
    if (result.rewardProduct) {
      const next = appendRewardLine(cartRef.current, result.rewardProduct);
      const alreadyAdded = next === cartRef.current;
      cartRef.current = next;
      setCart(next);
      checkoutIdempotencyKeyRef.current = null;
      if (couponCode.trim().toUpperCase() === code.toUpperCase()) setCouponCode("");
      setCustomerCouponMessage(
        alreadyAdded
          ? `ของรางวัล ${result.rewardProduct.productName} ถูกเพิ่มไว้แล้ว`
          : `เพิ่มของรางวัล ${result.rewardProduct.productName} (โค้ด ${result.rewardProduct.voucherCode}) ลงบิลแล้ว`,
      );
      return true;
    }
    if (result.error || !result.couponId || !result.normalizedCode) {
      setAppliedCoupon(null);
      setCustomerCouponMessage(result.error ?? "คูปองนี้ใช้ไม่ได้");
      return false;
    }
    setAppliedCoupon({
      couponId: result.couponId,
      code: result.normalizedCode,
      discount: result.discount,
      cartKey: couponCartKey(evalCart),
      customerId,
    });
    setCouponNotice(null);
    checkoutIdempotencyKeyRef.current = null;
    setCouponCode(result.normalizedCode);
    setCustomerCouponMessage(`ใช้คูปอง ${result.normalizedCode} แล้ว`);
    return true;
  }

  function handleApplyCoupon(codeOverride?: string) {
    const code = (codeOverride ?? couponCode).trim();
    if (!code) return;
    startTransition(async () => {
      await applyCouponCode(code);
    });
  }

  function handleUseVoucher(voucher: PosRewardVoucher) {
    handleApplyCoupon(voucher.code);
  }

  function handleClearCoupon() {
    checkoutIdempotencyKeyRef.current = null;
    setAppliedCoupon(null);
    setCouponCode("");
    setCouponNotice(null);
    setCustomerCouponMessage("ล้างคูปองแล้ว");
  }

  /**
   * คำนวณคูปองใหม่เมื่อตะกร้า/ส่วนลด/ลูกค้าเปลี่ยน (C1, D2, L4)
   * เดิมแก้ตะกร้าแล้วคูปองหายเงียบ ๆ และติด "กรุณากดใช้คูปองก่อน" ตอนชำระ
   * คืน true = คูปองยังใช้ได้
   */
  async function recalcAppliedCoupon(coupon: AppliedCoupon): Promise<boolean> {
    const seq = ++couponRecalcSeqRef.current;
    const evalCart = cartRef.current;
    const customerId = selectedCustomer?.id ?? null;
    if (evalCart.items.length === 0) {
      setAppliedCoupon(null);
      setCouponCode("");
      return true;
    }
    const key = couponCartKey(evalCart);
    setCouponRecalcPending(true);
    let result: Awaited<ReturnType<typeof evaluatePosCouponAction>>;
    try {
      result = await evaluatePosCouponAction(coupon.code, evalCart, customerId, { recalc: true });
    } catch {
      // เน็ตหลุด — อย่าค้าง "กำลังคำนวณ" และอย่าปล่อยยอดคูปองเก่าไปชำระ
      if (seq !== couponRecalcSeqRef.current) return false;
      setCouponRecalcPending(false);
      setAppliedCoupon(null);
      setCouponCode(coupon.code);
      setCouponNotice(`คำนวณคูปอง ${coupon.code} ใหม่ไม่สำเร็จ (เชื่อมต่อไม่ได้) — กดชำระเงินอีกครั้งเพื่อลองใหม่`);
      return false;
    }
    if (seq !== couponRecalcSeqRef.current) return false;
    setCouponRecalcPending(false);
    if (result.error || !result.couponId || !result.normalizedCode) {
      setAppliedCoupon(null);
      setCouponCode("");
      setCouponNotice(`คูปอง ${coupon.code} ใช้กับบิลนี้ไม่ได้แล้ว: ${result.error ?? "ไม่ผ่านเงื่อนไข"}`);
      setCustomerCouponMessage(null);
      return false;
    }
    checkoutIdempotencyKeyRef.current = null;
    setAppliedCoupon({ ...coupon, couponId: result.couponId, discount: result.discount, cartKey: key, customerId });
    if (result.discount !== coupon.discount) {
      setCustomerCouponMessage(`คำนวณคูปอง ${coupon.code} ใหม่ — ลด ${priceStr(result.discount)}`);
    }
    return true;
  }

  const couponIsStale =
    !!appliedCoupon &&
    (appliedCoupon.cartKey !== couponCartKey(cart) || appliedCoupon.customerId !== (selectedCustomer?.id ?? null));
  const onCouponStale = useEffectEvent((coupon: AppliedCoupon) => {
    void recalcAppliedCoupon(coupon);
  });
  useEffect(() => {
    if (!couponIsStale || !appliedCoupon) return;
    const timer = window.setTimeout(() => onCouponStale(appliedCoupon), cart.items.length === 0 ? 0 : 450);
    return () => window.clearTimeout(timer);
  }, [couponIsStale, appliedCoupon, cart.items.length]);

  /** เข้าโหมดเพิ่มรายการเข้าโต๊ะ (ส่งครัว) — ใช้ทั้งจากบิลโต๊ะและจากหน้าเปิดโต๊ะ */
  function startDineInAdd(tableId: string, tableNumber: string) {
    setDineInTable({ id: tableId, number: tableNumber });
    setTicketDraft((current) => ({ ...current, tableId, tableNumber }));
    setShowTableBill(false);
    setBillTableId(null);
    setBillTableNumber(null);
    setShowTableOpen(false);
    setOrderPanelOpen(true);
    setTicketMessage(`กำลังเพิ่มรายการเข้าโต๊ะ ${tableNumber} — เลือกเมนูแล้วกด "ส่งเข้าครัว"`);
  }

  /** ส่งรายการในตะกร้าเข้าครัวสำหรับโต๊ะที่กำลังเพิ่มรายการ (ออเดอร์เปิดผูกโต๊ะ ยังไม่เก็บเงิน) */
  function handleSendToKitchen() {
    if (!dineInTable || cart.items.length === 0) return;
    const table = dineInTable;
    const sentItems = cart.items;
    const qrItems = cart.items.map((item) => ({
      productId: item.productId,
      variantId: item.variant?.id,
      modifierOptionIds: item.modifiers.map((m) => m.option.id),
      quantity: item.quantity,
      note: item.note,
    }));
    startTransition(async () => {
      const res = await addItemsToTableAction(table.id, qrItems);
      if (res.error) {
        setTicketMessage(res.error);
        return;
      }
      if (res.orderId && res.orderNumber) {
        sendStationTickets({ orderId: res.orderId, orderNumber: res.orderNumber }, sentItems, table.number);
      }
      commitCart(emptyCart(storeId), { resetItemDiscountForms: true });
      setDineInTable(null);
      setTicketMessage(`ส่งเข้าครัวแล้ว — โต๊ะ ${table.number}${res.orderNumber ? ` (ออเดอร์ ${res.orderNumber})` : ""}`);
      // เปิดบิลโต๊ะกลับมาให้เห็นรายการที่เพิ่ง add
      setBillTableId(table.id);
      setShowTableBill(true);
    });
  }

  /** ประกอบตั๋วจากตะกร้าปัจจุบัน (ตั๋วที่เรียกอยู่ = บันทึกทับใบเดิม) */
  function buildCurrentTicket() {
    const now = new Date();
    const nowIso = now.toISOString();
    const existing = activeTicketId ? savedTickets.find((ticket) => ticket.id === activeTicketId) : null;
    const tableNumber = ticketDraft.tableNumber?.trim() || existing?.tableNumber;
    const customerName = ticketDraft.customerName?.trim() || existing?.customerName;
    const note = ticketDraft.note?.trim() || existing?.note;
    const label = [tableNumber ? `โต๊ะ ${tableNumber}` : null, customerName].filter(Boolean).join(" · ");
    const ticket: SavedOrderTicket = {
      id: existing?.id ?? createTicketId(),
      ticketNumber: existing?.ticketNumber ?? createTicketNumber(now),
      label: label || existing?.label || `ตั๋ว ${createTicketNumber(now)}`,
      cart,
      tableId: ticketDraft.tableId ?? existing?.tableId,
      tableNumber,
      customerName,
      note,
      buffetSessionId: ticketDraft.buffetSessionId ?? existing?.buffetSessionId,
      syncState: "local",
      lastSyncedAt: existing?.lastSyncedAt,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };
    return { ticket, existing };
  }

  /** บันทึกตั๋วขึ้น server + เครื่องนี้ — คืน error ของ server (null = sync สำเร็จ) */
  async function syncCurrentTicket(): Promise<{ error: string | null; savedLocally: boolean }> {
    const { ticket, existing } = buildCurrentTicket();
    const result: Awaited<ReturnType<typeof saveSavedTicketAction>> = await saveSavedTicketAction(ticket).catch(
      (e: unknown) => ({ ticket: null, error: connectionErrorText(e, "เชื่อมต่อไม่ได้") }),
    );
    const savedTicket: SavedOrderTicket = {
      ...(result.ticket ?? ticket),
      syncState: result.error ? "sync_failed" : "synced",
      lastSyncedAt: result.error ? ticket.lastSyncedAt : new Date().toISOString(),
    };
    const next = existing
      ? savedTickets.map((item) => (item.id === savedTicket.id ? savedTicket : item))
      : [savedTicket, ...savedTickets].slice(0, 30);

    const savedLocally = persistSavedTickets(next);
    if (savedLocally) {
      setActiveTicketId(savedTicket.id);
      setTicketMessage(
        result.error
          ? `บันทึกในเครื่องแล้ว แต่ยัง sync server ไม่สำเร็จ: ${result.error}`
          : `${existing ? "บันทึกกลับไปใหม่" : "บันทึกตั๋ว"} ${savedTicket.ticketNumber} แล้ว`,
      );
    }
    return { error: result.error, savedLocally };
  }

  // ตัวเด้งออเดอร์ขอพาไปหน้าอื่น → เก็บตะกร้าเป็นตั๋วให้เสร็จก่อน (ตะกร้าอยู่ในหน่วยความจำ เปลี่ยนหน้าแล้วหาย)
  const leaveRequestRef = useRef<() => Promise<boolean>>(async () => true);
  useEffect(() => {
    leaveRequestRef.current = async () => {
      const decision = decidePosLeave({
        phase,
        billPending: pendingOrder !== null || (paymentUncertainRef.current !== null && cart.items.length > 0),
        isPaying: phase === "payment" && isPending,
        itemCount: cart.items.length,
      });
      if (decision === "go") return true;
      if (decision === "stay") {
        setTicketMessage("กำลังรับชำระบิลนี้อยู่ รับเงินให้จบก่อนแล้วค่อยไปดูออเดอร์");
        return false;
      }
      return (await syncCurrentTicket()).savedLocally;
    };
  });
  useEffect(() => {
    const onLeave = (event: Event) => {
      (event as CustomEvent<PosLeaveDetail>).detail.tasks.push(leaveRequestRef.current());
    };
    window.addEventListener(POS_LEAVE_EVENT, onLeave);
    return () => window.removeEventListener(POS_LEAVE_EVENT, onLeave);
  }, []);

  function handleSaveTicket() {
    if (cart.items.length === 0) {
      setTicketMessage("ยังไม่มีรายการให้บันทึกตั๋ว");
      return;
    }
    startTicketTransition(async () => {
      await syncCurrentTicket();
    });
  }

  /**
   * 1 โต๊ะ = 1 บิล = 1 การจ่าย: รวมออเดอร์ QR ทั้งโต๊ะ + รายการในตั๋ว เป็นออเดอร์เดียว (server)
   * แล้วเข้าหน้าจ่ายเงินปกติ (เงินสด/Beam ตามนโยบาย POS) — จ่ายสำเร็จ → ปิดโต๊ะ
   */
  function startTableBillPayment(tableId: string, ticket: SavedOrderTicket | null) {
    if (pendingOrder) {
      setTicketMessage("มีบิลที่สร้างแล้วรอชำระอยู่ กรุณาชำระให้จบก่อน");
      return;
    }
    startTicketTransition(async () => {
      // ตั๋วที่เปิดอยู่: บันทึกขึ้น server ก่อน — server รวมบิลจากรายการในตั๋วบน DB เท่านั้น
      if (ticket && ticket.id === activeTicketId) {
        const saved = await syncCurrentTicket();
        if (saved.error) {
          setTicketMessage(`บันทึกตั๋วขึ้นระบบไม่สำเร็จ ยังเช็คบิลไม่ได้: ${saved.error}`);
          return;
        }
      }
      const operationKey = tableBillKeyRef.current ?? createTicketId();
      tableBillKeyRef.current = operationKey;
      const result = await consolidateTableBillAction({
        tableId,
        ticketId: ticket?.id ?? null,
        operationKey,
      });
      if (result.error || !result.order || !result.cart) {
        setTicketMessage(result.error ?? "รวมบิลโต๊ะไม่สำเร็จ");
        return;
      }
      tableBillKeyRef.current = null;
      tableBillRef.current = { tableId, orderId: result.order.orderId };
      if (ticket) {
        // server ล้างรายการในตั๋วแล้ว (ย้ายเข้าบิล) — ให้เครื่องนี้ตรงกัน
        persistSavedTickets(
          savedTickets.map((item) => (item.id === ticket.id ? { ...item, cart: emptyCart(storeId) } : item)),
        );
        setActiveTicketId(ticket.id);
      }
      setOpenQrOrders((current) => current.filter((order) => order.tableId !== tableId));
      setAppliedCoupon(null);
      setCouponCode("");
      setSelectedCustomer(null);
      commitCart(result.cart, { resetItemDiscountForms: true });
      setPendingOrder(result.order);
      setPendingTable({ id: tableId, number: ticket?.tableNumber ?? null });
      setPayError(null);
      setPhase("payment");
      setOrderPanelOpen(true);
      setTicketMessage(`รวมบิลโต๊ะเป็น #${result.order.orderNumber} แล้ว — เลือกวิธีชำระ`);
    });
  }

  /**
   * กลับจากหน้าชำระเงิน — บิลรวมโต๊ะถอยได้: บิลยังเปิดอยู่บน server (โผล่ในบิลโต๊ะ/ออเดอร์ที่เปิด)
   * และเช็คบิลซ้ำจะรวมใหม่ได้ยอดเดิม · บิลขายปกติที่สร้างแล้วต้องชำระให้จบ
   */
  function handlePaymentBack() {
    if (!pendingOrder) {
      setPhase("ordering");
      setPayError(null);
      return;
    }
    if (!pendingTable) {
      setPayError("สร้างออร์เดอร์แล้ว กรุณาชำระเงินให้จบก่อนแก้ไขตะกร้า");
      return;
    }
    if (paymentUncertainRef.current !== null) {
      setPayError("ยังไม่ทราบว่าครั้งก่อนเก็บเงินสำเร็จหรือไม่ กดยืนยันอีกครั้งให้ระบบตรวจบิลเดิมก่อน");
      return;
    }
    const table = pendingTable;
    const billNumber = pendingOrder.orderNumber;
    tableBillRef.current = null;
    setPendingOrder(null);
    setPendingTable(null);
    commitCart(emptyCart(storeId), { resetItemDiscountForms: true });
    setPayError(null);
    setPhase("ordering");
    setBillTableId(table.id);
    setBillTableNumber(table.number);
    setShowTableBill(true);
    setTicketMessage(`ยังไม่ได้เก็บเงิน — บิลโต๊ะ #${billNumber} ยังเปิดอยู่`);
    void listOpenQrOrdersAction()
      .then((latest) => {
        if (!latest.error) setOpenQrOrders(latest.orders);
      })
      .catch(() => undefined);
  }

  function handleSettleTableFromTicket() {
    const ticket = activeTicket;
    if (!ticket?.tableId) return;
    startTableBillPayment(ticket.tableId, ticket);
  }

  /** เปิดหน้ารายการทั้งโต๊ะ (พิมพ์ใบตรวจรายการให้ลูกค้าเช็ค) — บันทึกตั๋วก่อนให้ยอดตรง */
  function handleReviewTableBill() {
    const ticket = activeTicket;
    if (!ticket?.tableId) return;
    const tableId = ticket.tableId;
    const tableNumber = ticket.tableNumber ?? ticketDraft.tableNumber ?? "-";
    startTicketTransition(async () => {
      if (cart.items.length > 0 || ticket.cart.items.length > 0) {
        const result = await syncCurrentTicket();
        if (result.error) {
          setTicketMessage(`บันทึกตั๋วขึ้นระบบไม่สำเร็จ ยังเช็คบิลไม่ได้: ${result.error}`);
          return;
        }
      }
      setBillTableId(tableId);
      setBillTableNumber(tableNumber);
      setShowTableBill(true);
    });
  }

  /** ชำระ: ตั๋วที่ผูกโต๊ะ = เช็คบิลทั้งโต๊ะเสมอ (จ่ายแล้วปิดโต๊ะ) · ตั๋วทั่วไป = ชำระตะกร้าตามเดิม */
  function handleCartCheckout() {
    if (activeTicket?.tableId) {
      handleSettleTableFromTicket();
      return;
    }
    const typedCode = couponCode.trim();
    const needsApply = couponEnabled && typedCode.length > 0 && !appliedCoupon;
    if (!needsApply && !couponIsStale) {
      setPhase("payment");
      setOrderPanelOpen(true);
      return;
    }
    startTransition(async () => {
      const ready = needsApply
        ? await applyCouponCode(typedCode)
        : appliedCoupon
          ? await recalcAppliedCoupon(appliedCoupon)
          : true;
      if (!ready) {
        // ยอดเปลี่ยน — ให้แคชเชียร์เห็นก่อนเข้าหน้ารับเงิน
        setCustomerToolsOpen(needsApply);
        return;
      }
      setPhase("payment");
      setOrderPanelOpen(true);
    });
  }

  /** เช็คบิลจากหน้ารายการโต๊ะ (TableBillModal) → ใช้ตั๋วของโต๊ะนั้น แล้วเข้าหน้าจ่ายเงินปกติ */
  function handleCheckoutTableFromBill(tableId: string) {
    setShowTableBill(false);
    setBillTableId(null);
    setBillTableNumber(null);
    if (activeTicket?.tableId === tableId) {
      startTableBillPayment(tableId, activeTicket);
      return;
    }
    if (cart.items.length > 0) {
      setTicketMessage("มีรายการในตะกร้าที่ยังไม่ได้เก็บ — กด \"เก็บตั๋ว\" หรือล้างก่อนเช็คบิลโต๊ะ");
      return;
    }
    const tableTickets = savedTickets.filter((ticket) => ticket.tableId === tableId);
    const ticket = tableTickets.find((item) => item.ticketSource === "table_auto") ?? tableTickets[0] ?? null;
    if (tableTickets.length > 1) {
      setTicketMessage("โต๊ะนี้มีตั๋วหลายใบ — เรียกตั๋วที่ต้องการแล้วกดชำระจากตั๋ว");
      return;
    }
    startTableBillPayment(tableId, ticket);
  }

  async function handleVoidTableQrItem(order: QrOrderView, itemId: string, name: string) {
    // รายการสุดท้ายของออเดอร์ = ยกเลิกทั้งออเดอร์ จึงต้องมีเหตุผลเหมือนยกเลิกบิล
    const isLast = order.items.filter((item) => !item.voided).length <= 1;
    const answer = await askReason({
      title: isLast ? "ยกเลิกออเดอร์" : "ยกเลิกรายการ",
      message: `ยกเลิก "${name}" จากออเดอร์ QR #${order.orderNumber}? ระบบคืนสต็อกและหักออกจากยอดโต๊ะ · ลูกค้าเห็นเหตุผลที่เลือก`,
      reasons: QR_REJECT_REASONS,
      required: isLast,
      actions: [{ key: "void", label: isLast ? "ยกเลิกออเดอร์" : "ยกเลิกรายการ" }],
      cancelLabel: "ไม่ยกเลิก",
    });
    if (!answer) return;
    startTicketTransition(async () => {
      const res = await voidTableQrItemAction(order.id, itemId, answer.reason ?? "แก้ไขก่อนชำระ");
      if (res.error) {
        setTicketMessage(`ยกเลิกรายการไม่สำเร็จ: ${res.error}`);
        return;
      }
      const latest = await listOpenQrOrdersAction().catch(() => null);
      if (latest && !latest.error) setOpenQrOrders(latest.orders);
      setTicketMessage(`ยกเลิก "${name}" แล้ว`);
    });
  }

  function handleTableSettled(tableId: string) {
    persistSavedTickets(savedTickets.filter((ticket) => ticket.tableId !== tableId));
    setOpenQrOrders((current) => current.filter((order) => order.tableId !== tableId));
    if (activeTicket?.tableId === tableId) {
      commitCart(emptyCart(storeId), { resetItemDiscountForms: true });
      setActiveTicketId(null);
      setTicketDraft(EMPTY_TICKET_DRAFT);
    }
  }

  function handleLoadTicket(ticket: SavedOrderTicket) {
    if (pendingOrder) {
      setTicketMessage("สร้างออร์เดอร์แล้ว กรุณาชำระเงินให้จบก่อนเรียกตั๋วอื่น");
      return false;
    }
    if (isTicketSyncPending) {
      setTicketMessage("กำลังซิงค์ตั๋ว กรุณารอสักครู่");
      return false;
    }
    commitCart(ticket.cart, { resetItemDiscountForms: true });
    setDiscountFormOpen(false);
    setActiveTicketId(ticket.id);
    setTicketDraft({
      tableId: ticket.tableId,
      tableNumber: ticket.tableNumber ?? "",
      customerName: ticket.customerName ?? "",
      note: ticket.note ?? "",
      buffetSessionId: ticket.buffetSessionId,
    });
    setPhase("ordering");
    setReceipt(null);
    setPayError(null);
    setSelectedCustomer(null);
    setCustomerResults([]);
    setAppliedCoupon(null);
    setCouponCode("");
    setCouponNotice(null);
    setCustomerCouponMessage(null);
    setOrderPanelOpen(true);
    setTicketMessage(`เรียกตั๋ว ${ticket.ticketNumber} กลับมาแล้ว`);
    return true;
  }

  async function handleDeleteTicket(ticketId: string) {
    const ticket = savedTickets.find((item) => item.id === ticketId);
    if (ticket?.syncState === "sync_failed" || ticket?.syncState === "local") {
      const next = savedTickets.filter((item) => item.id !== ticketId);
      if (persistSavedTickets(next)) {
        if (activeTicketId === ticketId) {
          setActiveTicketId(null);
          setTicketDraft(EMPTY_TICKET_DRAFT);
        }
        setTicketMessage(`ลบตั๋ว ${ticket.ticketNumber} เฉพาะเครื่องนี้แล้ว`);
      }
      return;
    }
    const empty = ticket?.cart.items.length === 0;
    const answer = await askReason({
      title: "ลบบิลพัก",
      message: ticket
        ? `ตั๋ว ${ticket.ticketNumber}${ticket.tableNumber ? ` โต๊ะ ${ticket.tableNumber}` : ""} · ${ticket.cart.items.length} รายการ ${priceStr(ticket.cart.total)}`
        : undefined,
      reasons: empty ? [] : TICKET_DELETE_REASONS,
      required: requireTicketDeleteReason && !empty,
      actions: ticket?.tableId
        ? [{ key: "close", label: "ลบและเคลียร์โต๊ะ" }, { key: "delete", label: "ลบบิลพักอย่างเดียว" }]
        : [{ key: "delete", label: "ลบบิลพัก" }],
      cancelLabel: "ไม่ลบ",
    });
    if (!answer) return;
    startTicketTransition(async () => {
      const result = await deleteSavedTicketAction(ticketId, {
        closeRelatedTableSession: answer.action === "close",
        reason: answer.reason,
      });
      if (result.error) {
        setTicketMessage(`ลบตั๋วไม่สำเร็จ: ${result.error}`);
        return;
      }
      const next = savedTickets.filter((item) => item.id !== ticketId);
      if (persistSavedTickets(next)) {
        if (activeTicketId === ticketId) {
          setActiveTicketId(null);
          setTicketDraft(EMPTY_TICKET_DRAFT);
        }
        setTicketMessage(ticket ? `ลบตั๋ว ${ticket.ticketNumber} แล้ว` : "ลบตั๋วแล้ว");
      }
    });
  }

  async function handlePrintTicket(ticket?: SavedOrderTicket | null) {
    const printCart = ticket?.cart ?? cart;
    if (printCart.items.length === 0) {
      setTicketMessage("ยังไม่มีรายการให้พิมพ์ใบสั่งออเดอร์");
      return;
    }

    const settings: ReceiptSettings = receiptSettings ?? {
      id: "",
      storeId: "",
      organizationId: "",
      storeName,
      showTaxId: false,
      showQrPayment: false,
      autoPrintReceipt: false,
      autoPrintStationTickets: false,
      paperWidth: "80mm" as const,
      printCopies: 1,
      showVatBreakdown: false,
      vatRate: 7,
      updatedAt: new Date().toISOString(),
    };
    const ticketNumber = ticket?.ticketNumber ?? activeTicket?.ticketNumber ?? createTicketNumber();
    const metaBits = [
      ticket?.tableNumber ? `โต๊ะ ${ticket.tableNumber}` : null,
      ticket?.customerName ? `ลูกค้า ${ticket.customerName}` : null,
    ].filter(Boolean);
    const headerText = metaBits.length > 0
      ? `*** ใบสั่งออเดอร์ ***\n${metaBits.join(" · ")}`
      : "*** ใบสั่งออเดอร์ ***";
    const ticketData = {
      storeName: settings.storeName || storeName,
      address: settings.address,
      phone: settings.phone,
      taxId: settings.taxId,
      showTaxId: false,
      orderNumber: `ใบสั่ง ${ticketNumber}`,
      items: printCart.items.map((item) => ({
        name: item.productName,
        variantName: item.variant?.name,
        modifierNames: item.modifiers.map(modifierDetail),
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice: item.totalPrice,
        discount: item.discount,
        discountType: item.discountType,
        discountValue: item.discountValue,
        discountNote: item.discountNote,
        note: item.note,
      })),
      subtotal: printCart.subtotal,
      discount: printCart.discount,
      discountNote: printCart.discountNote,
      total: printCart.total,
      payments: [],
      paymentStatus: "unpaid" as const,
      footerText: "ใบสั่งออเดอร์ ไม่ใช่ใบเสร็จ",
      showQrPayment: settings.showQrPayment,
      promptpayId: settings.promptpayId,
      headerText,
      paperWidth: settings.paperWidth,
      printCopies: settings.printCopies,
      printedAt: new Date().toISOString(),
    };

    setIsPrintingTicket(true);
    setPrintingTicketId(ticket?.id ?? null);
    setTicketMessage(null);
    setPrintStatusMessage("กำลังส่งงานพิมพ์ใบสั่ง...");
    try {
      const result = await printReceiptWithFallback({
        printers,
        preferredPrinterId: preferredPrinterIdForPrint,
        escpos: ticketData,
        browser: ticketData,
      });
      const message = printSuccessMessage(`พิมพ์ใบสั่งออเดอร์ ${ticketNumber} แล้ว`, result, printerLoadError);
      setPrintStatusMessage(message);
      setTicketMessage(message);
    } catch (err) {
      setPrintStatusMessage(isDirectPrintFailedError(err) ? DIRECT_PRINT_SEE_ALERT_MESSAGE : "พิมพ์ใบสั่งออเดอร์ไม่สำเร็จ กดพิมพ์ซ้ำ");
      setTicketMessage(describePrintError(err, "พิมพ์ใบสั่งออเดอร์ไม่สำเร็จ"));
    } finally {
      setIsPrintingTicket(false);
      setPrintingTicketId(null);
    }
  }

  /** คำตอบหาย = ยังไม่รู้ว่าเก็บเงินสำเร็จไหม — ตะกร้าและรหัสคำขอเดิมต้องอยู่ และห้ามชวนให้เก็บเงินซ้ำ */
  function paymentConnectionLost(e: unknown) {
    const error = connectionErrorText(
      e,
      "เชื่อมต่อไม่ได้ ยังไม่ทราบว่าบิลนี้ชำระสำเร็จหรือไม่ เมื่อเน็ตกลับมาให้กดยืนยันอีกครั้งโดยไม่แก้รายการ ระบบจะตรวจบิลเดิมก่อน ไม่เก็บเงินซ้ำ",
    );
    // ครั้งแรกที่คำตอบหายคือบิลที่ต้องตามหา ครั้งถัดไปที่หลุดอีกต้องไม่ทับ
    paymentUncertainRef.current ??= checkoutIdempotencyKeyRef.current ?? "pending-order";
    return {
      orderId: null,
      orderNumber: null,
      order: null,
      failedStage: "order" as const,
      error,
    };
  }

  function handleConfirmPayment(method: PayMethodChoice, received?: number, opts?: PayConfirmOpts) {
    setPayError(null);
    if (couponCode.trim() && !appliedCoupon) {
      setPayError("กรุณากดใช้คูปองก่อนชำระเงิน");
      return;
    }
    startTransition(async () => {
      const isTrueMoney = method === "truemoney";
      const isBeam = method === "beam";
      if (isBeam && !opts?.beamGatewayPaymentId) {
        setPayError("ยังไม่มี QR Beam ที่ชำระแล้ว");
        return;
      }
      const beamOpts = isBeam && opts?.beamGatewayPaymentId
        ? { gatewayPaymentId: opts.beamGatewayPaymentId }
        : null;
      const paymentInput = {
        method: method === "truemoney" || method === "beam" || method === "delivery_app" ? ("other" as const) : method,
        amount: displayCart.total,
        receivedAmount: received,
        changeAmount: received !== undefined ? Math.max(0, received - displayCart.total) : undefined,
        // บิลแอปที่ไรเดอร์จ่ายต่างแค่เศษ: รับตามจริง ไม่มีเงินทอน
        ...(received !== undefined && cart.deliveryGp && cashRoundingBaht(received, displayCart.total) ? { changeAmount: 0 } : {}),
        qrPaymentVerified: method === "qr_promptpay" ? opts?.qrPaymentVerified : undefined,
      };
      // Server stores automatic audit confirm_reason when blank (slip checkbox is the gate).
      const trueMoneyOpts = isTrueMoney
        ? { confirmReason: opts?.trueMoneyConfirmReason?.trim() || "" }
        : null;
      let order = pendingOrder;
      let paidOrder: Order | null = null;
      let alreadyPaid = false;
      const resumeKey = paymentUncertainRef.current;
      // บิลรวมโต๊ะ: server ปิดโต๊ะให้ใน request ชำระเงินเดียวกัน
      let tableBillFinish: { closed: boolean; notice: string | null; error: string | null } | null | undefined;
      if (!order) {
        // Pay-now path: one server round trip creates the order and closes the bill.
        const checkoutTicketContext = {
          tableId: ticketDraft.tableId ?? activeTicket?.tableId,
          tableNumber: ticketDraft.tableNumber?.trim() || activeTicket?.tableNumber,
          note: ticketDraft.note?.trim() || activeTicket?.note,
        };
        const checkoutIdempotencyKey = checkoutIdempotencyKeyRef.current ?? createTicketId();
        checkoutIdempotencyKeyRef.current = checkoutIdempotencyKey;
        const result: Awaited<ReturnType<typeof checkoutAndPayAction>> = await checkoutAndPayAction(cart, paymentInput, {
          tableId: checkoutTicketContext.tableId,
          tableNumber: checkoutTicketContext.tableNumber,
          note: checkoutTicketContext.note,
          customerId: selectedCustomer?.id ?? null,
          couponCode: appliedCoupon?.code ?? null,
          clientCouponDiscountAmount: appliedCoupon?.discount ?? 0,
          idempotencyKey: checkoutIdempotencyKey,
          paymentIdempotencyKey: createTicketId(),
          trueMoney: trueMoneyOpts,
          beam: beamOpts,
          memberVerificationId: activeMemberVerification?.verificationId ?? null,
          deliveryAppPaysLater: method === "delivery_app",
          ticketId: activeTicketId,
          resumeKey,
        }).catch(paymentConnectionLost);
        if (result.error) {
          if (result.staleKey) {
            checkoutIdempotencyKeyRef.current = null;
            paymentUncertainRef.current = null;
          }
          // Order persisted but payment failed — remember it so retry only pays.
          if (result.failedStage === "payment" && result.orderId && result.orderNumber) {
            order = { orderId: result.orderId, orderNumber: result.orderNumber };
            setPendingOrder(order);
          }
          setPayError(result.error);
          return;
        }
        if (!result.orderId || !result.orderNumber) {
          setPayError("ไม่สามารถสร้างออร์เดอร์ได้");
          return;
        }
        order = { orderId: result.orderId, orderNumber: result.orderNumber };
        paidOrder = result.order;
        alreadyPaid = result.alreadyPaid === true;
        // ขายจ่ายทันที → ครัวต้องทำ; ตั๋วที่พักไว้ (activeTicket) ถือว่าเสิร์ฟแล้ว ไม่ออกตั๋วครัว (D2)
        if (!activeTicket) {
          sendStationTickets(order, displayCart.items, checkoutTicketContext.tableNumber);
        }
      } else {
        // Retry path: the order already exists from a failed payment attempt.
        const payResult: Awaited<ReturnType<typeof collectPaymentAction>> = await collectPaymentAction(order.orderId, paymentInput, {
          idempotencyKey: createTicketId(),
          trueMoney: trueMoneyOpts,
          beam: beamOpts,
          resume: resumeKey !== null,
          deliveryApp: cart.deliveryGp ? { appId: cart.deliveryGp.appId, paysLater: method === "delivery_app" } : null,
        }).catch(paymentConnectionLost);
        if (payResult.error) {
          setPayError(payResult.error);
          return;
        }
        paidOrder = payResult.order;
        alreadyPaid = payResult.alreadyPaid === true;
        tableBillFinish = payResult.tableBill;
      }
      paymentUncertainRef.current = null;
      // จ่ายไปแล้วในครั้งก่อน → ใบเสร็จต้องเป็นวิธีชำระ/เงินรับจริงของครั้งนั้น ไม่ใช่ที่เพิ่งกด
      const settled = alreadyPaid ? receiptPaymentOf(paidOrder) : null;
      paidDisplayCartRef.current = displayCart;
      paidCustomerNameRef.current = selectedCustomer?.name;
      const paidPointsEarned = paidOrder?.loyaltyPointsEarned;
      const hasPaidPointMovement = typeof paidPointsEarned === "number" && paidPointsEarned > 0;
      paidCustomerRef.current = selectedCustomer && paidOrder
        ? {
            name: selectedCustomer.name,
            pointsEarned: paidOrder.loyaltyPointsEarned,
            pointsBalance: hasPaidPointMovement ? paidOrder.loyaltyPointsBalance : undefined,
          }
        : null;
      if (customerDisplayEnabled) {
        publishCustomerDisplaySnapshot(displayCart, {
          storeId,
          status: "paid",
          customerName: selectedCustomer?.name,
          customer: paidCustomerRef.current,
        });
      }
      const isTableBillPayment = tableBillRef.current?.orderId === order.orderId;
      setReceipt({
        orderNumber: order.orderNumber,
        billLabel: isTableBillPayment ? tableBillLabel(paidOrder?.tableNumber ?? ticketDraft.tableNumber) : undefined,
        items: displayCart.items,
        subtotal: displayCart.subtotal,
        discount: displayCart.discount,
        discountNote: displayCart.discountNote,
        total: displayCart.total,
        method: settled?.method ?? method,
        receivedAmount: settled ? settled.receivedAmount : received,
        changeAmount: settled
          ? settled.changeAmount
          : received !== undefined
            ? Math.max(0, received - displayCart.total)
            : undefined,
        loyaltyPointsEarned: paidOrder?.loyaltyPointsEarned,
        loyaltyPointsBalance: paidOrder?.loyaltyPointsBalance,
        missionProgress: paidOrder?.missionProgress,
        // บิลที่ยังไม่ผูกลูกค้าจะมี QR รับแต้มตามมาทีหลัง — บอกใบเสร็จให้รอก่อนพิมพ์อัตโนมัติ
        loyaltyClaimPending: !selectedCustomer && Boolean(order.orderId),
      });
      // Receipt must appear immediately after payment — ticket cleanup runs in the
      // background and must never delay the phase switch.
      setPendingOrder(null);
      setPendingTable(null);
      setPhase("receipt");

      // QR รับแต้ม: เฉพาะบิลที่ยังไม่ผูกลูกค้า (บิลที่ผูกแล้วได้แต้มไปตั้งแต่จ่ายเงิน)
      // ขอแบบไม่บล็อกการเปิดหน้าใบเสร็จ แต่การพิมพ์จะรอจนรู้ผล QR และหยุดพร้อมแจ้งเมื่อเกิด error
      if (!selectedCustomer) {
        const claimOrderId = order.orderId;
        void (async () => {
          const claimResult = await getReceiptLoyaltyClaimAction(claimOrderId).catch(() => ({
            error: "เชื่อมต่อระบบสะสมแต้มไม่สำเร็จ",
            claim: null,
          }));
          setReceipt((current) =>
            current && current.orderNumber === order.orderNumber
              ? {
                  ...current,
                  loyaltyClaim: claimResult.claim ?? undefined,
                  loyaltyClaimPending: false,
                  loyaltyClaimError: claimResult.error ?? undefined,
                }
              : current,
          );
        })();
      }
      const paidTableBill =
        tableBillRef.current && tableBillRef.current.orderId === order.orderId ? tableBillRef.current : null;
      if (paidTableBill) {
        tableBillRef.current = null;
        void (async () => {
          const finish = tableBillFinish ?? (await finishTableBillAction(order.orderId).catch(() => null));
          if (!finish || finish.error) {
            setTicketMessage(`ชำระแล้ว แต่ปิดโต๊ะไม่สำเร็จ: ${finish?.error ?? "เชื่อมต่อไม่ได้"} — ปิดโต๊ะเองที่ "เปิดโต๊ะ"`);
            return;
          }
          if (finish.closed) {
            persistSavedTickets(
              savedTickets.filter((ticket) => ticket.tableId !== paidTableBill.tableId || ticket.cart.items.length > 0),
            );
            setActiveTicketId(null);
            setTicketMessage("เก็บเงินบิลรวมแล้ว ปิดโต๊ะเรียบร้อย");
          } else if (finish.notice) {
            setTicketMessage(finish.notice);
          }
        })();
      } else if (activeTicketId) {
        const paidOrderId = order.orderId;
        void (async () => {
          const deleteResult = await finishSavedTicketAction(activeTicketId, paidOrderId);
          if (deleteResult.error) {
            setTicketMessage(`ปิดการขายแล้ว แต่ลบตั๋วบน server ไม่สำเร็จ: ${deleteResult.error}`);
          } else {
            persistSavedTickets(savedTickets.filter((ticket) => ticket.id !== activeTicketId));
            setActiveTicketId(null);
          }
        })();
      }
    });
  }

  function handleNewOrder() {
    commitCart(emptyCart(storeId), { resetItemDiscountForms: true });
    setPhase("ordering");
    setReceipt(null);
    setPayError(null);
    setPendingOrder(null);
    setPendingTable(null);
    paidDisplayCartRef.current = null;
    paidCustomerNameRef.current = undefined;
    paidCustomerRef.current = null;
    setActiveTicketId(null);
    setTicketDraft(EMPTY_TICKET_DRAFT);
    setCustomerQuery("");
    setCustomerResults([]);
    setSelectedCustomer(null);
    setCouponCode("");
    setAppliedCoupon(null);
    setCouponNotice(null);
    setCustomerCouponMessage(null);
    setTicketMessage(null);
    setPrintStatusMessage(null);
    setOrderPanelOpen(false);
  }

  function handleTicketDraftChange(patch: Partial<TicketDraft>) {
    setTicketDraft((current) => ({ ...current, ...patch }));
  }

  function handleRefreshBillHistory(range = historyRange) {
    refreshBillHistory(range);
  }

  function handleHistoryRangeChange(range: BillHistoryRange) {
    const normalizedRange = normalizeHistoryRange(range, storeTimezone);
    setHistoryRange(normalizedRange);
    if (normalizedRange.mode !== "custom") {
      refreshBillHistory(normalizedRange);
    }
  }

  async function handlePrintHistoryOrder(order: Order) {
    setPrintStatusMessage(`กำลังเตรียม QR และพิมพ์ซ้ำ ${order.orderNumber}...`);
    const settings: ReceiptSettings = receiptSettings ?? {
      id: "",
      storeId: "",
      organizationId: "",
      storeName,
      showTaxId: false,
      showQrPayment: false,
      autoPrintReceipt: false,
      autoPrintStationTickets: false,
      paperWidth: "80mm" as const,
      printCopies: 1,
      showVatBreakdown: false,
      vatRate: 7,
      updatedAt: new Date().toISOString(),
    };
    const claimResult = !order.customerId
      ? await getReceiptLoyaltyClaimAction(order.id).catch(() => ({
          error: "เชื่อมต่อระบบสะสมแต้มไม่สำเร็จ",
          claim: null,
        }))
      : null;
    if (claimResult?.error) {
      setPrintStatusMessage(`QR รับแต้มไม่พร้อม: ${claimResult.error} กรุณาลองพิมพ์ซ้ำอีกครั้ง`);
      return;
    }
    const receiptData = {
      storeName: settings.storeName || storeName,
      address: settings.address,
      phone: settings.phone,
      taxId: settings.taxId,
      showTaxId: settings.showTaxId,
      headerText: settings.headerText,
      orderNumber: order.orderNumber,
      billLabel: order.tableBill ? tableBillLabel(order.tableNumber) : undefined,
      items: order.items.map((item) => ({
        name: item.productName,
        variantName: item.variantName,
        modifierNames: item.modifiers.map(modifierDetail),
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice: item.totalPrice,
        discount: item.discount,
        discountType: item.discountType,
        discountValue: item.discountValue,
        discountNote: item.discountNote,
        note: item.note,
      })),
      subtotal: order.subtotal,
      discount: order.discount,
      discountNote: order.discountNote,
      total: order.total,
      payments: order.payments.map((payment) => ({
        method: payment.method,
        amount: payment.amount,
        receivedAmount: payment.receivedAmount,
        changeAmount: payment.changeAmount,
        // บิลที่แก้ช่องทางชำระย้อนหลังต้องบอกบนใบว่าเดิมลงเป็นอะไร
        originalMethod: payment.originalMethod,
      })),
      paymentStatus: "paid" as const,
      loyaltyPointsEarned: order.customerId && (order.loyaltyPointsEarned ?? 0) > 0 ? order.loyaltyPointsEarned : undefined,
      loyaltyPointsBalance: order.customerId && (order.loyaltyPointsEarned ?? 0) > 0 ? order.loyaltyPointsBalance : undefined,
      missionProgress: order.missionProgress,
      loyaltyClaim: claimResult?.claim ?? undefined,
      vatRate: settings.showVatBreakdown && settings.vatRate > 0 ? settings.vatRate : undefined,
      footerText: settings.footerText,
      showQrPayment: false,
      promptpayId: settings.promptpayId,
      // ใบซ้ำต้องมีป้าย REPRINT ไม่งั้นแยกจากใบจริงไม่ออก (เอาไปเบิก/ลงบัญชีซ้ำได้)
      isReprint: true,
      // พิมพ์ซ้ำต้องได้ใบเหมือนใบแรก รวมถึงโลโก้หัวใบและรูป QR ท้ายใบที่ร้านอัปโหลดไว้
      logoUrl: settings.logoUrl,
      footerImageUrl: settings.footerImageUrl,
      footerImageLabel: settings.footerImageLabel,
      hideFooterImageWithSystemQr: settings.hideFooterImageWithSystemQr,
      paperWidth: settings.paperWidth,
      printCopies: settings.printCopies,
      printedAt: new Date().toISOString(),
    };
    setPrintStatusMessage(`กำลังพิมพ์ซ้ำ ${order.orderNumber}...`);
    try {
      const result = await printReceiptWithFallback({
        printers,
        preferredPrinterId: preferredPrinterIdForPrint,
        escpos: receiptData,
        browser: receiptData,
      });
      setPrintStatusMessage(printSuccessMessage(`พิมพ์ซ้ำ ${order.orderNumber} แล้ว`, result, printerLoadError));
    } catch (err) {
      setPrintStatusMessage(describePrintError(err, "พิมพ์ซ้ำไม่สำเร็จ"));
    }
  }

  async function handleVoidHistoryOrder(order: Order) {
    const answer = await askReason({
      title: "ยกเลิกบิล",
      message: `บิล ${order.orderNumber} ยอด ${priceStr(order.total)}`,
      reasons: BILL_CANCEL_REASONS,
      required: true,
      actions: [{ key: "void", label: "ยกเลิกบิล" }],
      cancelLabel: "ไม่ยกเลิก",
    });
    if (!answer?.reason) return;
    const reason = answer.reason;
    startTransition(async () => {
      const result = await voidOrderAction(order.id, reason);
      if (result.error) {
        setTicketMessage(`ยกเลิกบิลไม่สำเร็จ: ${result.error}`);
        return;
      }
      setTicketMessage(`ยกเลิกบิล ${order.orderNumber} แล้ว`);
      handleRefreshBillHistory();
    });
  }

  /** เปิดบิลค้างชำระจากประวัติ → หน้าชำระเงินของบิลเดิม (บิลโต๊ะ → หน้าบิลโต๊ะ) */
  function handleResumeHistoryOrder(order: Order) {
    if (pendingOrder || phase === "payment") {
      setTicketMessage("มีบิลที่กำลังชำระอยู่ กรุณาชำระให้จบก่อน");
      setBillHistoryPanelOpen(false);
      return;
    }
    if (cart.items.length > 0) {
      setTicketMessage("มีรายการในตะกร้าที่ยังไม่ได้เก็บ — กด \"เก็บตั๋ว\" หรือล้างก่อนเปิดบิลค้าง");
      setBillHistoryPanelOpen(false);
      return;
    }
    startTransition(async () => {
      const result: Awaited<ReturnType<typeof openUnpaidBillAction>> = await openUnpaidBillAction(order.id).catch(
        (e: unknown) => ({ kind: null, error: connectionErrorText(e, "เชื่อมต่อไม่ได้ ลองเปิดบิลอีกครั้ง") }),
      );
      setBillHistoryPanelOpen(false);
      if (result.kind === null) {
        setTicketMessage(`เปิดบิล ${order.orderNumber} ไม่สำเร็จ: ${result.error}`);
        handleRefreshBillHistory();
        return;
      }
      if (result.kind === "table") {
        setBillTableId(result.tableId);
        setBillTableNumber(result.tableNumber);
        setShowTableBill(true);
        return;
      }
      setActiveTicketId(null);
      setTicketDraft(EMPTY_TICKET_DRAFT);
      setAppliedCoupon(null);
      setCouponCode("");
      setSelectedCustomer(null);
      setReceipt(null);
      commitCart(result.cart, { resetItemDiscountForms: true });
      setPendingOrder(result.order);
      setPayError(null);
      setPhase("payment");
      setOrderPanelOpen(true);
      setTicketMessage(`เปิดบิล #${result.order.orderNumber} แล้ว — เลือกวิธีชำระ`);
    });
  }

  function handleOpenChangePayment(order: Order) {
    setChangePaymentError(null);
    setChangePaymentOrder(order);
  }

  function handleCloseChangePayment() {
    setChangePaymentError(null);
    setChangePaymentOrder(null);
  }

  function handleChangePaymentMethod(order: Order, method: PaymentMethod, reason: string) {
    setChangePaymentError(null);
    startTransition(async () => {
      try {
        const result = await changeOrderPaymentMethodAction({
          orderId: order.id,
          method,
          reason: reason || undefined,
        });
        if (result.error) {
          setChangePaymentError(result.error);
          return;
        }
        setChangePaymentOrder(null);
        setTicketMessage(`แก้ช่องทางชำระบิล ${order.orderNumber} เป็น ${paymentMethodLabel(method)} แล้ว กำลังพิมพ์ใบใหม่...`);
        handleRefreshBillHistory();
        // ใบที่ลูกค้า/ร้านถืออยู่ยังบอกช่องทางเก่า จึงต้องมีใบใหม่ที่บอกว่าแก้เป็นอะไรออกมาคู่กันเสมอ
        if (result.order) {
          await handlePrintHistoryOrder(result.order);
        }
      } catch {
        setChangePaymentError("ไม่สามารถติดต่อระบบได้ กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง");
      }
    });
  }

  const visibleVouchers =
    selectedCustomer && customerVouchers?.customerId === selectedCustomer.id
      ? usableVouchers(customerVouchers.vouchers, cart, appliedCoupon?.code)
      : [];

  // ความคืบหน้าภารกิจ + บิลนี้จะนับได้กี่ชิ้น (กติกาเดียวกับ trigger: ไม่นับบรรทัด ฿0, เพดานต่อบิล)
  const visibleMissions: PosMissionLine[] =
    selectedCustomer && customerMissions?.customerId === selectedCustomer.id
      ? customerMissions.missions.map((mission) => ({
          enrollmentId: mission.enrollmentId,
          name: mission.name,
          progress: mission.progress,
          targetCount: mission.targetCount,
          countMode: mission.countMode,
          thisBill: countOrderTowardMission(
            cart.items.map((item) => ({
              productId: item.productId,
              categoryId: item.categoryId || null,
              quantity: item.quantity,
              totalPrice: item.totalPrice,
            })),
            mission,
            mission.targetCount - mission.progress,
          ),
        }))
      : [];

  function renderMemberQuickBar(compact: boolean) {
    return (
      <MemberQuickBar
        compact={compact}
        selectedCustomer={selectedCustomer}
        vouchers={visibleVouchers}
        customerQuery={customerQuery}
        customerResults={customerResults}
        searchedQuery={customerSearchedQuery}
        registerName={registerName}
        isPending={isPending}
        onCustomerQueryChange={handleCustomerQueryChange}
        onSearchCustomer={handleSearchCustomer}
        onSelectCustomer={handleSelectCustomer}
        onClearCustomer={handleClearCustomer}
        onRegisterNameChange={setRegisterName}
        onRegister={handleRegisterCustomer}
        onUseVoucher={handleUseVoucher}
      />
    );
  }

  const customerCouponTools = (
    <CustomerCouponPanel
      cart={cart}
      // โหมดหมด Enterprise ที่มีแพ็กค้าง: เปิดส่วนสมาชิก (แสดงเฉพาะช่องยืนยันรหัส + แพ็ก)
      loyaltyEnabled={loyaltyEnabled || passGraceMode}
      loyaltyUnavailableMessage={loyaltyUnavailableMessage}
      couponEnabled={couponEnabled}
      couponUnavailableMessage={couponUnavailableMessage}
      customerDisplayEnabled={customerDisplayEnabled}
      customerDisplayUnavailableMessage={customerDisplayUnavailableMessage}
      memberSection={
        <MemberSheetSection
          selectedCustomer={selectedCustomer}
          vouchers={visibleVouchers}
          missions={visibleMissions}
          customerQuery={customerQuery}
          customerResults={customerResults}
          searchedQuery={customerSearchedQuery}
          registerName={registerName}
          isPending={isPending}
          onCustomerQueryChange={handleCustomerQueryChange}
          onSearchCustomer={handleSearchCustomer}
          onSelectCustomer={handleSelectCustomer}
          onClearCustomer={handleClearCustomer}
          onRegisterNameChange={setRegisterName}
          onRegister={handleRegisterCustomer}
          onUseVoucher={handleUseVoucher}
          memberCode={
            memberCodeEnabled
              ? {
                  value: memberCodeInput,
                  verified: activeMemberVerification !== null,
                  tier: activeMemberVerification?.tier ?? null,
                  tierCoupons: activeMemberVerification?.tierCoupons ?? [],
                  onUseTierCoupon: (code: string) => handleApplyCoupon(code),
                  onChange: setMemberCodeInput,
                  onVerify: handleVerifyMemberCode,
                }
              : null
          }
          codeOnly={passGraceMode && !loyaltyEnabled}
          memberPasses={
            activeMemberVerification
              ? {
                  passes: visibleMemberPasses,
                  products,
                  creditsInCart: passCreditsInCart,
                  onUse: handleUsePass,
                }
              : null
          }
        />
      }
      couponCode={couponCode}
      appliedCoupon={appliedCoupon}
      message={customerCouponMessage}
      isPending={isPending}
      onCouponCodeChange={(value) => {
        checkoutIdempotencyKeyRef.current = null;
        setCouponCode(value);
        setAppliedCoupon(null);
      }}
      onApplyCoupon={handleApplyCoupon}
      onClearCoupon={handleClearCoupon}
      onDone={() => setCustomerToolsOpen(false)}
    />
  );

  function renderOrderPanelContent(onClose?: () => void) {
    return (
      <>
        {phase !== "ordering" && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 z-10 min-h-11 rounded-lg bg-white/90 px-3 text-xs font-semibold text-gray-600 shadow-sm lg:hidden"
          >
            ปิด
          </button>
        )}
        {phase === "ordering" && (
          <CartPanel
            cart={cart}
            displayCart={displayCart}
            appliedCoupon={appliedCoupon}
            selectedCustomerName={selectedCustomer?.name ?? null}
            memberSlot={loyaltyEnabled ? renderMemberQuickBar(true) : null}
            couponNotice={couponNotice}
            couponRecalcPending={couponRecalcPending}
            onDismissCouponNotice={() => setCouponNotice(null)}
            onOpenCustomerTools={() => setCustomerToolsOpen(true)}
            onUpdateQty={(key, qty) => commitCart(updateQuantity(cart, key, qty))}
            onRemove={(key) => commitCart(removeFromCart(cart, key))}
            onCheckout={handleCartCheckout}
            tableQr={activeTableQr}
            onSettleTable={handleSettleTableFromTicket}
            onReviewTable={handleReviewTableBill}
            onVoidQrItem={handleVoidTableQrItem}
            onClear={() => clearCurrentOrder()}
            onApplyItemDiscount={handleApplyItemDiscount}
            onClearItemDiscount={handleClearItemDiscount}
            itemDiscountResetKey={itemDiscountResetKey}
            canDiscount={canDiscount}
            requireDiscountReason={requireDiscountReason}
            deliveryApps={deliveryApps}
            onToggleDeliveryApp={handleToggleDeliveryApp}
            onOpenDiscountTools={() => setDiscountFormOpen(true)}
            activeTicket={activeTicket}
            isTicketSyncPending={isTicketSyncPending}
            savedTicketCount={savedTickets.length + onlineOrders.length}
            billHistoryCount={billHistory.length}
            ticketMessage={ticketMessage}
            printStatusMessage={printStatusMessage}
            onSaveTicket={handleSaveTicket}
            onOpenTickets={() => setTicketPanelOpen(true)}
            onOpenBillHistory={() => {
              setBillHistoryPanelOpen(true);
              handleRefreshBillHistory();
            }}
            onClose={onClose}
          />
        )}
        {phase === "payment" && (
          <PaymentPanel
            cart={displayCart}
            onConfirm={handleConfirmPayment}
            onShowPromptPayOnCustomerDisplay={handleShowPromptPayOnCustomerDisplay}
            onBack={handlePaymentBack}
            isPending={isPending}
            error={payError}
            hasPendingOrder={pendingOrder !== null}
            isTableBill={pendingTable !== null}
            promptpayId={receiptSettings?.promptpayId}
            customerDisplayEnabled={customerDisplayEnabled}
            customerDisplayUnavailableMessage={customerDisplayUnavailableMessage}
            cashSessionRequired={!cashSession}
            trueMoneyEnabled={trueMoneyEnabled}
            beamEnabled={beamEnabled}
            hidePromptPayQr={hidePromptPayQr}
          />
        )}
        {phase === "receipt" && receipt && (
          <ReceiptPanel
            order={receipt}
            receiptSettings={receiptSettings}
            storeName={storeName}
            printers={printers}
            preferredPrinterId={preferredPrinterIdForPrint}
            printerLoadError={printerLoadError}
            onNewOrder={handleNewOrder}
          />
        )}
      </>
    );
  }

  // เต็มความสูงของกล่องแม่ (h-full) ไม่ใช่ 100vh ตายตัว — เมื่อ POS ถูกวางใน shell รวม
  // ที่มีหัวข้อ/แท็บอยู่ด้านบน ความสูง 100vh จะดันให้ทั้งหน้าเลื่อน ผู้ใช้ต้องการให้เลื่อน
  // ได้เฉพาะรายการเมนูเท่านั้น
  // ปุ่มบนแถบหัวของหน้าขาย — วางผ่าน portal ไปอยู่แถวเดียวกับแท็บเมื่ออยู่ใน shell รวม
  const posActionButtons = (
    <>
      {/* มือถือ: ซ่อนป้าย "เชื่อมต่อปกติ" ให้หัวจอเหลือแถวเดียว — ตอนออฟไลน์ ConnectionBadge
          ไม่ใช้ className นี้ จึงโชว์ "ออฟไลน์ — บันทึกไม่ได้" เสมอทุกขนาดจอ
          ใน shell รวม จอโน้ตบุ๊กก็ซ่อนด้วย เพราะที่บนแถบหัวต้องเหลือให้ปุ่มปิดรอบเงินสด */}
      <ConnectionBadge className={topbarHost ? "hidden 2xl:inline-flex" : "hidden sm:inline-flex"} />
      {/* ใน POS รวม ปุ่มโต๊ะอยู่บนแถบหัวของ shell แล้ว (คุมทั้งผังโต๊ะ/ครัว/บิล)
          ที่นี่จึงแสดงเฉพาะตอนเปิด POS เดี่ยวที่ไม่มี shell */}
      {topbarHost ? null : (
        <button
          type="button"
          onClick={() => setTableMenuOpen((open) => !open)}
          aria-haspopup="dialog"
          aria-expanded={tableMenuOpen}
          className="btn-secondary min-h-11 shrink-0 px-3 text-xs"
        >
          🍽️ <span className="hidden sm:inline">โต๊ะ</span>
        </button>
      )}
      <CashSessionPanel
        session={cashSession}
        cashSalesPreview={cashSalesPreview}
        cashMovementPreview={cashMovementPreview}
        currency={currency}
        forceOpenPrompt={!cashSession && canRecordCashflow}
        exitHref={exitHref}
      />
      <button
        type="button"
        onClick={() => setPrinterConnectionOpen((open) => !open)}
        className="btn-secondary min-h-11 shrink-0 px-3 text-xs"
        aria-expanded={printerConnectionOpen}
        aria-controls="pos-printer-connection"
        aria-label="เชื่อมต่อเครื่องพิมพ์"
        title="เชื่อมต่อเครื่องพิมพ์"
      >
        {/* จอโน้ตบุ๊กเหลือแค่ไอคอน (ชื่อเต็มอยู่ใน title/aria-label) — ปุ่มนี้ไม่ได้กดทุกรอบ */}
        <span className={topbarHost ? "2xl:hidden" : "sm:hidden"} aria-hidden="true">🖨️</span>
        <span className={topbarHost ? "hidden 2xl:inline" : "hidden sm:inline"}>เชื่อมต่อเครื่องพิมพ์</span>
      </button>
      <GuideHelpLink pathname="/pos" compact={Boolean(topbarHost)} />
      {exitHref ? (
        <a href={exitHref} className="btn-secondary min-h-11 shrink-0 px-3 text-xs" aria-label="กลับ">
          ←<span className="hidden sm:inline"> กลับ</span>
        </a>
      ) : (
        <form action={signOut} className="shrink-0">
          <SubmitButton variant="secondary" className="min-h-11 px-3 text-xs" aria-label="ออกจากระบบ">
            <span className="sm:hidden">⎋</span>
            <span className="hidden sm:inline">ออกจากระบบ</span>
          </SubmitButton>
        </form>
      )}
    </>
  );

  // อยู่ใน shell รวม = ยิงปุ่มขึ้นไปแถวแท็บ (แถวเดียว) / อยู่เดี่ยว = แถบหัวของตัวเอง
  const posActions = topbarHost
    ? createPortal(posActionButtons, topbarHost)
    : (
      <header className="topbar h-auto min-h-16 flex-nowrap justify-end-safe overflow-x-auto">
        {posActionButtons}
      </header>
    );

  return (
    <div className="storeos-pos flex h-full min-h-0 flex-col overflow-hidden bg-[var(--canvas)] lg:flex-row">
      {/* งานพิมพ์ที่ไม่ทราบผลต้องเห็นตรงจุดที่คนยืนอยู่หน้าเครื่องพิมพ์ (การ์ดลอย ไม่กินความสูง) */}
      <PrintQueueAlert />

      {/* Product catalog */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* ปุ่มบนแถบหัว: ไม่มีโลโก้/ชื่อร้านแล้ว (หน้า POS ไม่ต้องบอกว่าอยู่ร้านไหน
            ทุกวินาที และที่ตรงนั้นมีค่ากว่าถ้าให้ปุ่มสั่งงานด้วยเสียงอยู่แทน) */}
        {posActions}

        {/* แถบเป้ายอดขายวันนี้ — ไม่ได้เปิดฟีเจอร์ = ไม่แสดง (ไม่กินความสูง) */}
        <SalesTargetBar />

        {printerLoadError && (
          <div role="status" className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-800">
            โหลดการตั้งค่าเครื่องพิมพ์ไม่สำเร็จ: {printerLoadError} · ระบบจะใช้ช่องทางสำรองเมื่อพิมพ์
          </div>
        )}

        {printerConnectionOpen && (
          <div id="pos-printer-connection">
            <PrinterConnectionPanel
              variant="compact"
              printers={printers}
              printerLoadError={printerLoadError}
              storeName={receiptSettings?.storeName ?? storeName}
              paperWidth={receiptSettings?.paperWidth ?? "80mm"}
              onNetworkPrinterSelect={setPreferredPrinterId}
            />
          </div>
        )}

        {/* Category tabs + ปุ่มขนาดการ์ด (อยู่นอกส่วนเลื่อน เห็นเสมอ) */}
        <div className="shrink-0 flex items-center border-b border-[var(--border)] bg-[var(--surface)]">
          <div className="min-w-0 flex-1 flex gap-2 overflow-x-auto px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button
              type="button"
              onClick={() => setSelectedCategoryId(null)}
              className={`shrink-0 min-h-11 px-4 py-2 text-xs rounded-full border font-bold transition-colors ${
                selectedCategoryId === null
                  ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary)] text-[var(--tenant-on-primary)]"
                  : "border-[var(--border)] text-[var(--ink-2)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              ทั้งหมด
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`shrink-0 min-h-11 px-4 py-2 text-xs rounded-full border font-bold transition-colors ${
                  selectedCategoryId === cat.id
                    ? "border-[var(--tenant-primary)] bg-[var(--tenant-primary)] text-[var(--tenant-on-primary)]"
                    : "border-[var(--border)] text-[var(--ink-2)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => writeTileSize(nextTileSize(tileSize))}
            className="mr-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border border-[var(--border)] px-2.5 text-xs font-bold text-[var(--ink-2)] hover:bg-[var(--surface-muted)]"
            aria-label={`ขนาดการ์ดเมนู: ${POS_TILE_SIZE_LABEL[tileSize]} (แตะเพื่อเปลี่ยน)`}
            title="ขนาดการ์ดเมนู"
          >
            <span aria-hidden="true">▦</span>
            <span>{POS_TILE_SIZE_LABEL[tileSize]}</span>
          </button>
        </div>

        {/* Product grid */}
        <div className="flex-1 overflow-y-auto p-3 pb-24 lg:pb-3">
          {filteredProducts.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-sm text-gray-400">
              ไม่มีสินค้าในหมวดนี้
            </div>
          ) : (
            <div className={POS_TILE_GRID_CLASS[tileSize]}>
              {filteredProducts.map((product) => (
                <PosProductTile
                  key={product.id}
                  disabled={cartLocked}
                  cartQty={cartQtyByProduct.get(product.id) ?? 0}
                  size={tileSize}
                  onSelect={handleProductClick}
                  product={product}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setOrderPanelOpen(true)}
        className={`fixed bottom-4 right-4 z-40 min-h-11 min-w-11 items-center gap-2 rounded-full bg-[var(--tenant-primary)] px-4 py-2 text-sm font-bold text-[var(--tenant-on-primary)] shadow-lg lg:hidden ${
          orderPanelOpen ? "hidden" : "flex"
        }`}
      >
        <span>เปิดออร์เดอร์</span>
        <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs">
          {cart.items.length} · {priceStr(displayCart.total)}
        </span>
      </button>

      {/* Mobile / tablet order drawer */}
      <div
        role="dialog"
        aria-label="ออร์เดอร์"
        aria-modal={orderPanelOpen && !utilitySheetOpen ? "true" : undefined}
        aria-hidden={!orderPanelOpen || utilitySheetOpen ? true : undefined}
        inert={!orderPanelOpen || utilitySheetOpen ? true : undefined}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOrderPanelOpen(false);
        }}
        className={`fixed inset-0 z-50 flex h-[100dvh] flex-col border-t border-gray-200 bg-white transition-transform duration-200 lg:hidden ${
          orderPanelOpen ? "translate-y-0" : "pointer-events-none translate-y-full"
        }`}
      >
        {phase !== "ordering" && (
          <button
            type="button"
            onClick={() => setOrderPanelOpen(false)}
            className="absolute right-3 top-3 z-10 min-h-11 rounded-lg bg-white/90 px-3 text-xs font-semibold text-gray-600 shadow-sm lg:hidden"
          >
            ปิด
          </button>
        )}
        {phase === "ordering" && (
          <CartPanel
            cart={cart}
            displayCart={displayCart}
            appliedCoupon={appliedCoupon}
            selectedCustomerName={selectedCustomer?.name ?? null}
            memberSlot={loyaltyEnabled ? renderMemberQuickBar(true) : null}
            couponNotice={couponNotice}
            couponRecalcPending={couponRecalcPending}
            onDismissCouponNotice={() => setCouponNotice(null)}
            onOpenCustomerTools={() => setCustomerToolsOpen(true)}
            onUpdateQty={(key, qty) => commitCart(updateQuantity(cart, key, qty))}
            onRemove={(key) => commitCart(removeFromCart(cart, key))}
            onCheckout={handleCartCheckout}
            tableQr={activeTableQr}
            onSettleTable={handleSettleTableFromTicket}
            onReviewTable={handleReviewTableBill}
            onVoidQrItem={handleVoidTableQrItem}
            onClear={() => clearCurrentOrder()}
            onApplyItemDiscount={handleApplyItemDiscount}
            onClearItemDiscount={handleClearItemDiscount}
            itemDiscountResetKey={itemDiscountResetKey}
            canDiscount={canDiscount}
            requireDiscountReason={requireDiscountReason}
            deliveryApps={deliveryApps}
            onToggleDeliveryApp={handleToggleDeliveryApp}
            onOpenDiscountTools={() => setDiscountFormOpen(true)}
            activeTicket={activeTicket}
            isTicketSyncPending={isTicketSyncPending}
            savedTicketCount={savedTickets.length + onlineOrders.length}
            billHistoryCount={billHistory.length}
            ticketMessage={ticketMessage}
            printStatusMessage={printStatusMessage}
            onSaveTicket={handleSaveTicket}
            onOpenTickets={() => setTicketPanelOpen(true)}
            onOpenBillHistory={() => {
              setBillHistoryPanelOpen(true);
              handleRefreshBillHistory();
            }}
            onClose={() => setOrderPanelOpen(false)}
          />
        )}
        {phase === "payment" && (
          <PaymentPanel
            cart={displayCart}
            onConfirm={handleConfirmPayment}
            onShowPromptPayOnCustomerDisplay={handleShowPromptPayOnCustomerDisplay}
            onBack={handlePaymentBack}
            isPending={isPending}
            error={payError}
            hasPendingOrder={pendingOrder !== null}
            isTableBill={pendingTable !== null}
            promptpayId={receiptSettings?.promptpayId}
            customerDisplayEnabled={customerDisplayEnabled}
            customerDisplayUnavailableMessage={customerDisplayUnavailableMessage}
            cashSessionRequired={!cashSession}
            trueMoneyEnabled={trueMoneyEnabled}
            beamEnabled={beamEnabled}
            hidePromptPayQr={hidePromptPayQr}
          />
        )}
        {phase === "receipt" && receipt && (
          <ReceiptPanel
            order={receipt}
            receiptSettings={receiptSettings}
            storeName={storeName}
            printers={printers}
            preferredPrinterId={preferredPrinterIdForPrint}
            printerLoadError={printerLoadError}
            onNewOrder={handleNewOrder}
          />
        )}
      </div>

      <aside className="hidden min-h-0 overflow-hidden border-l border-gray-200 bg-white lg:flex lg:w-80 lg:shrink-0 lg:flex-col">
        {renderOrderPanelContent()}
      </aside>

      {/* เมนูโต๊ะ — ยุบสองปุ่มบนแถบหัว (เปิดโต๊ะ / เช็คบิลโต๊ะ) เหลือปุ่มเดียว
          งานโต๊ะไม่ได้ทำทุกบิล การให้กินที่แถบหัวสองช่องจึงไม่คุ้ม */}
      <PosUtilitySheet
        open={tableMenuOpen}
        title="โต๊ะ"
        onClose={() => setTableMenuOpen(false)}
      >
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              setTableMenuOpen(false);
              setShowTableOpen(true);
            }}
            className="flex min-h-14 w-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2 text-left transition-colors hover:bg-gray-50 motion-reduce:transition-none"
          >
            <span aria-hidden="true" className="text-xl">🍽️</span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-gray-900">เปิดโต๊ะ</span>
              <span className="block text-xs text-gray-500">เริ่มรอบโต๊ะใหม่ พิมพ์ QR ให้ลูกค้าสั่งเอง</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTableMenuOpen(false);
              setShowTableBill(true);
            }}
            className="flex min-h-14 w-full items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2 text-left transition-colors hover:bg-gray-50 motion-reduce:transition-none"
          >
            <span aria-hidden="true" className="text-xl">🧾</span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-gray-900">เช็คบิลโต๊ะ</span>
              <span className="block text-xs text-gray-500">รวมบิลทั้งโต๊ะแล้วรับเงิน</span>
            </span>
          </button>
        </div>
      </PosUtilitySheet>

      <PosUtilitySheet
        open={discountFormOpen && canDiscount}
        title="ส่วนลดท้ายบิล"
        size="wide"
        onClose={() => setDiscountFormOpen(false)}
      >
        <BillDiscountPanel
          cart={cart}
          discountMode={discountDraft.mode}
          discountAmount={discountDraft.amount}
          discountPercentage={discountDraft.percentage}
          discountNote={discountDraft.note}
          appliedCouponCode={appliedCoupon?.code ?? null}
          requireReason={requireDiscountReason}
          onDiscountDraftChange={updateDiscountDraft}
          onApplyDiscount={handleApplyDiscount}
          onClose={() => setDiscountFormOpen(false)}
        />
      </PosUtilitySheet>

      <PosUtilitySheet
        open={customerToolsOpen}
        title="ลูกค้า / คูปอง / จอลูกค้า"
        size="wide"
        onClose={() => setCustomerToolsOpen(false)}
      >
        {customerCouponTools}
      </PosUtilitySheet>

      <PosUtilitySheet
        open={ticketPanelOpen}
        title="ระบบตั๋ว"
        onClose={() => setTicketPanelOpen(false)}
      >
        {/* อยู่นอก TicketPanel: ตั๋วที่บันทึกล็อกทั้งแผง ~2 วิ ตอนซิงค์ — ตั๋วออนไลน์ไม่เกี่ยว ต้องกดได้ทันที */}
        {onlineOrdersEnabled && onlineOrders.length > 0 && (
          <div className="mb-4">
            <OnlineOrderTicketList orders={onlineOrders} onOpen={openOnlineOrder} />
          </div>
        )}
        <TicketPanel
          cart={cart}
          savedTickets={savedTickets}
          activeTicketId={activeTicketId}
          activeTicket={activeTicket}
          ticketDraft={ticketDraft}
          ticketMessage={ticketMessage}
          printStatusMessage={printStatusMessage}
          isTicketSyncPending={isTicketSyncPending}
          isPrintingTicket={isPrintingTicket}
          printingTicketId={printingTicketId}
          onSaveTicket={handleSaveTicket}
          onPrintTicket={handlePrintTicket}
          onLoadTicket={(ticket) => {
            const loaded = handleLoadTicket(ticket);
            if (!loaded) return;
            setTicketPanelOpen(false);
            setOrderPanelOpen(true);
          }}
          onDeleteTicket={handleDeleteTicket}
          onTicketDraftChange={handleTicketDraftChange}
          qrByTable={qrByTable}
        />
      </PosUtilitySheet>

      {onlineOrdersEnabled && <OnlineOrderAlertBanner orders={unackOnline} onOpen={openOnlineOrder} />}
      {onlineOrdersEnabled && (
        <CodCashHeldBanner items={visibleCashHeld} belowAlert={unackOnline.length > 0} onOpen={openCashHeldOrder} />
      )}
      {focusedOnlineOrder && (
        <OnlineOrderTicketDialog
          key={focusedOnlineOrder.id}
          order={focusedOnlineOrder}
          print={{
            storeName,
            stationPrinters: stationPrinters.filter((s): s is StationRoutingStation & { printerId: string } => Boolean(s.printerId)),
            paperWidth: receiptSettings?.paperWidth === "58mm" ? "58mm" : "80mm",
            printers,
          }}
          onClose={() => {
            setOnlineFocusId(null);
            // ล้าง ?online= ออกจาก URL — รีเฟรชหน้าแล้วไม่เด้งตั๋วเดิมซ้ำ
            if (searchParams.get("online")) window.history.replaceState(null, "", window.location.pathname);
          }}
          onChanged={refreshOnlineOrders}
          cashHeld={onlineCashHeld}
        />
      )}

      <PosUtilitySheet
        open={billHistoryPanelOpen && changePaymentOrder === null}
        title="ประวัติบิล"
        onClose={() => setBillHistoryPanelOpen(false)}
      >
        <BillHistoryPanel
          orders={billHistory}
          isPending={isBillHistoryPending}
          historyRange={historyRange}
          storeTimezone={storeTimezone}
          onHistoryRangeChange={handleHistoryRangeChange}
          onRefresh={handleRefreshBillHistory}
          onPrint={handlePrintHistoryOrder}
          onVoid={handleVoidHistoryOrder}
          onChangePayment={handleOpenChangePayment}
          onResume={handleResumeHistoryOrder}
          historyMode="sheet"
        />
      </PosUtilitySheet>

      {/* Dine-in: ส่งรายการเข้าครัวสำหรับโต๊ะที่กำลังเพิ่มรายการ */}
      {dineInTable && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-2 border-t border-teal-200 bg-teal-50 px-4 py-2 shadow-lg">
          <span className="min-w-0 truncate text-sm font-semibold text-teal-800">
            เพิ่มรายการเข้าโต๊ะ {dineInTable.number} · {cart.items.reduce((s, i) => s + i.quantity, 0)} รายการ
          </span>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => setDineInTable(null)}
              className="min-h-10 px-3 text-xs text-gray-500 hover:text-gray-800"
            >
              ยกเลิก
            </button>
            <Button
              onClick={handleSendToKitchen}
              loading={isPending}
              disabled={cart.items.length === 0}
              className="min-h-10 rounded-lg bg-teal-600 px-4 text-sm font-bold text-white disabled:opacity-40"
            >
              ส่งเข้าครัว
            </Button>
          </div>
        </div>
      )}

      {/* Picker modal */}
      {picker && (
        <ProductPickerModal
          /* U21 — remount เมื่อ "เสียง" เปลี่ยนตัวเลือก เพื่อให้หน้าต่างแสดงตามที่พูด
             (การกดเลือกด้วยมือไม่แตะ state ตัวนี้ จึงไม่ทำให้ remount ระหว่างพิมพ์/กด) */
          key={`${picker.product.id}|${picker.selectedVariant?.id ?? ""}|${Object.values(picker.selectedModifiers)
            .flat()
            .map((option) => option.id)
            .sort()
            .join(",")}`}
          picker={picker}
          onAdd={(input) => {
            const pass = picker.pass;
            if (!pass) return handleAddFromPicker(input);
            if (passCreditsInCart(pass.id) >= pass.creditsRemaining) {
              setCustomerCouponMessage("สิทธิ์ในแพ็กนี้ใช้ครบในบิลนี้แล้ว");
              return;
            }
            addPassLine(
              pass,
              input.product,
              input.variant ? { id: input.variant.id, name: input.variant.name, priceAdjustment: input.variant.priceAdjustment } : null,
              input.modifiers.map((modifier) => ({
                modifierGroupId: modifier.groupId,
                modifierGroupName: modifier.groupName,
                option: { id: modifier.option.id, name: modifier.option.name, priceAdjustment: modifier.option.priceAdjustment },
              })),
              input.note,
            );
          }}
          onClose={() => setPicker(null)}
        />
      )}

      {/* Open à la carte table session */}
      {showTableOpen && (
        <TableOpenModal
          storeId={storeId}
          initialTableId={initialOpenTableId}
          onQuickPrint={(id,label)=>{setShowTableOpen(false);setQuickPrintTable({id,label});}}
          onClose={() => {setShowTableOpen(false);setInitialOpenTableId(null);}}
          onSelectTable={(table) => {
            setTicketDraft((current) => ({
              ...current,
              tableId: table.id,
              tableNumber: tableDisplayName(table),
              buffetSessionId: table.currentSessionId ?? undefined,
            }));
            setTicketMessage(`ผูกตั๋วกับโต๊ะ ${tableDisplayName(table)} แล้ว`);
            setOrderPanelOpen(true);
          }}
          onOpenBill={(tableId, tableLabel) => {
            setBillTableId(tableId);
            setBillTableNumber(tableLabel);
            setShowTableOpen(false);
            setShowTableBill(true);
          }}
          onAddItems={(tableId, tableLabel) => startDineInAdd(tableId, tableLabel)}
          onTicketOpened={(ticket) => {
            persistSavedTickets(mergeSavedTickets([ticket], savedTickets));
            setTicketMessage(`เปิดตั๋ว ${ticket.ticketNumber} ของ${ticket.label} รอไว้แล้ว — ออเดอร์ QR จะแสดงในตั๋วนี้`);
          }}
          onTableClosed={(tableId) => {
            persistSavedTickets(
              savedTickets.filter((ticket) => ticket.tableId !== tableId || ticket.cart.items.length > 0),
            );
          }}
        />
      )}

      {quickPrintTable&&<TableQuickPrintModal key={`${storeId}:${quickPrintTable.id}`} storeId={storeId} tableId={quickPrintTable.id} tableLabel={quickPrintTable.label} preferredPrinterId={preferredPrinterIdForPrint} onClose={()=>setQuickPrintTable(null)} onPaidHistory={()=>{setQuickPrintTable(null);setBillHistoryPanelOpen(true);}}/>}
      {/* Settle QR table bills */}
      {showTableBill && (
        <TableBillModal
          currency={currency}
          promptpayId={receiptSettings?.promptpayId}
          storeName={storeName}
          receiptSettings={receiptSettings}
          printers={printers}
          preferredPrinterId={preferredPrinterIdForPrint}
          initialTableId={billTableId}
          initialTableNumber={billTableNumber}
          onClose={() => { setShowTableBill(false); setBillTableId(null); setBillTableNumber(null); }}
          onSettled={handleTableSettled}
          onCheckout={(tableId) => handleCheckoutTableFromBill(tableId)}
          hidePromptPayQr={hidePromptPayQr && beamEnabled}
          onAddItems={(tableId, tableNumber) => startDineInAdd(tableId, tableNumber)}
        />
      )}

      {changePaymentOrder && (
        <ChangePaymentModal
          order={changePaymentOrder}
          isPending={isPending}
          error={changePaymentError}
          onClose={handleCloseChangePayment}
          onSubmit={(method, reason) => handleChangePaymentMethod(changePaymentOrder, method, reason)}
        />
      )}
      {confirmDialog}
      {reasonDialog}
    </div>
  );
}
