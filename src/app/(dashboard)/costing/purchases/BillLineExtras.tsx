"use client";

import type { BillLineDraft, FormIngredient } from "@/modules/purchasing/bill-draft";
import { sizeUnitOf, sizeUnitsFor, sizeWarning, type SizeUnit } from "@/modules/purchasing/bill-units";

const smallInput = "min-h-10 rounded-lg border border-[var(--border)] bg-white px-2 text-[16px] text-[var(--ink)]";
const number = (value: number, digits = 4) => value.toLocaleString("th-TH", { maximumFractionDigits: digits });

/** แถวเสริมใต้บรรทัดบิล: ยืนยันชื่อที่ระบบเสนอ + ขนาดตามที่เขียนบนขวด (มล./ลิตร กรัม/กก.) หรือ "1 ลัง = กี่หน่วยซื้อ" */
export function BillLineExtras({
  line,
  ingredient,
  sizes,
  onUnitChange,
  onSizeChange,
  onPickSize,
  onConfirm,
}: {
  line: BillLineDraft;
  ingredient: FormIngredient | undefined;
  /** ขนาดที่เคยซื้อของวัตถุดิบนี้ */
  sizes: Array<{ billUnit: string; packSize: number }>;
  onUnitChange: (unit: string) => void;
  onSizeChange: (size: string, unit: SizeUnit | "") => void;
  onPickSize: (known: { billUnit: string; packSize: number }) => void;
  onConfirm: () => void;
}) {
  const packQty = Number(line.qty) * Number(line.packSize);
  const units = ingredient ? sizeUnitsFor(ingredient).filter((unit) => unit !== sizeUnitOf(ingredient.purchaseUnit)) : [];
  const value = line.sizeUnit ? (line.size ?? "") : line.packSize;
  // กรอกเป็นลิตรหรือ กก. ตรง ๆ (หน่วยซื้อ) ก็เตือนแบบเดียวกัน
  const unusual = ingredient ? sizeWarning(Number(value), (line.sizeUnit || sizeUnitOf(ingredient.purchaseUnit)) ?? "มล.") : null;
  const lineTotal = Number(line.lineTotal);
  return (
    <>
      {ingredient && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
          <span>1</span>
          <input
            aria-label="หน่วยบนบิล"
            className={`${smallInput} w-24`}
            maxLength={30}
            placeholder={ingredient.purchaseUnit || "หน่วย"}
            value={line.billUnit}
            onChange={(e) => onUnitChange(e.target.value)}
          />
          <span>=</span>
          <input
            aria-label={units.length > 0 ? "ขนาดบรรจุต่อ 1 หน่วยบนบิล" : "ขนาดบรรจุ (กี่หน่วยซื้อ)"}
            className={`${smallInput} w-24 ${line.packSize.trim() ? "" : "border-red-400"}`}
            inputMode="decimal"
            placeholder="ขนาด"
            value={value}
            onChange={(e) => onSizeChange(e.target.value, line.sizeUnit ?? "")}
          />
          {units.length > 0 ? (
            <select aria-label="หน่วยของขนาด" className={smallInput} value={line.sizeUnit ?? ""} onChange={(e) => onSizeChange(value, e.target.value as SizeUnit | "")}>
              <option value="">{ingredient.purchaseUnit}</option>
              {units.map((unit) => (
                <option key={unit} value={unit}>{unit}</option>
              ))}
            </select>
          ) : (
            <span>
              {ingredient.purchaseUnit}
              {ingredient.usageUnit && ingredient.usagePerPurchase > 0 && ` (1 ${ingredient.purchaseUnit} = ${number(ingredient.usagePerPurchase)} ${ingredient.usageUnit})`}
            </span>
          )}
          {packQty > 0 && ingredient.usagePerPurchase > 0 && (
            <span className="font-semibold text-[var(--ink)]">
              รวม {number(packQty * ingredient.usagePerPurchase, 2)} {ingredient.usageUnit}
              {lineTotal > 0 && ` ตก ${number(lineTotal / packQty, 2)} บาท/${ingredient.purchaseUnit}`}
            </span>
          )}
        </div>
      )}
      {ingredient && sizes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
          <span>เคยซื้อ</span>
          {sizes.map((known) => (
            <button key={`${known.billUnit}-${known.packSize}`} type="button" className="min-h-9 rounded-full border border-[var(--border)] px-3 text-[var(--ink)]" onClick={() => onPickSize(known)}>
              {known.billUnit}
              {/\d/.test(known.billUnit) ? "" : ` = ${number(known.packSize)} ${ingredient.purchaseUnit}`}
            </button>
          ))}
        </div>
      )}
      {unusual && <p role="alert" className="text-sm text-amber-900">{unusual}</p>}
      {line.needsConfirm && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-amber-900">
          <span>ผู้ขายรายนี้ยังไม่เคยใช้ชื่อนี้ — ระบบเสนอจากชื่อที่คล้ายกัน</span>
          <button type="button" className="btn-secondary min-h-10 text-sm" onClick={onConfirm}>ถูกต้อง</button>
        </div>
      )}
    </>
  );
}

/** ข้อควรตรวจก่อนบันทึก (บิลซ้ำ / ราคากระโดด) — ยังไม่บันทึกจนกว่าจะกดยืนยัน */
export function BillWarnings({ warnings, busy, onConfirm, onCancel }: { warnings: string[]; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  if (warnings.length === 0) return null;
  return (
    <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="font-semibold">ยังไม่ได้บันทึก — ตรวจก่อน</p>
      <ul className="list-disc space-y-1 pl-5">
        {warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        <button type="button" className="btn-secondary min-h-11" disabled={busy} onClick={onCancel}>กลับไปแก้</button>
        <button type="button" className="btn-primary min-h-11" disabled={busy} onClick={onConfirm}>ตรวจแล้ว บันทึกเลย</button>
      </div>
    </div>
  );
}
