import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codRiderKey, riderSettleMessage } from "@/modules/online-orders/core";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("รับเงินคืนทั้งหมดของคนส่ง — กลุ่มคนส่ง", () => {
  it("มี user id = จัดกลุ่มตาม id แม้ชื่อต่างกัน", () => {
    expect(codRiderKey({ id: "a", riderUserId: "u1", riderName: "สมชาย" })).toBe(codRiderKey({ id: "b", riderUserId: "u1", riderName: "ชาย" }));
  });

  it("user id ต่างกัน = คนละกลุ่มแม้ชื่อซ้ำ", () => {
    expect(codRiderKey({ id: "a", riderUserId: "u1", riderName: "ชาย" })).not.toBe(codRiderKey({ id: "b", riderUserId: "u2", riderName: "ชาย" }));
  });

  it("ไม่มี id ใช้ชื่อ (ตัดช่องว่าง)", () => {
    expect(codRiderKey({ id: "a", riderUserId: null, riderName: " ชาย " })).toBe(codRiderKey({ id: "b", riderUserId: null, riderName: "ชาย" }));
  });

  it("ไม่รู้ทั้ง id และชื่อ = ไม่รวมกับใคร", () => {
    expect(codRiderKey({ id: "a", riderUserId: null, riderName: null })).not.toBe(codRiderKey({ id: "b", riderUserId: null, riderName: "" }));
  });
});

describe("settleRiderCodCashAction — ฝั่ง server", () => {
  const actions = read("src/app/(dashboard)/website/orders/actions.ts");
  const start = actions.indexOf("export async function settleRiderCodCashAction");
  const body = actions.slice(start, actions.indexOf("/** R3b: QR Beam", start));

  it("ตรวจสิทธิ์ใช้ POS และหารายการจาก server เอง (ไม่รับรายการจาก client)", () => {
    expect(start).toBeGreaterThan(0);
    expect(body).toContain('g.resolved.can("pos.use")');
    expect(body).toContain("listCodCashHeld(g.ctx.storeId");
    expect(body).toContain("codRiderKey(h) === key");
  });

  it("ใช้ขั้นรับคืนเดียวกับรายออเดอร์ และ log สรุป", () => {
    expect(body).toContain("settleOneCodCash(g, item.id)");
    expect(body).toContain('"settleRiderCodCash"');
    expect(actions).toMatch(/export async function settleCodCashAction[\s\S]*?settleOneCodCash\(g, id\)/);
  });

  it("ใบไหนล้มก็ลองใบถัดไปต่อ · จำกัดครั้งละ RIDER_SETTLE_MAX ใบ", () => {
    expect(body).not.toContain("break;");
    expect(body).toContain("all.slice(0, RIDER_SETTLE_MAX)");
    expect(actions).toContain("const RIDER_SETTLE_MAX = 30;");
  });
});

describe("ปุ่มรับทั้งหมด — หน้าจอ", () => {
  it("POS ตั๋วออนไลน์ แสดงเมื่อคนส่งค้าง > 1 ออเดอร์", () => {
    const src = read("src/app/pos/OnlineOrderTickets.tsx");
    expect(src).toContain('data-testid="cod-settle-rider-all"');
    expect(src).toContain("riderGroup.count > 1");
    expect(read("src/app/pos/PosTerminal.tsx")).toContain("cashHeld={onlineCashHeld}");
  });

  it("ขั้นปิดรอบเงินสด จัดกลุ่มตามคนส่ง", () => {
    const src = read("src/app/pos/CodCashCloseStep.tsx");
    expect(src).toContain("settleRiderCodCashAction(anchor.id)");
    expect(src).toContain('data-testid="cod-close-settle-rider-all"');
  });

  it("หน้าสั่งออนไลน์ (หลังร้าน)", () => {
    expect(read("src/app/(dashboard)/website/orders/OnlineOrdersBoard.tsx")).toContain('data-testid="cod-board-settle-rider-all"');
  });
});

describe("riderSettleMessage", () => {
  const f = (n: number) => `฿${n}`;
  it("ไม่มีใบให้รับ (อีกเครื่องรับไปแล้ว) = ไม่ใช่ล้มเหลว", () => {
    expect(riderSettleMessage({ ok: true, settledCount: 0, settledAmount: 0, error: null }, "ชาย", f)).toEqual({ tone: "ok", text: "เงินของ ชาย รับคืนครบแล้ว" });
  });
  it("ล้มทั้งหมด = แสดง error", () => {
    expect(riderSettleMessage({ ok: false, settledCount: 0, settledAmount: 0, error: "ยังไม่เปิดรอบ" }, "ชาย", f)).toEqual({ tone: "error", text: "ยังไม่เปิดรอบ" });
  });
  it("สำเร็จบางส่วน = บอกยอดที่รับแล้ว + ที่ค้าง", () => {
    const m = riderSettleMessage({ ok: false, settledCount: 2, settledAmount: 300, error: "รับไม่ครบ — ค้าง A1" }, "ชาย", f);
    expect(m.tone).toBe("error");
    expect(m.text).toContain("2 ออเดอร์ รวม ฿300");
    expect(m.text).toContain("ค้าง A1");
  });
  it("สำเร็จครบ", () => {
    expect(riderSettleMessage({ ok: true, settledCount: 3, settledAmount: 450, error: null }, "ชาย", f).tone).toBe("ok");
  });
});
