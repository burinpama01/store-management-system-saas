import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hourlySales } from "@/modules/reports/hourly-sales";
import { tableDisplayName } from "@/shared/utils/table-name";

describe("tableDisplayName", () => {
  it.each([
    [{ number: "2", label: "Center" }, "2 (Center)"],
    [{ number: "2", label: " Center " }, "2 (Center)"],
    [{ number: 2, label: null }, "2"],
    [{ number: "2", label: "  " }, "2"],
    [{ number: "2", label: "2" }, "2"],
    [{ number: "2", label: "โต๊ะ 2" }, "2"],
  ])("%j → %s", (table, expected) => expect(tableDisplayName(table)).toBe(expected));
});

describe("hourlySales", () => {
  const tz = "Asia/Bangkok";
  it("ไม่มียอด → ไม่มีกราฟ", () => {
    expect(hourlySales([], tz)).toEqual([]);
    expect(hourlySales([{ paid_at: "2026-12-22T02:10:00Z", total: 0 }], tz)).toEqual([]);
  });
  it("รวมยอดตามชั่วโมงของเวลาร้าน และเติม 0 ให้ชั่วโมงว่าง", () => {
    const hours = hourlySales(
      [
        { paid_at: "2026-12-22T04:59:59Z", total: "60.50" },
        { paid_at: "2026-12-22T02:10:00Z", total: 40 },
        { paid_at: "2026-12-22T02:50:00Z", total: 10 },
        { paid_at: null, total: 999 },
      ],
      tz,
    );
    expect(hours).toEqual([
      { label: "09:00", total: 50 },
      { label: "10:00", total: 0 },
      { label: "11:00", total: 60.5 },
    ]);
  });
});

it("แดชบอร์ดไม่มีตัวเลขกราฟหรือสถานะร้านที่เขียนตายตัว", () => {
  const src = readFileSync("src/app/(dashboard)/dashboard/page.tsx", "utf8");
  expect(src).not.toMatch(/spark=|กะเช้า|>เปิดร้าน<|>พร้อมขาย</);
});

describe("ป้ายแอปรุ่นใหม่", () => {
  const src = readFileSync("src/app/(dashboard)/AppUpdateNotice.tsx", "utf8");
  it("ไม่เกาะขอบล่างจอทับเมนูล่างและปุ่มผู้ช่วย", () => {
    expect(src).toContain("app-update-notice");
    expect(src).not.toMatch(/\bbottom-0\b/);
  });
  it("ใช้เฉพาะชื่อสีที่มีจริงในระบบ", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    for (const [, token] of src.matchAll(/var\((--[\w-]+)\)/g)) expect(css).toContain(`${token}:`);
  });
});
