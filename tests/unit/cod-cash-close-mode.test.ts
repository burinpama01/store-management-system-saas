import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_ONLINE_ORDER_SETTINGS, onlineOrderSettingsSchema } from "@/modules/online-orders/core";

const read = (path: string) => readFileSync(path, "utf8");

describe("ปิดรอบเงินสดขณะมีเงินสดค้างที่คนส่ง (ร้านเลือก เตือน/บล็อก)", () => {
  it("ค่าเริ่มต้น = เตือน · รับแค่ warn/block", () => {
    expect(DEFAULT_ONLINE_ORDER_SETTINGS.codCashCloseMode).toBe("warn");
    expect(onlineOrderSettingsSchema.safeParse({ ...DEFAULT_ONLINE_ORDER_SETTINGS, codCashCloseMode: "block" }).success).toBe(true);
    expect(onlineOrderSettingsSchema.safeParse({ ...DEFAULT_ONLINE_ORDER_SETTINGS, codCashCloseMode: "x" }).success).toBe(false);
  });

  it("อ่าน/บันทึกคอลัมน์ · ไม่มีคอลัมน์หรือค่าแปลก = เตือน (ไม่บล็อกร้านโดยไม่ได้ตั้ง)", () => {
    const repo = read("src/modules/online-orders/repository.ts");
    expect(repo).toContain('codCashCloseMode: data.cod_cash_close_mode === "block" ? "block" : "warn",');
    expect(repo).toContain("cod_cash_close_mode: s.codCashCloseMode,");
    expect(repo).toMatch(/export async function getCodCashCloseState[\s\S]*if \(items\.length === 0\) return \{ mode: "warn", items \};/);
    const sql = read("supabase/migrations/20261225120000_cod_collected_notification.sql");
    expect(sql).toContain("add column if not exists cod_cash_close_mode text not null default 'warn';");
    expect(sql).toContain("check (cod_cash_close_mode in ('warn', 'block'))");
    expect(read("src/app/(dashboard)/website/orders/OnlineOrderSettingsForm.tsx")).toContain('data-testid="cod-cash-close-mode"');
  });

  it("server บล็อกปิดรอบเมื่อร้านตั้งบล็อก (ก่อนเรียก RPC) · ตรวจล้ม = ไม่บล็อก · log ทุกครั้ง", () => {
    const src = read("src/app/pos/cash-actions.ts");
    const check = src.indexOf("const cod = await getCodCashCloseState(ctx.storeId)");
    const rpc = src.indexOf("const result = await closeCashSession(");
    expect(check).toBeGreaterThan(0);
    expect(rpc).toBeGreaterThan(check);
    const block = src.slice(check, rpc);
    expect(block).toContain('if (cod.mode === "block") {');
    expect(block).toContain("กด “รับเงินคืน” ให้ครบก่อนปิดรอบ");
    expect(block).toContain('return { mode: "warn" as const, items: [] as CodCashHeldItem[] };');
    expect(block).toContain('action: "closeCashSessionCodHeld"');
    expect(src).toMatch(/export async function codCashCloseStateAction[\s\S]*requirePermission\("cashflow\.record"\)/);
  });

  it("หน้าต่างปิดรอบ: รายการเงินค้าง + ปุ่มรับเงินคืน · บล็อก = ปุ่มปิดรอบกดไม่ได้", () => {
    const step = read("src/app/pos/CodCashCloseStep.tsx");
    expect(step).toContain("settleCodCashAction(item.id)");
    expect(step).toContain('onBlockedChange(res.mode === "block" && res.items.length > 0);');
    const panel = read("src/app/pos/CashSessionPanel.tsx");
    expect(panel).toContain("<CodCashCloseStep onSettled={() => router.refresh()} onBlockedChange={setCodBlocked} />");
    expect(panel).toContain("disabled={codBlocked}");
  });

  it("ตัวเลือกใช้ได้เฉพาะเมื่อเปิดเก็บปลายทาง · บันทึกรับคืนล้ม = ไม่บอกว่าสำเร็จ", () => {
    expect(read("src/app/(dashboard)/website/orders/OnlineOrderSettingsForm.tsx")).toMatch(/value=\{s\.codCashCloseMode\}\s*disabled=\{!s\.codEnabled\}/);
    const actions = read("src/app/(dashboard)/website/orders/actions.ts");
    expect(actions).toMatch(/if \(settleErr\) \{[\s\S]*?return \{ ok: false, amount, orderCode: order\.orderCode, error: "ปิดบิลแล้ว แต่บันทึกรับเงินคืนไม่สำเร็จ/);
  });
});
