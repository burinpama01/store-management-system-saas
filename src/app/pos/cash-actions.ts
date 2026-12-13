"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/modules/auth/guards";
import { getCurrentUser, getUserStores, resolveCurrentStore } from "@/modules/auth/session";
import { openCashSession, closeCashSession } from "@/modules/cashflow/repository";
import { getActiveRecordToday } from "@/modules/attendance/repository";
import { getStoreLocalDate } from "@/modules/attendance/date";
import type { CashSession } from "@/modules/cashflow/types";
import { getCodCashCloseState, type CodCashHeldItem } from "@/modules/online-orders/repository";
import { logSystemEvent } from "@/modules/system/event-log";

const bahtText = (n: number) => `฿${n.toLocaleString("th-TH", { maximumFractionDigits: 2 })}`;

async function getStoreContext() {
  const user = await getCurrentUser();
  if (!user) throw new Error("ไม่มีสิทธิ์เข้าถึง");
  const { organizations, stores, memberships } = await getUserStores();
  const ctx = await resolveCurrentStore(stores, organizations, memberships);
  if (!ctx) throw new Error("ไม่พบข้อมูลร้านค้า");
  return { user, ctx };
}

function parseMoney(raw: unknown): number | null {
  const n = Math.round(parseFloat(String(raw ?? "")) * 100) / 100;
  if (isNaN(n) || n < 0 || n > 10_000_000) return null;
  return n;
}

export async function openCashSessionAction(
  openingFloat: number,
  note?: string,
): Promise<{ error: string | null }> {
  try {
    await requirePermission("cashflow.record");
    const { user, ctx } = await getStoreContext();

    // พนักงานหน้าร้าน (cashier/staff) ต้องลงชื่อเข้างานก่อนเปิดรอบเงินสด
    // (สมมาตรกับตอนออกงานที่ต้องปิดรอบก่อน) — ใช้ active record org-wide
    if (ctx.role === "cashier" || ctx.role === "staff") {
      const today = getStoreLocalDate(ctx.storeTimezone);
      const active = await getActiveRecordToday(user.id, ctx.organizationId, today);
      if (!active) return { error: "กรุณาลงชื่อเข้างานก่อนเปิดรอบเงินสด" };
    }

    const amount = parseMoney(openingFloat);
    if (amount === null) return { error: "ยอดเงินเปิดร้านไม่ถูกต้อง (0 – 10,000,000)" };
    if (note && note.length > 200) return { error: "หมายเหตุยาวเกิน 200 ตัวอักษร" };

    const result = await openCashSession(ctx.storeId, amount, note?.trim() || undefined);
    if (result.error) return { error: result.error.userMessage };

    revalidatePath("/pos", "page");
    revalidatePath("/accounting", "page");
    return { error: null };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" };
  }
}

export async function closeCashSessionAction(
  sessionId: string,
  closingCount: number,
  note?: string,
): Promise<{ error: string | null; session: CashSession | null }> {
  try {
    await requirePermission("cashflow.record");
    const { user, ctx } = await getStoreContext();

    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID_RE.test(sessionId)) return { error: "รอบเงินสดไม่ถูกต้อง", session: null };

    const amount = parseMoney(closingCount);
    if (amount === null) return { error: "ยอดเงินนับจริงไม่ถูกต้อง (0 – 10,000,000)", session: null };
    if (note && note.length > 200) return { error: "หมายเหตุยาวเกิน 200 ตัวอักษร", session: null };

    // เงินสดเก็บปลายทางค้างที่คนส่ง: ร้านตั้ง "บล็อก" = ต้องรับเงินคืนครบก่อน (ตรวจฝั่ง server — native POS ก็ผ่านทางนี้)
    // อ่านไม่ได้ = ไม่บล็อก (ห้ามให้ร้านปิดรอบไม่ได้เพราะ query ล้ม) แต่ log ไว้
    const cod = await getCodCashCloseState(ctx.storeId).catch((e: unknown) => {
      void logSystemEvent({
        level: "error",
        source: "cash-session",
        action: "closeCashSessionCodHeld",
        message: `ตรวจเงินสดค้างที่คนส่งก่อนปิดรอบไม่สำเร็จ (ปล่อยปิดรอบ): ${e instanceof Error ? e.message : String(e)}`,
        organizationId: ctx.organizationId,
        storeId: ctx.storeId,
        actorUserId: user.id,
      });
      return { mode: "warn" as const, items: [] as CodCashHeldItem[] };
    });
    if (cod.items.length > 0) {
      const total = cod.items.reduce((sum, c) => sum + c.amount, 0);
      void logSystemEvent({
        level: cod.mode === "block" ? "warn" : "info",
        source: "cash-session",
        action: "closeCashSessionCodHeld",
        message: `${cod.mode === "block" ? "บล็อกปิดรอบ" : "ปิดรอบ"}ขณะมีเงินสดค้างที่คนส่ง ${cod.items.length} ออเดอร์ ${bahtText(total)}`,
        organizationId: ctx.organizationId,
        storeId: ctx.storeId,
        actorUserId: user.id,
        context: { sessionId, mode: cod.mode, onlineOrderIds: cod.items.map((c) => c.id), total },
      });
      if (cod.mode === "block") {
        return {
          error: `ยังมีเงินสดค้างที่คนส่ง ${cod.items.length} ออเดอร์ รวม ${bahtText(total)} — กด “รับเงินคืน” ให้ครบก่อนปิดรอบ (ร้านตั้งให้บล็อก)`,
          session: null,
        };
      }
    }

    const result = await closeCashSession(sessionId, ctx.storeId, amount, note?.trim() || undefined);
    if (result.error) return { error: result.error.userMessage, session: null };

    revalidatePath("/pos", "page");
    revalidatePath("/accounting", "page");
    return { error: null, session: result.data };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "เกิดข้อผิดพลาด", session: null };
  }
}

/**
 * หน้าต่างปิดรอบ: เงินสดเก็บปลายทางที่ยังค้างที่คนส่ง + โหมดของร้าน (เตือน/บล็อก)
 * ใช้สิทธิ์เดียวกับปิดรอบ · ล้ม = คืนว่าง (ไม่ขวางการปิดรอบ ฝั่ง server ตรวจซ้ำอีกที)
 */
export async function codCashCloseStateAction(): Promise<{ mode: "warn" | "block"; items: CodCashHeldItem[]; error: string | null }> {
  try {
    await requirePermission("cashflow.record");
    const { ctx } = await getStoreContext();
    const state = await getCodCashCloseState(ctx.storeId);
    return { ...state, error: null };
  } catch (e) {
    return { mode: "warn", items: [], error: e instanceof Error ? e.message : "โหลดเงินสดค้างที่คนส่งไม่สำเร็จ" };
  }
}
