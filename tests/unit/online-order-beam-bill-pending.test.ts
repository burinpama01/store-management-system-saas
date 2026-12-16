import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BEAM_BILL_REQUIRED_STATUSES, beamBillPending, riderJobStage } from "@/modules/online-orders/core";

const read = (p: string) => readFileSync(p, "utf8");
const pending = (o: Partial<Parameters<typeof beamBillPending>[0]>) =>
  beamBillPending({ paymentMethod: "beam", status: "accepted", billClosed: false, ...o });

describe("ออเดอร์จ่าย Beam ล่วงหน้า — บิลยังไม่ปิดห้ามเลื่อนสถานะ", () => {
  it("หลังรับทุกสถานะ + บิลยังไม่ปิด = ค้าง", () => {
    for (const status of ["accepted", "preparing", "ready", "out_for_delivery", "completed"] as const) {
      expect(pending({ status })).toBe(true);
      expect(pending({ status, billClosed: true })).toBe(false);
    }
  });

  it("ไม่ใช้กับเก็บปลายทาง (บิลเปิดค้างจนรับเงินเป็นเรื่องปกติ) และสถานะก่อนรับ/ยกเลิก", () => {
    expect(pending({ paymentMethod: "cod", status: "out_for_delivery" })).toBe(false);
    for (const status of ["paid", "refund_pending", "refunded", "expired", "delivery_failed"] as const) {
      expect(pending({ status })).toBe(false);
    }
    expect(BEAM_BILL_REQUIRED_STATUSES).not.toContain("refunded");
  });

  it("server กันทุกหน้า: transition-service เช็กบิล paid ก่อนเลื่อนสถานะ Beam + log", () => {
    const src = read("src/modules/online-orders/transition-service.ts");
    expect(src).toMatch(/order\.paymentMethod === "beam" && BEAM_BILL_REQUIRED_STATUSES\.includes\(to\)/);
    expect(src).toMatch(/billPaid = bill\?\.status === "paid"/);
    expect(src).toMatch(/"beamBillPendingBlocked"/);
  });

  it("ปิดบิลอีกครั้งได้ทุกสถานะหลังรับ (Beam) โดยไม่เปลี่ยนสถานะ", () => {
    const src = read("src/app/(dashboard)/website/orders/actions.ts");
    expect(src).toMatch(/order\.status !== "accepted" && !\(order\.paymentMethod === "beam" && BEAM_BILL_REQUIRED_STATUSES\.includes\(order\.status\)\)/);
  });

  it("หน้าสั่งออนไลน์: ซ่อนปุ่มเลื่อน/ย้อนเมื่อบิลค้าง, มีปุ่มปิดบิล, ไม่ย้ายไปแท็บเสร็จแล้ว", () => {
    const src = read("src/app/(dashboard)/website/orders/OnlineOrdersBoard.tsx");
    expect(src).toMatch(/\(beamBillPending\(o\) \? \[\] : nextStatuses\(/);
    expect(src).toMatch(/const back = beamBillPending\(o\) \? null : undoStatus/);
    expect(src).toMatch(/onClick=\{\(\) => closeBill\(o\)\}/);
    expect(src).toMatch(/!o\.codCashPending && !beamBillPending\(o\)/);
  });

  it("หน้าคนส่ง: Beam รับแล้วแต่บิลค้าง = รอร้าน (กดรับไม่ได้) · บิลปิดแล้ว/เก็บปลายทาง = กดรับได้", () => {
    const base = { fulfillment: "delivery" as const, riderUserId: null };
    expect(riderJobStage({ ...base, status: "accepted", paymentMethod: "beam", billClosed: false })).toBe("awaiting_shop");
    expect(riderJobStage({ ...base, status: "preparing", paymentMethod: "beam", billClosed: false })).toBe("awaiting_shop");
    expect(riderJobStage({ ...base, status: "accepted", paymentMethod: "beam", billClosed: true })).toBe("claimable");
    expect(riderJobStage({ ...base, status: "accepted", paymentMethod: "cod", billClosed: false })).toBe("claimable");
    const src = read("src/app/rider/actions.ts");
    expect(src).toMatch(/const closed = await closedBillIds\(g\.ctx\.storeId, delivery\)/);
    expect(src).toMatch(/แจ้งแคชเชียร์กด “ปิดบิลอีกครั้ง” ก่อน/);
  });

  it("บิลถูก void แล้ว = แจ้งชัด ไม่ปิดซ้ำวนไม่จบ", () => {
    expect(read("src/app/(dashboard)/website/orders/actions.ts")).toMatch(/billRow\?\.status === "voided"/);
  });

  it("POS: ปุ่มปิดบิลย้อนหลังสำหรับออเดอร์ที่เลยขั้นรับ (ไม่พิมพ์ตั๋วครัวซ้ำ)", () => {
    const src = read("src/app/pos/OnlineOrderTickets.tsx");
    expect(src).toMatch(/const needsLateBillClose = beamBillPending\(order\) && order\.status !== "accepted"/);
    const closeBill = src.slice(src.indexOf("const closeBill"), src.indexOf("const move ="));
    expect(closeBill).not.toMatch(/printKitchen/);
  });
});
