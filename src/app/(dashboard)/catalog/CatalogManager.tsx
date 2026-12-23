"use client";

import { connectionErrorText } from "@/shared/utils/connection-error";
import { saveStationAction } from "../settings/kitchen/actions";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type {
  Category,
  Product,
  VariantTemplate,
  ModifierGroupTemplate,
  ModifierGroup,
} from "@/modules/catalog/types";
import type { BillingPlan } from "@/modules/billing/types";
import type { Role } from "@/modules/tenants/types";
import { ModalDialog, ImageUpload, LocalizedLoading, Button, useConfirm } from "@/shared/components/ui";
import {
  createCategoryAction,
  updateCategoryAction,
  deleteCategoryAction,
  createProductAction,
  updateProductAction,
  type ProductFormResult,
  deleteProductAction,
  createVariantTemplateAction,
  deleteVariantTemplateAction,
  applyVariantTemplateAction,
  createModifierGroupTemplateAction,
  deleteModifierGroupTemplateAction,
  addModifierOptionTemplateAction,
  deleteModifierOptionTemplateAction,
  setModifierOptionTemplateDefaultAction,
  applyModifierGroupTemplateAction,
  deleteVariantAction,
  deleteModifierGroupAction,
  addModifierOptionAction,
  deleteModifierOptionAction,
  setModifierOptionDefaultAction,
  copyProductsAcrossBranchesAction,
  toggleProductAvailabilityAction,
} from "./actions";
import type { Store } from "@/modules/stores/types";
import type { OptionRecipeData } from "@/modules/costing/repository";
import { OptionRecipeButton, OptionRecipeProvider } from "./OptionRecipeEditor";
import { ConsignmentLinkProvider, ConsignmentSourcingLink } from "./ConsignmentSourcingLink";

type PanelMode =
  | "closed"
  | "add-category"
  | "edit-category"
  | "add-product"
  | "edit-product";

type ToolDialogMode =
  | "closed"
  | "branch-copy"
  | "variant-templates"
  | "modifier-group-templates";

interface Props {
  categories: Category[];
  products: Product[];
  branchStores: Store[];
  variantTemplates: VariantTemplate[];
  modifierGroupTemplates: ModifierGroupTemplate[];
  role: Role;
  storeName: string;
  storeId: string;
  organizationId: string;
  planName: BillingPlan;
  canManageCatalog: boolean;
  canUseMultiBranch: boolean;
  canUseQrOrdering: boolean;
  canUseStock: boolean;
  kitchenStations: { id: string; name: string }[];
  /** null = ไม่แสดงปุ่มผูกวัตถุดิบ (ไม่ใช่ผู้จัดการ/แพ็กไม่มีระบบต้นทุน) */
  optionRecipe: OptionRecipeData | null;
  /** ร้าน Enterprise ที่เปิดซื้อขาด/ฝากขาย + ผู้จัดการ → แสดงลิงก์ตั้งค่าในหน้าแก้เมนู */
  consignmentEnabled?: boolean;
}

function priceStr(n: number) {
  return `฿${n.toLocaleString("th-TH")}`;
}

function priceDeltaStr(n: number) {
  if (n === 0) return "±0";
  return n > 0 ? `+${n}` : `${n}`;
}

const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super Admin",
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  cashier: "Cashier",
  staff: "Staff",
};

const PLAN_LABELS: Record<BillingPlan, string> = {
  free: "Free",
  starter: "Starter",
  standard: "Standard",
  premium: "Premium",
  business: "Business",
  enterprise: "Enterprise",
};

function productInitials(name: string) {
  return name.trim().slice(0, 2).toUpperCase() || "OS";
}

function productImageAlt(product: Product) {
  return `รูปเมนู ${product.name}`;
}

function RoleCapabilityBar({
  role,
  planName,
  canManageCatalog,
  canUseQrOrdering,
  canUseStock,
}: {
  role: Role;
  planName: BillingPlan;
  canManageCatalog: boolean;
  canUseQrOrdering: boolean;
  canUseStock: boolean;
}) {
  const items = [
    { label: "แก้เมนู", on: canManageCatalog, reason: "ต้องมีสิทธิ์ catalog.manage" },
    { label: "เปิด QR", on: canUseQrOrdering, reason: "ต้องใช้แพ็กเกจ Premium ขึ้นไป" },
    { label: "สต็อก", on: canUseStock, reason: "ต้องใช้แพ็กเกจ Standard ขึ้นไป" },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 font-bold text-teal-800">
        Role: {ROLE_LABELS[role]}
      </span>
      <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-bold text-slate-700">
        Plan: {PLAN_LABELS[planName]}
      </span>
      {items.map((item) => (
        <span
          key={item.label}
          title={item.on ? "พร้อมใช้งาน" : item.reason}
          className={`rounded-md border px-2.5 py-1 font-medium ${
            item.on
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-slate-200 bg-slate-100 text-slate-500"
          }`}
        >
          {item.on ? "เปิด" : "ล็อก"} {item.label}
        </span>
      ))}
    </div>
  );
}

function ProductImage({ product }: { product: Product }) {
  // รูปลิงก์เสีย/ถูกบล็อกข้ามโดเมน → โชว์ตัวย่อแทนข้อความ alt ที่ล้นการ์ด (แบบเดียวกับ POS)
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (product.imageUrl && failedUrl !== product.imageUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={product.imageUrl}
        alt={productImageAlt(product)}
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

// ─── Small reusable pieces ────────────────────────────────────────

function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1.5">
      {message}
    </p>
  );
}

function NoticeBanner({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-xs text-emerald-700" aria-live="polite">
      {message}
    </p>
  );
}

function InputField({
  label,
  name,
  defaultValue,
  required,
  type = "text",
  placeholder,
  min,
  step,
}: {
  label: string;
  name: string;
  defaultValue?: string | number;
  required?: boolean;
  type?: string;
  placeholder?: string;
  min?: string;
  step?: string;
}) {
  return (
    <div className="space-y-1">
      <label className="block text-xs font-medium text-gray-700">
        {label}
        {required && <span className="text-red-600 ml-0.5">*</span>}
      </label>
      <input
        name={name}
        type={type}
        defaultValue={defaultValue}
        required={required}
        placeholder={placeholder}
        min={min}
        step={step}
        className="w-full px-2.5 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-gray-400"
      />
    </div>
  );
}

// ─── Category panel forms ─────────────────────────────────────────

function AddCategoryForm({
  onDone,
  onCancel,
  savedText,
}: {
  onDone: () => void;
  onCancel: () => void;
  /** ฟอร์มยังเปิดค้างหลังบันทึก (รอรายการหมวดใหม่) → ล็อกปุ่มกันสร้างซ้ำ และบอกว่าบันทึกแล้ว */
  savedText?: string;
}) {
  const [saved, setSaved] = useState(false);
  const [state, formAction, isPending] = useActionState(
    async (prev: { error: string | null }, fd: FormData) => {
      const res = await createCategoryAction(prev, fd);
      if (!res.error) {
        if (savedText) setSaved(true);
        onDone();
      }
      return res;
    },
    { error: null },
  );

  return (
    <form action={formAction} className="space-y-3">
      <ErrorBanner message={state.error} />
      {saved && <p role="status" className="text-sm text-green-700">{savedText}</p>}
      <InputField label="ชื่อหมวดหมู่" name="name" required />
      <InputField label="คำอธิบาย" name="description" placeholder="ไม่บังคับ" />
      <div className="flex gap-2 pt-1">
        <Button
          type="submit"
          loading={isPending}
          disabled={saved}
          loadingText="กำลังบันทึก..."
          className="flex-1 py-1.5 text-sm font-medium text-white bg-gray-900 rounded hover:bg-gray-700 disabled:opacity-50 transition-colors"
        >
          บันทึก
        </Button>
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 py-1.5 text-sm text-gray-600 border border-gray-300 rounded hover:bg-gray-50 transition-colors"
        >
          ยกเลิก
        </button>
      </div>
    </form>
  );
}

