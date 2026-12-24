"use client";

import type { BillLineDraft, FormIngredient } from "@/modules/purchasing/bill-draft";

const smallInput = "min-h-10 rounded-lg border border-[var(--border)] bg-white px-2 text-[16px] text-[var(--ink)]";

/** แถวเสริมใต้บรรทัดบิล: ยืนยันชื่อที่ระบบเสนอ + "1 ลัง = กี่หน่วยซื้อ" */
export function BillLineExtras({
  line,
  ingredient,
  onUnitChange,
  onPackChange,
  onConfirm,
}: {
  line: BillLineDraft;
  ingredient: FormIngredient | undefined;
  onUnitChange: (unit: string) => void;
  onPackChange: (pack: string) => void;
  onConfirm: () => void;
}) {
  const packQty = Number(line.qty) * Number(line.packSize);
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
            aria-label="ขนาดบรรจุ (กี่หน่วยซื้อ)"
            className={`${smallInput} w-24 ${line.packSize.trim() ? "" : "border-red-400"}`}
            inputMode="decimal"
            placeholder="กี่หน่วย"
            value={line.packSize}
            onChange={(e) => onPackChange(e.target.value)}
          />
          <span>
            {ingredient.purchaseUnit}
            {ingredient.usageUnit && ingredient.usagePerPurchase > 0 && ` (1 ${ingredient.purchaseUnit} = ${ingredient.usagePerPurchase.toLocaleString("th-TH")} ${ingredient.usageUnit})`}
          </span>
          {packQty > 0 && Number(line.packSize) !== 1 && (
            <span className="font-semibold text-[var(--ink)]">
              รวม {packQty.toLocaleString("th-TH", { maximumFractionDigits: 4 })} {ingredient.purchaseUnit}
            </span>
          )}
        </div>
      )}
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
