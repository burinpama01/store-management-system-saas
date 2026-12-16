import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ONLINE_ORDER_STATUSES, canTransition, nextStatuses, undoStatus } from "@/modules/online-orders/core";

const read = (p: string) => readFileSync(p, "utf8");

describe("ย้อนสถานะออนไลน์ที่กดเร็วไป", () => {
  it("รับที่ร้าน: พร้อมรับ → กำลังทำ ได้", () => {
    expect(undoStatus("ready", "pickup")).toBe("preparing");
    expect(canTransition("ready", "preparing", "pickup", "beam")).toBe(true);
    expect(canTransition("ready", "preparing", "pickup", "cod")).toBe(true);
  });

  it("ย้อนได้แค่ขั้นเดียวนี้ — สถานะอื่นทุกตัวไม่มีทางย้อน", () => {
    for (const status of ONLINE_ORDER_STATUSES) {
      for (const fulfillment of ["pickup", "delivery"] as const) {
        if (status === "ready" && fulfillment === "pickup") continue;
        expect(undoStatus(status, fulfillment)).toBeNull();
      }
    }
  });

  it("ไม่ย้อนสถานะที่แตะเงิน/คนส่งแล้ว", () => {
    expect(canTransition("completed", "ready", "pickup")).toBe(false);
    expect(canTransition("completed", "out_for_delivery", "delivery")).toBe(false);
    expect(canTransition("out_for_delivery", "preparing", "delivery")).toBe(false);
    expect(canTransition("refunded", "refund_pending", "pickup")).toBe(false);
    expect(canTransition("accepted", "paid", "pickup")).toBe(false);
  });

  it("ปุ่มเดินหน้าเดิมไม่เปลี่ยน (ปุ่มย้อนแยกออกมา ไม่ปนกับ nextStatuses)", () => {
    expect(nextStatuses("ready", "pickup")).toEqual(["completed"]);
  });

  it("server log การย้อน + หน้าจอทั้งสองมีปุ่มย้อน", () => {
    expect(read("src/modules/online-orders/transition-service.ts")).toMatch(/"undoOnlineOrderStatus"/);
    expect(read("src/app/(dashboard)/website/orders/OnlineOrdersBoard.tsx")).toMatch(
      /o\.paymentMethod === "cod" \|\| o\.billClosed \? undoStatus\(o\.status, o\.fulfillment\) : null/,
    );
    const pos = read("src/app/pos/OnlineOrderTickets.tsx");
    // POS: บิล Beam ยังไม่ปิด = ห้ามขยับสถานะทั้งเดินหน้าและถอยหลัง
    expect(pos).toMatch(/const undoTo = billPending \? null : undoStatus\(order\.status, order\.fulfillment\)/);
  });
});