function EditCategoryForm({
  category,
  onDone,
  onCancel,
}: {
  category: Category;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [state, formAction, isPending] = useActionState(
    async (prev: { error: string | null }, fd: FormData) => {
      const res = await updateCategoryAction(category.id, prev, fd);
      if (!res.error) onDone();
      return res;
    },
    { error: null },
  );

  return (
    <form action={formAction} className="space-y-3">
      <ErrorBanner message={state.error} />
      <InputField label="ชื่อหมวดหมู่" name="name" defaultValue={category.name} required />
      <InputField
        label="คำอธิบาย"
        name="description"
        defaultValue={category.description}
        placeholder="ไม่บังคับ"
      />
      <div className="flex gap-2 pt-1">
        <Button
          type="submit"
          loading={isPending}
          loadingText="กำลังบันทึก..."
          className="flex-1 py-1.5 text-sm font-medium text-white bg-gray-900 rounded hover:bg-gray-700 disabled:opacity-50 transition-colors"
        >
          บันทึก
        </Button>
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 py-1.5 text-sm text-gray-600 border border-gray-300 rounded hover:bg-gray-50 transition-colors"
        >
          ยกเลิก
        </button>
      </div>
    </form>
  );
}

// ─── Product panel form ───────────────────────────────────────────

const productSaveLost = (e: unknown): ProductFormResult => ({
  error: connectionErrorText(e, "เชื่อมต่อไม่ได้ ข้อมูลที่กรอกยังอยู่ ตรวจในรายการสินค้าก่อนบันทึกอีกครั้ง"),
});

/** เพิ่มครัว/บาร์จากในฟอร์มสินค้า — ไม่ต้องออกไปหน้าตั้งค่าแล้วกรอกสินค้าใหม่ */
function QuickAddStation({
  empty,
  onAdded,
}: {
  empty: boolean;
  onAdded: (station: { id: string; name: string }) => void;
}) {
  const [open, setOpen] = useState(empty);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startAdding] = useTransition();

  function add() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("กรุณาใส่ชื่อครัว/บาร์");
      return;
    }
    setError(null);
    startAdding(async () => {
      const fd = new FormData();
      fd.append("name", trimmed);
      const res: Awaited<ReturnType<typeof saveStationAction>> = await saveStationAction(fd).catch((e: unknown) => ({
        error: connectionErrorText(e),
      }));
      if (res.error || !res.id) {
        setError(
          res.error?.startsWith("Missing permission")
            ? "คุณไม่มีสิทธิ์เพิ่มครัว/บาร์ ให้เจ้าของร้านเพิ่มที่ ตั้งค่า → ครัว"
            : (res.error ?? "เพิ่มครัว/บาร์ไม่สำเร็จ"),
        );
        return;
      }
      onAdded({ id: res.id, name: trimmed });
      setName("");
      setOpen(false);
    });
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 text-sm font-semibold text-gray-700 underline">
        + เพิ่มครัว/บาร์ใหม่
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-2.5">
      {empty && (
        <p className="text-xs text-amber-900">ยังไม่มีครัว/บาร์ สินค้า QR ต้องผูกครัว/บาร์ก่อนจึงจะขึ้นในเมนูลูกค้า</p>
      )}
      <div className="flex gap-2">
        <input
          aria-label="ชื่อครัว/บาร์ใหม่"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            // Enter ในช่องนี้ = เพิ่มครัว ไม่ใช่บันทึกสินค้า
            e.preventDefault();
            if (!pending) add();
          }}
          placeholder="เช่น ครัวร้อน, บาร์น้ำ"
          className="min-h-11 min-w-0 flex-1 rounded border border-gray-300 bg-white px-2.5 text-sm"
        />
        <Button type="button" variant="secondary" loading={pending} loadingText="กำลังเพิ่ม..." onClick={add} className="min-h-11 shrink-0">
          เพิ่ม
        </Button>
      </div>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

function ProductForm({
  product,
  categories,
  defaultCategoryId,
  canUseQrOrdering,
  kitchenStations,
  storeId,
  organizationId,
  onSubmit,
  onCancel,
  isPending,
  result,
}: {
  product?: Product;
  categories: Category[];
  defaultCategoryId?: string;
  canUseQrOrdering: boolean;
  kitchenStations: { id: string; name: string }[];
  storeId: string;
  organizationId: string;
  onSubmit: (fd: FormData) => void;
  onCancel: () => void;
  isPending: boolean;
  result: ProductFormResult;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [, startSubmit] = useTransition();
  const [stationId, setStationId] = useState(product?.kitchenStationId ?? "");
  const [addedStations, setAddedStations] = useState<{ id: string; name: string }[]>([]);
  const stations = [
    ...kitchenStations,
    ...addedStations.filter((added) => !kitchenStations.some((station) => station.id === added.id)),
  ];
  // บันทึกไม่ผ่าน → พาไปช่องที่ผิดทันที (ข้อความติดอยู่บนสุดของฟอร์มเสมอ เห็นได้บนมือถือ)
  useEffect(() => {
    if (!result.error) return;
    const field = result.field ? formRef.current?.querySelector<HTMLElement>(`[name="${result.field}"]`) : null;
    if (!field) return;
    field.scrollIntoView({ block: "center" });
    field.focus({ preventScroll: true });
  }, [result]);
  const [qrOn, setQrOn] = useState(
    canUseQrOrdering ? (product?.availableForQr ?? false) : false,
  );
  const [wholesaleUnits, setWholesaleUnits] = useState<
    Array<{
      id?: string;
      name: string;
      quantity: string;
      price: string;
      priceWholesale: string;
      priceAgent: string;
      priceRegular: string;
      barcode: string;
    }>
  >(() =>
    (product?.units ?? []).map((unit) => ({
      id: unit.id,
      name: unit.name,
      quantity: String(unit.quantity),
      price: String(unit.price),
      priceWholesale: unit.priceWholesale != null ? String(unit.priceWholesale) : "",
      priceAgent: unit.priceAgent != null ? String(unit.priceAgent) : "",
      priceRegular: unit.priceRegular != null ? String(unit.priceRegular) : "",
      barcode: unit.barcode ?? "",
    })),
  );

  function patchWholesaleUnit(index: number, patch: Partial<(typeof wholesaleUnits)[number]>) {
    setWholesaleUnits((units) => units.map((unit, i) => (i === index ? { ...unit, ...patch } : unit)));
  }

  return (
    <form
      ref={formRef}
      // ใช้ onSubmit แทน action: React ล้างช่องกรอกทั้งฟอร์มหลัง action จบ แม้บันทึกไม่ผ่าน
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startSubmit(() => onSubmit(formData));
      }}
      className="relative space-y-3"
      aria-busy={isPending}
    >
      {isPending && (
        <LocalizedLoading
          variant="overlay"
          message="กำลังบันทึกสินค้า"
          detail="บันทึกเฉพาะฟอร์มสินค้า ไม่โหลดหน้าเมนูใหม่"
        />
      )}
      {result.error && (
        <p
          role="alert"
          className="sticky -top-4 z-20 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 shadow-sm"
        >
          {result.error}
        </p>
      )}
      <InputField
        label="ชื่อสินค้า"
        name="name"
        defaultValue={product?.name}
        required
        placeholder="เช่น กาแฟดำ"
      />
      <div className="space-y-1">
        <label className="block text-xs font-medium text-gray-700">
          หมวดหมู่<span className="text-red-600 ml-0.5">*</span>
        </label>
        <select
          name="categoryId"
          required
          defaultValue={product?.categoryId ?? defaultCategoryId ?? ""}
          className="w-full px-2.5 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-gray-400"
        >
          <option value="">— เลือกหมวดหมู่ —</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <InputField
        label="ราคาตั้งต้น (บาท)"
        name="basePrice"
        type="number"
        defaultValue={product?.basePrice ?? 0}
        min="0"
        step="1"
        required
      />
      <details className="rounded border border-gray-200 bg-gray-50 p-2.5" open={
        !!product?.barcode ||
        !!product?.unitLabel ||
        product?.priceWholesale != null ||
        product?.priceAgent != null ||
        product?.priceRegular != null ||
        wholesaleUnits.length > 0
      }>
        <summary className="cursor-pointer text-sm font-medium text-gray-700">
          ขายส่ง: บาร์โค้ด / ราคาหลายระดับ / หน่วยโหล-แพ็ค
        </summary>
        <input type="hidden" name="unitsJson" value={JSON.stringify(wholesaleUnits)} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <InputField
            label="บาร์โค้ดสินค้า"
            name="barcode"
            defaultValue={product?.barcode ?? ""}
            placeholder="885xxxxxxxxxx"
          />
          <InputField
            label="หน่วยนับ (ชิ้น/ขวด/ถุง)"
            name="unitLabel"
            defaultValue={product?.unitLabel ?? ""}
            placeholder="ชิ้น"
          />
          <InputField
            label="ราคาส่ง (เว้นว่าง = ราคาปลีก)"
            name="priceWholesale"
            type="number"
            defaultValue={product?.priceWholesale ?? ""}
            min="0"
            step="0.01"
          />
          <InputField
            label="ราคาตัวแทน"
            name="priceAgent"
            type="number"
            defaultValue={product?.priceAgent ?? ""}
            min="0"
            step="0.01"
          />
          <InputField
            label="ราคาลูกค้าประจำ"
            name="priceRegular"
            type="number"
            defaultValue={product?.priceRegular ?? ""}
            min="0"
            step="0.01"
          />
        </div>
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-gray-700">หน่วยแพ็ค (เช่น โหล = 12 ชิ้น ราคาเหมา)</span>
            <button
              type="button"
              className="rounded border border-gray-300 px-2 py-1 text-xs text-gray-700 hover:bg-gray-100"
              onClick={() =>
                setWholesaleUnits((units) => [
                  ...units,
                  { name: "โหล", quantity: "12", price: "", priceWholesale: "", priceAgent: "", priceRegular: "", barcode: "" },
                ])
              }
            >
              + เพิ่มหน่วย
            </button>
          </div>
          {wholesaleUnits.map((unit, index) => (
            <div key={unit.id ?? `new-${index}`} className="grid grid-cols-2 gap-2 rounded border border-gray-200 bg-white p-2 md:grid-cols-7">
              <input
                className="rounded border border-gray-300 px-2 py-1 text-sm"
                value={unit.name}
                onChange={(e) => patchWholesaleUnit(index, { name: e.target.value })}
                placeholder="ชื่อหน่วย"
              />
              <input
                className="rounded border border-gray-300 px-2 py-1 text-sm"
                value={unit.quantity}
                onChange={(e) => patchWholesaleUnit(index, { quantity: e.target.value })}
                placeholder="จำนวนชิ้น"
                inputMode="numeric"
              />
              <input
                className="rounded border border-gray-300 px-2 py-1 text-sm"
                value={unit.price}
                onChange={(e) => patchWholesaleUnit(index, { price: e.target.value })}
                placeholder="ราคาปลีก"
                inputMode="decimal"
              />
              <input
                className="rounded border border-gray-300 px-2 py-1 text-sm"
                value={unit.priceWholesale}
                onChange={(e) => patchWholesaleUnit(index, { priceWholesale: e.target.value })}
                placeholder="ราคาส่ง"
                inputMode="decimal"
              />
              <input
                className="rounded border border-gray-300 px-2 py-1 text-sm"
                value={unit.priceAgent}
                onChange={(e) => patchWholesaleUnit(index, { priceAgent: e.target.value })}
                placeholder="ราคาตัวแทน"
                inputMode="decimal"
              />
              <input
                className="rounded border border-gray-300 px-2 py-1 text-sm"
                value={unit.barcode}
                onChange={(e) => patchWholesaleUnit(index, { barcode: e.target.value })}
                placeholder="บาร์โค้ดแพ็ค"
              />
              <button
                type="button"
                className="rounded border border-red-200 px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                onClick={() => setWholesaleUnits((units) => units.filter((_, i) => i !== index))}
              >
                ลบ
              </button>
            </div>
          ))}
        </div>
      </details>
      <ImageUpload
        label="รูปเมนู (อัปโหลด — ระบบย่อขนาดอัตโนมัติ — หรือวาง URL)"
        name="imageUrl"
        defaultValue={product?.imageUrl}
        organizationId={organizationId}
        storeId={storeId}
      />
      <div className="space-y-1">
        <label className="block text-xs font-medium text-gray-700">คำอธิบาย</label>
        <textarea
          name="description"
          rows={2}
          defaultValue={product?.description}
          className="w-full px-2.5 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-gray-400 resize-none"
          placeholder="ไม่บังคับ"
        />
      </div>
      <div className="flex gap-4">
        <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
          <input
            type="checkbox"
            name="availableForPos"
            defaultChecked={product?.availableForPos ?? true}
            className="rounded border-gray-300"
          />
          POS
        </label>
        <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
          <input
            type="checkbox"
            name="availableForQr"
            checked={qrOn}
            onChange={(e) => setQrOn(e.target.checked)}
            disabled={!canUseQrOrdering}
            className="rounded border-gray-300"
          />
          QR Order
          {!canUseQrOrdering && (
            <span className="text-xs text-amber-700">(ล็อกตามแพ็กเกจ)</span>
          )}
        </label>
        {product && (
          <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              name="isActive"
              defaultChecked={product.isActive}
              className="rounded border-gray-300"
            />
            เปิดใช้งาน
          </label>
        )}
        {product && (
          <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              name="outOfStock"
              defaultChecked={product.outOfStock ?? false}
              className="rounded border-gray-300"
            />
            ของหมด (ปิดขายชั่วคราว)
          </label>
        )}
      </div>
      <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
        <input
          type="checkbox"
          name="availableOnline"
          defaultChecked={product?.availableOnline ?? true}
          className="rounded border-gray-300"
        />
        ขายในหน้าสั่งออนไลน์ (เว็บร้าน) — ไม่ติ๊ก = ขายหน้าร้าน/QR ได้ แต่ไม่ขึ้นหน้าสั่งออนไลน์
      </label>
      <div className="rounded border border-gray-200 bg-gray-50 p-2.5 space-y-2">
        <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
          <input
            type="checkbox"
            name="availableForDelivery"
            defaultChecked={product?.availableForDelivery ?? false}
            className="rounded border-gray-300"
          />
          ขายบนเดลิเวอรี (JDC)
        </label>
        <InputField
          label="ราคาเดลิเวอรี (บาท) — เว้นว่าง = ใช้ราคาหน้าร้าน"
          name="deliveryPrice"
          type="number"
          defaultValue={product?.deliveryPrice ?? ""}
          min="0"
          step="1"
        />
        <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
          <input
            type="checkbox"
            name="deliveryOutOfStock"
            defaultChecked={product?.deliveryOutOfStock ?? false}
            className="rounded border-gray-300"
          />
          ของหมดวันนี้ (ปิดขายชั่วคราวบน JDC — ยังอยู่ในเมนู)
        </label>
        <p className="text-xs text-gray-400">ติ๊กแล้วบันทึก ระบบจะดันเมนู/สถานะขึ้น JDC อัตโนมัติ</p>
      </div>
      {qrOn && (
        <div className="space-y-1">
          <label className="block text-xs font-medium text-gray-700">
            ครัว/บาร์ที่พิมพ์ออเดอร์ <span className="text-amber-700">(จำเป็นสำหรับ QR)</span>
          </label>
          {stations.length > 0 && (
            <select
              name="kitchenStationId"
              value={stationId}
              onChange={(e) => setStationId(e.target.value)}
              className="w-full rounded border border-gray-300 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-gray-400"
            >
              <option value="">— เลือกครัว/บาร์ —</option>
              {stations.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          )}
          <QuickAddStation
            empty={stations.length === 0}
            onAdded={(station) => {
              setAddedStations((prev) => [...prev, station]);
              setStationId(station.id);
            }}
          />
        </div>
      )}
      <div className="flex gap-2 pt-1">
        <Button
          type="submit"
          loading={isPending}
          loadingText="กำลังบันทึก..."
          className="flex-1 py-1.5 text-sm font-medium text-white bg-gray-900 rounded hover:bg-gray-700 disabled:opacity-50 transition-colors"
        >
          บันทึก
        </Button>
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 py-1.5 text-sm text-gray-600 border border-gray-300 rounded hover:bg-gray-50 transition-colors"
        >
          ยกเลิก
        </button>
      </div>
    </form>
  );
}

