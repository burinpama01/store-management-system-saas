import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { riderJobStage } from "@/modules/online-orders/core";

const read = (p: string) => readFileSync(p, "utf8");
const job = (o: Partial<Parameters<typeof riderJobStage>[0]>) =>
  riderJobStage({ fulfillment: "delivery", status: "accepted", riderUserId: null, ...o });

describe("หน้าคนส่ง — ออเดอร์จ่ายแล้วแต่ร้านยังไม่รับ", () => {
  it("ร้านรับแล้ว/กำลังทำ + ยังไม่มีคนส่ง = กดรับงานได้", () => {
    expect(job({ status: "accepted" })).toBe("claimable");
    expect(job({ status: "preparing" })).toBe("claimable");
  });

  it("จ่าย Beam แล้ว ร้านยังไม่กดรับ = เห็นแต่กดไม่ได้", () => {
    expect(job({ status: "paid" })).toBe("awaiting_shop");
  });

  it("ไม่แสดง: รับที่ร้าน, มีคนส่งแล้ว, เก็บปลายทางรอร้านรับ, สถานะจบแล้ว", () => {
    expect(job({ status: "paid", fulfillment: "pickup" })).toBeNull();
    expect(job({ status: "accepted", fulfillment: "pickup" })).toBeNull();
    expect(job({ status: "paid", riderUserId: "u1" })).toBeNull();
    expect(job({ status: "accepted", riderUserId: "u1" })).toBeNull();
    expect(job({ status: "cod_pending" })).toBeNull();
    for (const status of ["out_for_delivery", "completed", "refund_pending", "refunded", "delivery_failed", "expired"] as const) {
      expect(job({ status })).toBeNull();
    }
  });

  it("รายการงานรอส่งใช้ riderJobStage และเรียงงานที่กดรับได้ขึ้นก่อน", () => {
    const src = read("src/app/rider/actions.ts");
    expect(src).toMatch(/\[\.\.\.claimable, \.\.\.awaitingShop\]/);
    expect(src).toMatch(/awaitingShop: stage\(o, closed\) === "awaiting_shop"/);
    expect(src).toMatch(/riderJobStage\(\{ \.\.\.o, billClosed:/);
  });

  it("server กันรับงานที่ร้านยังไม่รับ (กดผ่าน UI ไม่ได้ก็ยังกันซ้ำที่ server)", () => {
    const src = read("src/app/rider/actions.ts");
    expect(src).toMatch(/order\.status === "paid"\) return \{ ok: false, error: "ร้านยังไม่กดรับออเดอร์นี้/);
  });

  it("ปุ่มของงานรอร้านรับเป็น disabled และไม่เรียก claim", () => {
    const src = read("src/app/rider/RiderApp.tsx");
    expect(src).toMatch(/job\.awaitingShop && \(\s*<button type="button" disabled/);
    expect(src).toMatch(/!job\.mine && !job\.awaitingShop && \(/);
  });
});
