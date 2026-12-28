"use client";

import { useState } from "react";
import type { Table } from "@/modules/stores/types";
import type { FloorPlanEditorSnapshot } from "@/modules/floor-plan/types";
import { FloorPlanEditor } from "@/modules/floor-plan/FloorPlanEditor";
import { TablesManager } from "./TablesManager";

interface Props {
  tables: Table[];
  storeSlug: string;
  baseUrl: string;
  floorPlan: FloorPlanEditorSnapshot | null;
}

/** Keep both panels mounted, so switching modes doesn't discard uncommitted edits.
 * Print stays exclusively on the existing QR manager, regardless of the active tab.
 */
export function TablesSettingsTabs({ floorPlan, ...tableProps }: Props) {
  const [tab, setTab] = useState<"tables" | "floor">("tables");
  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden" role="group" aria-label="มุมมองจัดการโต๊ะ">
        {[
          { key: "tables" as const, label: "จัดการโต๊ะและ QR" },
          { key: "floor" as const, label: "แปลนร้าน" },
        ].map((item) => (
          <button type="button" key={item.key} aria-pressed={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`min-h-11 rounded-lg border px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-orange-700 ${tab === item.key ? "border-orange-700 bg-orange-50 text-orange-900" : "border-gray-300 bg-white text-gray-700"}`}
          >{item.label}</button>
        ))}
      </div>
      <div className={tab === "tables" ? "block" : "hidden print:block"}>
        <TablesManager {...tableProps} />
      </div>
      <div className={tab === "floor" ? "block print:hidden" : "hidden"}>
        {floorPlan
          ? <FloorPlanEditor tables={tableProps.tables} initialSnapshot={floorPlan} key={floorPlan.storeId} />
          : <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
            ไม่สามารถโหลดแปลนร้านได้ กรุณาโหลดหน้าใหม่ โดยการจัดการโต๊ะและ QR ยังใช้งานได้ตามปกติ
          </p>}
      </div>
    </div>
  );
}