// ─── Variants sub-section ─────────────────────────────────────────

function VariantTemplatesPanel({
  variantTemplates,
  canManageCatalog,
}: {
  variantTemplates: VariantTemplate[];
  canManageCatalog: boolean;
}) {
  const [addState, addAction, addPending] = useActionState(createVariantTemplateAction, {
    error: null,
  });
  const [variantTemplateMessage, setVariantTemplateMessage] = useState<string | null>(null);
  const [deletingTemplateId, setDeletingTemplateId] = useState<string | null>(null);

  async function handleDeleteVariantTemplate(template: VariantTemplate) {
    setVariantTemplateMessage(null);
    setDeletingTemplateId(template.id);
    const result = await deleteVariantTemplateAction(template.id);
    setDeletingTemplateId(null);
    if (result.error) {
      setVariantTemplateMessage(result.error);
      return;
    }
    setVariantTemplateMessage(`ลบตัวเลือก ${template.name} แล้ว`);
  }

  return (
    <section className="mb-4 rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900">คลังตัวเลือกสินค้า</h3>
          <p className="text-xs text-slate-500">
            เพิ่มตัวเลือกกลางก่อน แล้วเลือกใช้ในแต่ละเมนู ลดการพิมพ์ซ้ำเมื่อมีหลายสินค้า
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
          {variantTemplates.length} variants
        </span>
      </div>

      {variantTemplates.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {variantTemplates.map((template) => (
            <div
              key={template.id}
              className="flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-700"
            >
              <span className="font-semibold">{template.name}</span>
              <span className="text-slate-500">{priceDeltaStr(template.priceAdjustment)}</span>
              {canManageCatalog && (
                <button
                  type="button"
                  onClick={() => { void handleDeleteVariantTemplate(template); }}
                  disabled={deletingTemplateId === template.id}
                  className="text-red-600 hover:text-red-700"
                  aria-label={`ลบตัวเลือก ${template.name}`}
                >
                  {deletingTemplateId === template.id ? "..." : "ลบ"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {canManageCatalog ? (
        <form action={addAction} className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_auto]">
          <input
            name="variantName"
            placeholder="ชื่อตัวเลือกกลาง เช่น S, M, L, เย็น, ร้อน"
            className="min-h-10 rounded-md border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
          />
          <input
            name="priceAdjustment"
            type="number"
            defaultValue={0}
            step="1"
            className="min-h-10 rounded-md border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
            placeholder="+ราคา"
          />
          <Button
            type="submit"
            loading={addPending}
            className="min-h-10 rounded-md bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-50"
          >
            เพิ่มตัวเลือก
          </Button>
          <div className="sm:col-span-3">
            <ErrorBanner message={addState.error} />
          </div>
        </form>
      ) : (
        <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500">
          ต้องมีสิทธิ์ catalog.manage เพื่อจัดการคลังตัวเลือก
        </p>
      )}
      {variantTemplateMessage && (
        <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600" aria-live="polite">
          {variantTemplateMessage}
        </p>
      )}
    </section>
  );
}

function ModifierGroupTemplateCard({
  template,
  canManageCatalog,
}: {
  template: ModifierGroupTemplate;
  canManageCatalog: boolean;
}) {
  const router = useRouter();
  const [addOptionState, addOptionAction, addOptionPending] = useActionState(
    async (prev: { error: string | null; message?: string | null }, fd: FormData) =>
      addModifierOptionTemplateAction(template.id, prev, fd),
    { error: null, message: null },
  );
  const [optionMessage, setOptionMessage] = useState<string | null>(null);
  const [optionError, setOptionError] = useState<string | null>(null);
  const [deletingOptionId, setDeletingOptionId] = useState<string | null>(null);
  const [defaultingOptionId, setDefaultingOptionId] = useState<string | null>(null);

  async function handleDeleteOption(option: ModifierGroupTemplate["options"][number]) {
    setOptionMessage(null);
    setOptionError(null);
    setDeletingOptionId(option.id);
    const result = await deleteModifierOptionTemplateAction(option.id);
    setDeletingOptionId(null);
    if (result.error) {
      setOptionError(result.error);
      return;
    }
    setOptionMessage(`ลบตัวเลือก ${option.name} แล้ว`);
  }

  async function handleDefaultOption(option: ModifierGroupTemplate["options"][number]) {
    setOptionMessage(null);
    setOptionError(null);
    setDefaultingOptionId(option.id);
    const nextDefault = !option.isDefault;
    const result = await setModifierOptionTemplateDefaultAction(option.id, nextDefault);
    setDefaultingOptionId(null);
    if (result.error) {
      setOptionError(result.error);
      return;
    }
    setOptionMessage(nextDefault ? `ตั้ง ${option.name} เป็นค่าเริ่มต้นแล้ว` : `ยกเลิกค่าเริ่มต้น ${option.name} แล้ว`);
    router.refresh();
  }

  return (
    <article className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h4 className="text-sm font-bold text-slate-900">{template.name}</h4>
          <p className="text-xs text-slate-500">
            {template.selectionType === "single" ? "เลือกได้อันเดียว" : "เลือกได้หลายอัน"}
            {template.isRequired ? " · บังคับเลือก" : ""}
          </p>
        </div>
        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-600">
          {template.options.length} ตัวเลือก
        </span>
      </div>

      {template.options.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {template.options.map((option) => (
            <span
              key={option.id}
              className="inline-flex min-h-9 items-center gap-2 rounded-full border border-slate-200 bg-white px-3 text-xs text-slate-700"
            >
              <span className="font-semibold">{option.name}</span>
              <span className="text-slate-500">{priceDeltaStr(option.priceAdjustment)}</span>
              {canManageCatalog ? (
                <>
                  <label className="inline-flex min-h-7 items-center gap-1 rounded-full bg-slate-50 px-2 text-[11px] font-semibold text-slate-600">
                    <input
                      type="checkbox"
                      checked={option.isDefault}
                      onChange={() => { void handleDefaultOption(option); }}
                      disabled={defaultingOptionId === option.id}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-slate-700 focus:ring-slate-400"
                    />
                    ค่าเริ่มต้น
                  </label>
                  <button
                    type="button"
                    onClick={() => { void handleDeleteOption(option); }}
                    disabled={deletingOptionId === option.id}
                    className="font-semibold text-red-600 hover:text-red-700 disabled:opacity-50"
                    aria-label={`ลบตัวเลือก ${option.name}`}
                  >
                    {deletingOptionId === option.id ? "..." : "ลบ"}
                  </button>
                </>
              ) : (
                option.isDefault && (
                  <span className="rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700">
                    ค่าเริ่มต้น
                  </span>
                )
              )}
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-3 rounded-md border border-dashed border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
          ยังไม่มีตัวเลือกในกลุ่มนี้
        </p>
      )}

      {canManageCatalog && (
        <form action={addOptionAction} className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_110px_130px_auto]">
          <input
            name="optionName"
            placeholder="เช่น 0%, 25%, ธรรมดา, พิเศษ"
            className="min-h-10 rounded-md border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
          />
          <input
            name="priceAdjustment"
            type="number"
            defaultValue={0}
            step="1"
            placeholder="+ราคา"
            className="min-h-10 rounded-md border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
          />
          <label className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600">
            <input type="checkbox" name="isDefault" className="rounded border-slate-300 text-slate-700 focus:ring-slate-400" />
            ค่าเริ่มต้น
          </label>
          <Button
            type="submit"
            loading={addOptionPending}
            className="min-h-10 rounded-md bg-slate-700 px-4 text-sm font-bold text-white hover:bg-slate-900 disabled:opacity-50"
          >
            เพิ่ม
          </Button>
          <div className="space-y-2 sm:col-span-4">
            <ErrorBanner message={addOptionState.error || optionError} />
            <NoticeBanner message={optionMessage || addOptionState.message} />
          </div>
        </form>
      )}
    </article>
  );
}

function ModifierGroupTemplatesPanel({
  modifierGroupTemplates,
  canManageCatalog,
}: {
  modifierGroupTemplates: ModifierGroupTemplate[];
  canManageCatalog: boolean;
}) {
  const [addState, addAction, addPending] = useActionState(createModifierGroupTemplateAction, {
    error: null,
    message: null,
  });
  const [templateMessage, setTemplateMessage] = useState<string | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [deletingTemplateId, setDeletingTemplateId] = useState<string | null>(null);

  async function handleDeleteGroupTemplate(template: ModifierGroupTemplate) {
    setTemplateMessage(null);
    setTemplateError(null);
    setDeletingTemplateId(template.id);
    const result = await deleteModifierGroupTemplateAction(template.id);
    setDeletingTemplateId(null);
    if (result.error) {
      setTemplateError(result.error);
      return;
    }
    setTemplateMessage(`ลบกลุ่มตัวเลือก ${template.name} แล้ว`);
  }

  return (
    <section className="mb-4 rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900">คลังกลุ่มตัวเลือก</h3>
          <p className="text-xs text-slate-500">
            สร้างกลุ่มก่อน เช่น ระดับความหวาน หรือ ขนาด แล้วเพิ่มตัวเลือกไว้ข้างในเพื่อเลือกใช้ในเมนู
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
          {modifierGroupTemplates.length} groups
        </span>
      </div>

      {modifierGroupTemplates.length > 0 ? (
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          {modifierGroupTemplates.map((template) => (
            <div key={template.id} className="space-y-2">
              <ModifierGroupTemplateCard
                template={template}
                canManageCatalog={canManageCatalog}
              />
              {canManageCatalog && (
                <button
                  type="button"
                  onClick={() => { void handleDeleteGroupTemplate(template); }}
                  disabled={deletingTemplateId === template.id}
                  className="min-h-10 rounded-md border border-red-200 px-3 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  {deletingTemplateId === template.id ? "กำลังลบ..." : `ลบกลุ่ม ${template.name}`}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 rounded-md border border-dashed border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-500">
          ยังไม่มีกลุ่มตัวเลือกกลาง
        </p>
      )}

      {canManageCatalog ? (
        <form action={addAction} className="mt-3 space-y-2">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_140px_auto]">
            <input
              name="groupName"
              placeholder="ชื่อกลุ่ม เช่น ระดับความหวาน, ขนาด"
              className="min-h-10 rounded-md border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
            />
            <select
              name="selectionType"
              defaultValue="single"
              className="min-h-10 rounded-md border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-slate-300"
            >
              <option value="single">อันเดียว</option>
              <option value="multiple">หลายอัน</option>
            </select>
            <Button
              type="submit"
              loading={addPending}
              className="min-h-10 rounded-md bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-50"
            >
              เพิ่มกลุ่ม
            </Button>
          </div>
          <label className="flex min-h-10 items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" name="isRequired" className="rounded border-slate-300" />
            บังคับเลือกกลุ่มนี้เมื่อสั่งสินค้า
          </label>
          <ErrorBanner message={addState.error || templateError} />
          <NoticeBanner message={templateMessage || addState.message} />
        </form>
      ) : (
        <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500">
          ต้องมีสิทธิ์ catalog.manage เพื่อจัดการคลังกลุ่มตัวเลือก
        </p>
      )}
    </section>
  );
}

function VariantsSection({
  product,
  variantTemplates,
}: {
  product: Product;
  variantTemplates: VariantTemplate[];
}) {
  const [applyState, applyAction, applyPending] = useActionState(
    async (prev: { error: string | null }, fd: FormData) => {
      return applyVariantTemplateAction(product.id, prev, fd);
    },
    { error: null },
  );
  const [, startDelete] = useTransition();

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">ตัวเลือก (Variants)</p>
      {product.variants.length > 0 && (
        <div className="divide-y divide-gray-100 border border-gray-200 rounded">
          {product.variants.map((v) => (
            <div key={v.id} className="flex items-center justify-between px-2.5 py-1.5">
              <span className="text-sm text-gray-800">{v.name}</span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500">{priceDeltaStr(v.priceAdjustment)}</span>
                <button
                  type="button"
                  onClick={() => startDelete(() => { deleteVariantAction(v.id); })}
                  className="text-xs text-red-600 hover:text-red-700"
                >
                  ลบ
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <form action={applyAction} className="flex gap-1.5">
        <select
          name="variantTemplateId"
          defaultValue=""
          disabled={variantTemplates.length === 0 || applyPending}
          className="flex-1 px-2 py-1 text-sm border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-gray-400 disabled:bg-gray-50"
        >
          <option value="">เลือกจากคลังตัวเลือก</option>
          {variantTemplates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name} ({priceDeltaStr(template.priceAdjustment)})
            </option>
          ))}
        </select>
        <input
          name="variantName"
          placeholder="ชื่อตัวเลือก (เช่น S, L)"
          className="hidden"
        />
        <input
          name="priceAdjustment"
          type="number"
          defaultValue={0}
          step="1"
          className="hidden"
          placeholder="±ราคา"
        />
        <Button
          type="submit"
          loading={applyPending}
          disabled={variantTemplates.length === 0}
          className="px-2 py-1 text-sm text-white bg-gray-700 rounded hover:bg-gray-900 disabled:opacity-50"
        >
          +
        </Button>
      </form>
      {variantTemplates.length === 0 && (
        <p className="text-xs text-gray-500">เพิ่มตัวเลือกจากคลังด้านนอกก่อน แล้วค่อยเลือกใช้ในเมนูนี้</p>
      )}
      <ErrorBanner message={applyState.error} />
    </div>
  );
}

// ─── Modifier groups sub-section ──────────────────────────────────

function ModifierGroupSection({ group }: { group: ModifierGroup }) {
  const router = useRouter();
  const [addOptState, addOptAction, addOptPending] = useActionState(
    async (prev: { error: string | null }, fd: FormData) =>
      addModifierOptionAction(group.id, prev, fd),
    { error: null },
  );
  const [, startDelete] = useTransition();
  const [defaultingOptionId, setDefaultingOptionId] = useState<string | null>(null);
  const [defaultMessage, setDefaultMessage] = useState<string | null>(null);
  const [defaultError, setDefaultError] = useState<string | null>(null);

  async function handleDefaultOption(option: ModifierGroup["options"][number]) {
    setDefaultMessage(null);
    setDefaultError(null);
    setDefaultingOptionId(option.id);
    const nextDefault = !option.isDefault;
    const result = await setModifierOptionDefaultAction(option.id, nextDefault);
    setDefaultingOptionId(null);
    if (result.error) {
      setDefaultError(result.error);
      return;
    }
    setDefaultMessage(nextDefault ? `ตั้ง ${option.name} เป็นค่าเริ่มต้นแล้ว` : `ยกเลิกค่าเริ่มต้น ${option.name} แล้ว`);
    router.refresh();
  }

  return (
    <div className="border border-gray-200 rounded p-2 space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-gray-700">
          {group.name}
          <span className="ml-1 text-gray-400 font-normal">
            ({group.selectionType === "single" ? "เลือกอันเดียว" : "หลายอัน"}
            {group.isRequired ? ", บังคับ" : ""})
          </span>
        </span>
        <button
          type="button"
          onClick={() => startDelete(() => { deleteModifierGroupAction(group.id); })}
          className="text-xs text-red-600 hover:text-red-700"
        >
          ลบกลุ่ม
        </button>
      </div>
      {group.options.map((opt) => (
        <div key={opt.id} className="flex flex-wrap items-center justify-between gap-y-1 pl-2">
          <span className="text-xs text-gray-700">{opt.name}</span>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <OptionRecipeButton optionId={opt.id} optionName={opt.name} groupName={group.name} />
            <span className="text-xs text-gray-500">{priceDeltaStr(opt.priceAdjustment)}</span>
            <label className="inline-flex min-h-7 items-center gap-1 rounded-full bg-gray-50 px-2 text-[11px] font-medium text-gray-600">
              <input
                type="checkbox"
                checked={opt.isDefault}
                onChange={() => { void handleDefaultOption(opt); }}
                disabled={defaultingOptionId === opt.id}
                className="h-3.5 w-3.5 rounded border-gray-300 text-gray-700 focus:ring-gray-400"
              />
              ค่าเริ่มต้น
            </label>
            <button
              type="button"
              onClick={() => startDelete(() => { deleteModifierOptionAction(opt.id); })}
              className="text-xs text-red-400 hover:text-red-600"
            >
              ลบ
            </button>
          </div>
        </div>
      ))}
      <form action={addOptAction} className="grid gap-1.5 pt-0.5 sm:grid-cols-[minmax(0,1fr)_72px_120px_auto]">
        <input
          name="optionName"
          placeholder="ชื่อตัวเลือก"
          className="min-h-8 px-2 py-1 text-xs border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-gray-400"
        />
        <input
          name="priceAdjustment"
          type="number"
          defaultValue={0}
          step="1"
          className="min-h-8 px-2 py-1 text-xs border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-gray-400"
        />
        <label className="inline-flex min-h-8 items-center justify-center gap-1 rounded border border-gray-300 bg-white px-2 text-xs text-gray-600">
          <input type="checkbox" name="isDefault" className="rounded border-gray-300 text-gray-700 focus:ring-gray-400" />
          ค่าเริ่มต้น
        </label>
        <Button
          type="submit"
          loading={addOptPending}
          className="px-2 py-1 text-xs text-white bg-gray-600 rounded hover:bg-gray-800 disabled:opacity-50"
        >
          +
        </Button>
      </form>
      <ErrorBanner message={addOptState.error || defaultError} />
      <NoticeBanner message={defaultMessage} />
    </div>
  );
}

function ModifierGroupsSection({
  product,
  modifierGroupTemplates,
}: {
  product: Product;
  modifierGroupTemplates: ModifierGroupTemplate[];
}) {
  const [selection, setSelection] = useState<{ productId: string; ids: string[] }>({
    productId: product.id,
    ids: [],
  });
  const selectedTemplateIds = selection.productId === product.id ? selection.ids : [];
  const [applyState, applyAction, applyPending] = useActionState(
    async (prev: { error: string | null; message?: string | null }, fd: FormData) => {
      const result = await applyModifierGroupTemplateAction(product.id, prev, fd);
      if (!result.error) setSelection({ productId: product.id, ids: [] });
      return result;
    },
    { error: null, message: null },
  );
  const existingGroupNames = new Set(
    product.modifierGroups.map((group) => group.name.trim().toLowerCase()),
  );
  const selectableTemplateIds = modifierGroupTemplates
    .filter((template) => template.options.length > 0)
    .filter((template) => !existingGroupNames.has(template.name.trim().toLowerCase()))
    .map((template) => template.id);
  const selectedCount = selectedTemplateIds.filter((id) => selectableTemplateIds.includes(id)).length;

  function toggleTemplateSelection(templateId: string) {
    setSelection((current) => {
      const currentIds = current.productId === product.id ? current.ids : [];
      return {
        productId: product.id,
        ids: currentIds.includes(templateId)
          ? currentIds.filter((id) => id !== templateId)
          : [...currentIds, templateId],
      };
    });
  }

  function clearTemplateSelection() {
    setSelection({ productId: product.id, ids: [] });
  }

  function selectAllTemplateOptions() {
    setSelection({ productId: product.id, ids: selectableTemplateIds });
  }

  function toggleAllTemplateOptions() {
    if (selectedCount === selectableTemplateIds.length) {
      clearTemplateSelection();
    } else {
      selectAllTemplateOptions();
    }
  }

  function handleTemplateSubmit() {
    if (selectedCount === 0) return;
    setSelection((current) =>
      current.productId === product.id
        ? current
        : { productId: product.id, ids: [] },
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">กลุ่มตัวเลือก</p>
      {product.modifierGroups.length > 0 ? (
        product.modifierGroups.map((g) => (
          <ModifierGroupSection key={g.id} group={g} />
        ))
      ) : (
        <p className="rounded border border-dashed border-gray-200 px-2.5 py-2 text-xs text-gray-500">
          ยังไม่มีกลุ่มตัวเลือกในเมนูนี้
        </p>
      )}
      <form action={applyAction} onSubmit={handleTemplateSubmit} className="space-y-2">
        <div className="rounded border border-gray-200 bg-white p-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-gray-600">เลือกกลุ่มตัวเลือกจากคลังได้หลายกลุ่ม</p>
            {selectableTemplateIds.length > 1 && (
              <button
                type="button"
                onClick={toggleAllTemplateOptions}
                disabled={applyPending}
                className="rounded border border-gray-200 px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                {selectedCount === selectableTemplateIds.length ? "ล้าง" : "เลือกทั้งหมด"}
              </button>
            )}
          </div>
          {modifierGroupTemplates.length > 0 ? (
            <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
              {modifierGroupTemplates.map((template) => {
                const isAlreadyAdded = existingGroupNames.has(template.name.trim().toLowerCase());
                const isEmpty = template.options.length === 0;
                const isDisabled = applyPending || isAlreadyAdded || isEmpty;
                const checked = !isDisabled && selectedTemplateIds.includes(template.id);
                return (
                  <label
                    key={template.id}
                    className={`flex min-h-10 items-center gap-2 rounded border px-2 py-1.5 text-xs ${
                      isDisabled
                        ? "border-gray-100 bg-gray-50 text-gray-400"
                        : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
                    }`}
                  >
                    <input
                      type="checkbox"
                      name="modifierGroupTemplateId"
                      value={template.id}
                      checked={checked}
                      disabled={isDisabled}
                      onChange={() => toggleTemplateSelection(template.id)}
                      className="h-4 w-4 rounded border-gray-300 text-gray-800 focus:ring-gray-500"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-gray-800">{template.name}</span>
                      <span className="text-gray-500">
                        {template.options.length} ตัวเลือก
                        {isAlreadyAdded ? " · อยู่ในเมนูแล้ว" : ""}
                        {isEmpty ? " · เพิ่มตัวเลือกก่อน" : ""}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-gray-500">เพิ่มกลุ่มตัวเลือกจากคลังด้านนอกก่อน แล้วค่อยเลือกใช้ในเมนูนี้</p>
          )}
        </div>
        <Button
          type="submit"
          loading={applyPending}
          loadingText="กำลังเพิ่ม..."
          disabled={selectedCount === 0}
          title="เพิ่มกลุ่มที่เลือก"
          className="min-h-10 w-full rounded bg-gray-700 px-3 py-2 text-sm font-semibold text-white hover:bg-gray-900 disabled:opacity-50"
        >
          {`+ เพิ่มที่เลือก${selectedCount > 0 ? ` (${selectedCount})` : ""}`}
        </Button>
      </form>
      <ErrorBanner message={applyState.error} />
      <NoticeBanner message={applyState.message} />
    </div>
  );
}

// ─── Catalog dialog ────────────────────────────────────────────────

function CatalogDialog({
  mode,
  selectedCategory,
  selectedProduct,
  categories,
  variantTemplates,
  modifierGroupTemplates,
  canUseQrOrdering,
  kitchenStations,
  storeId,
  organizationId,
  onClose,
}: {
  mode: PanelMode;
  selectedCategory: Category | null;
  selectedProduct: Product | null;
  categories: Category[];
  variantTemplates: VariantTemplate[];
  modifierGroupTemplates: ModifierGroupTemplate[];
  canUseQrOrdering: boolean;
  kitchenStations: { id: string; name: string }[];
  storeId: string;
  organizationId: string;
  onClose: () => void;
}) {
  const [addProductState, addProductAction, addProductPending] = useActionState(
    async (prev: ProductFormResult, fd: FormData): Promise<ProductFormResult> => {
      const res = await createProductAction(prev, fd).catch(productSaveLost);
      if (!res.error) onClose();
      return res;
    },
    { error: null } as ProductFormResult,
  );

  const [editProductState, editProductAction, editProductPending] = useActionState(
    async (prev: ProductFormResult, fd: FormData): Promise<ProductFormResult> => {
      if (!selectedProduct) return prev;
      const res = await updateProductAction(selectedProduct.id, prev, fd).catch(productSaveLost);
      if (!res.error) onClose();
      return res;
    },
    { error: null } as ProductFormResult,
  );

  const titles: Record<PanelMode, string> = {
    closed: "",
    "add-category": "เพิ่มหมวดหมู่",
    "edit-category": "แก้ไขหมวดหมู่",
    "add-product": "เพิ่มสินค้า",
    "edit-product": "แก้ไขสินค้า",
  };

  // ร้านใหม่ยังไม่มีหมวด แต่สินค้าต้องมีหมวด — ให้ตั้งหมวดแรกก่อน แล้วฟอร์มสินค้าขึ้นต่อเองเมื่อรายการหมวดมาถึง
  const needsFirstCategory = mode === "add-product" && categories.length === 0;
  const isProductDialog = (mode === "add-product" && !needsFirstCategory) || mode === "edit-product";

  return (
    <ModalDialog
      open={mode !== "closed"}
      title={needsFirstCategory ? "ตั้งหมวดหมู่ก่อนเพิ่มสินค้า" : titles[mode]}
      onClose={onClose}
      size={isProductDialog ? "lg" : "sm"}
    >
      {mode === "add-category" && (
        <AddCategoryForm onDone={onClose} onCancel={onClose} />
      )}
      {mode === "edit-category" && selectedCategory && (
        <EditCategoryForm category={selectedCategory} onDone={onClose} onCancel={onClose} />
      )}
      {needsFirstCategory && (
        <div className="space-y-3">
          <p className="text-sm text-gray-700">สินค้าทุกชิ้นต้องอยู่ในหมวด เช่น อาหารจานเดียว เครื่องดื่ม บันทึกแล้วไปกรอกสินค้าต่อได้เลย</p>
          <AddCategoryForm onDone={() => undefined} onCancel={onClose} savedText="บันทึกหมวดแล้ว กำลังเปิดฟอร์มสินค้า…" />
        </div>
      )}
      {mode === "add-product" && !needsFirstCategory && (
        <ProductForm
          categories={categories}
          defaultCategoryId={selectedCategory?.id ?? (categories.length === 1 ? categories[0].id : undefined)}
          canUseQrOrdering={canUseQrOrdering}
          kitchenStations={kitchenStations}
          storeId={storeId}
          organizationId={organizationId}
          onSubmit={addProductAction}
          onCancel={onClose}
          isPending={addProductPending}
          result={addProductState}
        />
      )}
      {mode === "edit-product" && selectedProduct && (
        <>
          <ProductForm
            product={selectedProduct}
            categories={categories}
            canUseQrOrdering={canUseQrOrdering}
            kitchenStations={kitchenStations}
            storeId={storeId}
            organizationId={organizationId}
            onSubmit={editProductAction}
            onCancel={onClose}
            isPending={editProductPending}
            result={editProductState}
          />
          <hr className="border-gray-100" />
          <VariantsSection product={selectedProduct} variantTemplates={variantTemplates} />
          <hr className="border-gray-100" />
          <ModifierGroupsSection
            product={selectedProduct}
            modifierGroupTemplates={modifierGroupTemplates}
          />
          <ConsignmentSourcingLink productId={selectedProduct.id} />
        </>
      )}
    </ModalDialog>
  );
}

function BranchCopyPanel({
  products,
  branchStores,
  storeId,
  canManageCatalog,
  canUseMultiBranch,
}: {
  products: Product[];
  branchStores: Store[];
  storeId: string;
  canManageCatalog: boolean;
  canUseMultiBranch: boolean;
}) {
  const targetStores = branchStores.filter((store) => store.id !== storeId && store.isActive);
  const [state, formAction, isPending] = useActionState(copyProductsAcrossBranchesAction, {
    error: null,
    message: null,
  });
  const disabled =
    !canManageCatalog || !canUseMultiBranch || products.length === 0 || targetStores.length === 0 || isPending;

  return (
    <section className="relative mb-4 rounded-lg border border-slate-200 bg-white p-3" aria-busy={isPending}>
      {isPending && (
        <LocalizedLoading
          variant="overlay"
          message="กำลังคัดลอกสินค้าไปสาขา"
          detail="คัดลอกเฉพาะรายการที่เลือก เมนูหน้านี้ยังดูได้"
        />
      )}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900">คัดลอกสินค้าไปสาขา</h3>
          <p className="text-xs text-slate-500">
            {canUseMultiBranch
              ? "ใช้เมนูชุดเดียวกันข้ามสาขาได้ แต่ปลายทางยังแก้ราคาและตัวเลือกเองได้"
              : "ฟีเจอร์นี้ต้องใช้แพ็กเกจที่รองรับหลายสาขา"}
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
          {targetStores.length} สาขาปลายทาง
        </span>
      </div>

      <form action={formAction} className="mt-3 grid gap-3 xl:grid-cols-[1fr_1fr]">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-600">สินค้า</p>
          <div className="max-h-52 space-y-1 overflow-y-auto rounded border border-slate-200 bg-slate-50 p-2">
            {products.length > 0 ? (
              products.map((product) => (
                <label
                  key={product.id}
                  className="flex items-center gap-2 rounded bg-white px-2 py-1.5 text-xs text-slate-700"
                >
                  <input
                    type="checkbox"
                    name="productIds"
                    value={product.id}
                    disabled={disabled}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span className="min-w-0 flex-1 truncate">{product.name}</span>
                  <span className="tabular-nums text-slate-500">{priceStr(product.basePrice)}</span>
                </label>
              ))
            ) : (
              <p className="px-2 py-3 text-xs text-slate-500">ยังไม่มีสินค้าให้คัดลอก</p>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600">สาขาปลายทาง</p>
            <div className="grid gap-1 sm:grid-cols-2">
              {targetStores.length > 0 ? (
                targetStores.map((store) => (
                  <label
                    key={store.id}
                    className="flex items-center gap-2 rounded border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
                  >
                    <input
                      type="checkbox"
                      name="targetStoreIds"
                      value={store.id}
                      disabled={disabled}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    <span className="min-w-0 truncate">{store.name}</span>
                  </label>
                ))
              ) : (
                <p className="rounded border border-dashed border-slate-200 px-2 py-3 text-xs text-slate-500">
                  ยังไม่มีสาขาอื่นในองค์กรนี้
                </p>
              )}
            </div>
          </div>

          <fieldset className="space-y-1">
            <legend className="text-xs font-semibold text-slate-600">นโยบายราคา</legend>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="radio" name="priceMode" value="copy" defaultChecked disabled={disabled} />
              คัดลอกราคาเหมือนต้นทาง
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="radio" name="priceMode" value="preserve" disabled={disabled} />
              คงราคาสาขาปลายทาง
            </label>
          </fieldset>

          <fieldset className="space-y-1">
            <legend className="text-xs font-semibold text-slate-600">สินค้าที่มีอยู่แล้ว</legend>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="radio" name="duplicateMode" value="skip" defaultChecked disabled={disabled} />
              ข้ามสินค้าที่เชื่อมโยงแล้ว
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="radio" name="duplicateMode" value="update" disabled={disabled} />
              อัปเดตข้อมูล แต่คงราคาตาม policy
            </label>
          </fieldset>

          <ErrorBanner message={state.error} />
          <NoticeBanner message={state.message} />
          <Button
            type="submit"
            loading={isPending}
            loadingText="กำลังคัดลอก..."
            disabled={disabled}
            className="min-h-10 rounded-md bg-teal-700 px-4 text-sm font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            คัดลอกสินค้าไปสาขา
          </Button>
        </div>
      </form>
    </section>
  );
}

function CatalogToolsDialogs({
  products,
  branchStores,
  storeId,
  variantTemplates,
  modifierGroupTemplates,
  canManageCatalog,
  canUseMultiBranch,
}: {
  products: Product[];
  branchStores: Store[];
  storeId: string;
  variantTemplates: VariantTemplate[];
  modifierGroupTemplates: ModifierGroupTemplate[];
  canManageCatalog: boolean;
  canUseMultiBranch: boolean;
}) {
  const [dialogMode, setDialogMode] = useState<ToolDialogMode>("closed");
  const targetStores = branchStores.filter((store) => store.id !== storeId && store.isActive);
  const dialogTitle =
    dialogMode === "branch-copy"
      ? "คัดลอกสินค้าไปสาขา"
      : dialogMode === "variant-templates"
        ? "คลังตัวเลือกสินค้า"
        : dialogMode === "modifier-group-templates"
          ? "คลังกลุ่มตัวเลือก"
          : "เครื่องมือเมนูสินค้า";

  return (
    <>
      <section className="mb-4 rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-col gap-3 @6xl:flex-row @6xl:items-center @6xl:justify-between">
          <div className="shrink-0">
            <h3 className="text-sm font-bold text-slate-900">เครื่องมือเมนูสินค้า</h3>
            <p className="text-xs text-slate-500">
              เปิดเฉพาะงานที่ต้องใช้ เพื่อให้หน้าเมนูสินค้าอ่านง่ายขึ้น
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 @md:grid-cols-2 @3xl:grid-cols-3 @6xl:grid-cols-6">
            <a
              href="/pos/display"
              className="min-h-10 rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-center text-sm font-bold text-orange-800 hover:bg-orange-100"
            >
              เปิดจอคู่ POS
            </a>
            <a
              href="/pos/grocery"
              className="min-h-10 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-center text-sm font-bold text-sky-800 hover:bg-sky-100"
            >
              เปิด Grocery POS
            </a>
            <a
              href="/pos/grocery/display"
              className="min-h-10 rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-center text-sm font-bold text-orange-800 hover:bg-orange-100"
            >
              เปิดจอคู่ Grocery
            </a>
            <button
              type="button"
              onClick={() => setDialogMode("branch-copy")}
              className="min-h-10 rounded-md border border-teal-200 bg-teal-50 px-3 text-sm font-bold text-teal-800 hover:bg-teal-100"
            >
              เปิดคัดลอกสินค้าไปสาขา
              <span className="ml-2 rounded-full bg-white/80 px-2 py-0.5 text-xs text-teal-700">
                {targetStores.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDialogMode("variant-templates")}
              className="min-h-10 rounded-md border border-slate-200 bg-slate-50 px-3 text-sm font-bold text-slate-700 hover:bg-slate-100"
            >
              เปิดคลังตัวเลือกสินค้า
              <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs text-slate-500">
                {variantTemplates.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDialogMode("modifier-group-templates")}
              className="min-h-10 rounded-md border border-slate-200 bg-slate-50 px-3 text-sm font-bold text-slate-700 hover:bg-slate-100"
            >
              เปิดคลังกลุ่มตัวเลือก
              <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-xs text-slate-500">
                {modifierGroupTemplates.length}
              </span>
            </button>
          </div>
        </div>
      </section>

      <ModalDialog
        open={dialogMode !== "closed"}
        title={dialogTitle}
        size={dialogMode === "branch-copy" || dialogMode === "modifier-group-templates" ? "xl" : "lg"}
        onClose={() => setDialogMode("closed")}
      >
        {dialogMode === "branch-copy" && (
          <BranchCopyPanel
            products={products}
            branchStores={branchStores}
            storeId={storeId}
            canManageCatalog={canManageCatalog}
            canUseMultiBranch={canUseMultiBranch}
          />
        )}
        {dialogMode === "variant-templates" && (
          <VariantTemplatesPanel
            variantTemplates={variantTemplates}
            canManageCatalog={canManageCatalog}
          />
        )}
        {dialogMode === "modifier-group-templates" && (
          <ModifierGroupTemplatesPanel
            modifierGroupTemplates={modifierGroupTemplates}
            canManageCatalog={canManageCatalog}
          />
        )}
      </ModalDialog>
    </>
  );
}

// ─── Main component ───────────────────────────────────────────────

export function CatalogManager({
  categories,
  products,
  branchStores,
  variantTemplates,
  modifierGroupTemplates,
  role,
  storeName,
  storeId,
  organizationId,
  planName,
  canManageCatalog,
  canUseMultiBranch,
  canUseQrOrdering,
  canUseStock,
  kitchenStations,
  optionRecipe,
  consignmentEnabled = false,
}: Props) {
  const [panelMode, setPanelMode] = useState<PanelMode>("closed");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    categories[0]?.id ?? null,
  );
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedCategoryForPanel, setSelectedCategoryForPanel] = useState<Category | null>(null);
  const [, startDelete] = useTransition();
  const [toggleError, setToggleError] = useState<string | null>(null);
  const { confirm, confirmDialog } = useConfirm();

  const filteredProducts = selectedCategoryId
    ? products.filter((p) => p.categoryId === selectedCategoryId)
    : products;

  const currentCategory = categories.find((c) => c.id === selectedCategoryId) ?? null;
  // Derive from latest props so edit panel reflects server-rendered data after mutations
  const selectedProduct = selectedProductId ? (products.find((p) => p.id === selectedProductId) ?? null) : null;
  const activeProducts = products.filter((p) => p.isActive).length;
  const qrProducts = products.filter((p) => p.availableForQr).length;
  const posProducts = products.filter((p) => p.availableForPos).length;

  function categoryCount(categoryId: string) {
    return products.filter((p) => p.categoryId === categoryId).length;
  }

  function openAddCategory() {
    if (!canManageCatalog) return;
    setSelectedCategoryForPanel(null);
    setSelectedProductId(null);
    setPanelMode("add-category");
  }

  function openEditCategory(cat: Category) {
    if (!canManageCatalog) return;
    setSelectedCategoryForPanel(cat);
    setSelectedProductId(null);
    setPanelMode("edit-category");
  }

  function openAddProduct() {
    if (!canManageCatalog) return;
    setSelectedCategoryForPanel(currentCategory);
    setSelectedProductId(null);
    setPanelMode("add-product");
  }

  function openEditProduct(p: Product) {
    if (!canManageCatalog) return;
    setSelectedCategoryForPanel(null);
    setSelectedProductId(p.id);
    setPanelMode("edit-product");
  }

  function closePanel() {
    setPanelMode("closed");
    setSelectedProductId(null);
    setSelectedCategoryForPanel(null);
  }

  async function handleDeleteCategory(id: string) {
    if (!canManageCatalog) return;
    const ok = await confirm({
      title: "ลบหมวดหมู่",
      message: "ลบหมวดหมู่นี้? สินค้าในหมวดจะต้องย้ายหมวดก่อน",
      confirmLabel: "ลบหมวดหมู่",
      danger: true,
    });
    if (!ok) return;
    startDelete(() => { deleteCategoryAction(id); });
  }

  async function handleDeleteProduct(id: string) {
    if (!canManageCatalog) return;
    const ok = await confirm({
      title: "ลบสินค้า",
      message: "ลบสินค้านี้?",
      confirmLabel: "ลบสินค้า",
      danger: true,
    });
    if (!ok) return;
    startDelete(() => { deleteProductAction(id); });
  }

  function handleToggleActive(p: Product) {
    if (!canManageCatalog) return;
    startDelete(async () => {
      const res = await toggleProductAvailabilityAction(p.id, { isActive: !p.isActive });
      if (res.error) setToggleError(res.error);
    });
  }

  function handleToggleStock(p: Product) {
    if (!canManageCatalog) return;
    startDelete(async () => {
      const res = await toggleProductAvailabilityAction(p.id, { outOfStock: !(p.outOfStock ?? false) });
      if (res.error) setToggleError(res.error);
    });
  }

  return (
    <ConsignmentLinkProvider enabled={consignmentEnabled}>
    <OptionRecipeProvider data={optionRecipe} products={products}>
    <div className="flex min-h-full flex-col">
      <div className="border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-teal-700">Catalog Workbench</p>
            <h1 className="mt-1 text-xl font-bold text-slate-950">เมนูสินค้า</h1>
            <p className="mt-1 text-sm text-slate-500">
              {storeName} · {categories.length} หมวดหมู่ · {products.length} สินค้า
            </p>
          </div>
          <RoleCapabilityBar
            role={role}
            planName={planName}
            canManageCatalog={canManageCatalog}
            canUseQrOrdering={canUseQrOrdering}
            canUseStock={canUseStock}
          />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          {[
            ["สินค้าใช้งาน", activeProducts],
            ["เปิดขาย POS", posProducts],
            ["เปิด QR", qrProducts],
            ["หมวดที่เลือก", filteredProducts.length],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-500">{label}</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-slate-950">{value}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-0 md:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="min-w-0 border-b border-slate-200 bg-white md:border-b-0 md:border-r">
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">หมวดหมู่</span>
            <button
              onClick={openAddCategory}
              disabled={!canManageCatalog}
              title={canManageCatalog ? "เพิ่มหมวดหมู่" : "ต้องมีสิทธิ์แก้เมนู"}
              className="min-h-9 rounded-md border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              เพิ่ม
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto px-3 pb-3 md:block md:space-y-1 md:overflow-visible">
            <button
              type="button"
              onClick={() => setSelectedCategoryId(null)}
              className={`min-h-11 shrink-0 rounded-md px-3 text-left text-sm md:w-full ${
                selectedCategoryId === null
                  ? "bg-teal-50 font-bold text-teal-800"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              ทั้งหมด <span className="text-xs text-slate-400">({products.length})</span>
            </button>
            {categories.map((cat) => (
              <div
                key={cat.id}
                className={`group flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-md px-3 md:w-full ${
                  cat.id === selectedCategoryId ? "bg-teal-50" : "hover:bg-slate-50"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-sm font-medium text-slate-800">{cat.name}</span>
                  <span className="text-xs text-slate-400">{categoryCount(cat.id)} สินค้า</span>
                </button>
                {/* จอสัมผัส (iPad) ไม่มี hover — ซ่อนปุ่มรอ hover เฉพาะอุปกรณ์ที่มีเมาส์ */}
                {canManageCatalog && (
                  <div className="flex gap-1 opacity-100 [@media(hover:hover)]:md:opacity-0 [@media(hover:hover)]:md:group-hover:opacity-100 [@media(hover:hover)]:md:group-focus-within:opacity-100">
                    <button
                      type="button"
                      onClick={() => openEditCategory(cat)}
                      className="rounded px-1.5 py-1 text-xs text-slate-500 hover:bg-white hover:text-slate-900"
                    >
                      แก้
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(cat.id)}
                      className="rounded px-1.5 py-1 text-xs text-red-600 hover:bg-red-50"
                    >
                      ลบ
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </aside>

        {/* pb-24 บนมือถือ: ปุ่มลอยผู้ช่วยมุมขวาล่างไม่บังการ์ดแถวสุดท้าย */}
        <section className="@container min-w-0 bg-slate-50 p-4 pb-24 md:pb-4">
          <CatalogToolsDialogs
            products={products}
            branchStores={branchStores}
            storeId={storeId}
            variantTemplates={variantTemplates}
            modifierGroupTemplates={modifierGroupTemplates}
            canManageCatalog={canManageCatalog}
            canUseMultiBranch={canUseMultiBranch}
          />
          <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-950">
                {currentCategory?.name ?? "สินค้าทั้งหมด"}
              </h2>
              <p className="text-xs text-slate-500">
                รูปสินค้าในหน้านี้จะถูกใช้ต่อใน POS และ QR ordering
              </p>
            </div>
            <button
              onClick={openAddProduct}
              disabled={!canManageCatalog}
              title={canManageCatalog ? "เพิ่มสินค้า" : "ต้องมีสิทธิ์ catalog.manage"}
              className="min-h-11 rounded-md bg-slate-950 px-4 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              เพิ่มสินค้า
            </button>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              ยังไม่มีสินค้าในหมวดนี้
            </div>
          ) : (
            /* แบบเดียวกับหน้า POS: มือถือ/พื้นที่แคบ 2 คอลัมน์ (เดิม 1 = เห็นทีละชิ้น)
               กว้าง ≥ 512px เติมคอลัมน์ตามความกว้างการ์ดขั้นต่ำ 180px (ปุ่ม 4 ปุ่มยังไม่เบียด) */
            <div className="grid grid-cols-2 gap-2 @lg:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] @lg:gap-3">
              {filteredProducts.map((p) => (
                <article key={p.id} className="@container/card min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <div className="aspect-[4/3] overflow-hidden border-b border-slate-100">
                    <ProductImage product={p} />
                  </div>
                  <div className="space-y-2.5 p-2 @lg:space-y-3 @lg:p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="line-clamp-2 text-sm font-bold text-slate-950">{p.name}</h3>
                        <p className="mt-1 text-sm font-bold tabular-nums text-slate-800">
                          {priceStr(p.basePrice)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className={`rounded-md px-2 py-1 text-xs font-bold ${
                          p.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                        }`}>
                          {p.isActive ? "เปิด" : "ปิด"}
                        </span>
                        {p.outOfStock && (
                          <span className="rounded-md bg-rose-50 px-2 py-1 text-xs font-bold text-rose-700">
                            ของหมด
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-xs">
                      {/* อยู่แถวป้ายที่ขึ้นบรรทัดใหม่ได้ — เดิมอยู่คอลัมน์ขวาที่ไม่ยุบ ดันชื่อสินค้าจนหายบนการ์ดแคบ */}
                      {p.availableOnline === false && (
                        <span className="rounded border border-slate-200 bg-slate-100 px-2 py-1 font-bold text-slate-600">
                          ไม่ขายออนไลน์
                        </span>
                      )}
                      <span className={`rounded border px-2 py-1 ${
                        p.availableForPos ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-400"
                      }`}>
                        POS {p.availableForPos ? "เปิด" : "ปิด"}
                      </span>
                      <span
                        title={canUseQrOrdering ? undefined : "QR Ordering ถูกล็อกตามแพ็กเกจ"}
                        className={`rounded border px-2 py-1 ${
                          p.availableForQr && canUseQrOrdering
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-slate-200 text-slate-400"
                        }`}
                      >
                        QR {p.availableForQr && canUseQrOrdering ? "เปิด" : "ปิด/ล็อก"}
                      </span>
                      <span className="rounded border border-slate-200 px-2 py-1 text-slate-500">
                        {p.variants.length} size
                      </span>
                      <span className="rounded border border-slate-200 px-2 py-1 text-slate-500">
                        {p.modifierGroups.length} opt
                      </span>
                    </div>
                    {canManageCatalog ? (
                      <div className="space-y-2">
                        {/* การ์ดแคบกว่า 160px (จอ 320) ปุ่มเรียงลง ไม่ให้ "ปิดใช้งาน" หักสองบรรทัด */}
                        <div className="flex flex-col gap-1.5 @min-[160px]/card:flex-row @min-[160px]/card:gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(p)}
                            className={`min-h-10 flex-1 whitespace-nowrap rounded-md border px-2 text-xs font-bold ${
                              p.isActive
                                ? "border-slate-200 text-slate-600 hover:bg-slate-50"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            }`}
                          >
                            {p.isActive ? "ปิดใช้งาน" : "เปิดใช้งาน"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStock(p)}
                            className={`min-h-10 flex-1 whitespace-nowrap rounded-md border px-2 text-xs font-bold ${
                              p.outOfStock
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                : "border-rose-200 text-rose-600 hover:bg-rose-50"
                            }`}
                          >
                            {p.outOfStock ? "มีของแล้ว" : "ของหมด"}
                          </button>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => openEditProduct(p)}
                            className="min-h-10 flex-1 rounded-md border border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50"
                          >
                            แก้ไข
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p.id)}
                            className="min-h-10 rounded-md border border-red-200 px-3 text-sm font-bold text-red-600 hover:bg-red-50"
                          >
                            ลบ
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500">
                        โหมดอ่านอย่างเดียวสำหรับ role นี้
                      </p>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <CatalogDialog
        mode={panelMode}
        selectedCategory={selectedCategoryForPanel}
        selectedProduct={selectedProduct}
        categories={categories}
        variantTemplates={variantTemplates}
        modifierGroupTemplates={modifierGroupTemplates}
        canUseQrOrdering={canUseQrOrdering}
        kitchenStations={kitchenStations}
        storeId={storeId}
        organizationId={organizationId}
        onClose={closePanel}
      />

      {/* เดิมใช้ window.alert ซึ่งไม่เด้งบน WebView ของแอปมือถือ = ผู้ใช้ไม่เห็น error เลย */}
      {toggleError && (
        <div className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <span>{toggleError}</span>
            <button
              type="button"
              onClick={() => setToggleError(null)}
              className="text-red-400 transition-colors hover:text-red-700"
              aria-label="ปิดข้อความ"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {confirmDialog}
    </div>
    </OptionRecipeProvider>
    </ConsignmentLinkProvider>
  );
}
