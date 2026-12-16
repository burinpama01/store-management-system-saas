import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  canSwitchFulfillmentRole,
  canSwitchToDelivery,
  nextStatuses,
  parseLatLngText,
  riderJobStage,
  statusAfterSwitchToDelivery,
} from "@/modules/online-orders/core";

const read = (p: string) => readFileSync(p, "utf8");

describe("เปลี่ยนรับที่ร้าน → ส่งถึงบ้าน", () => {
  it("เฉพาะผู้จัดการ/เจ้าของ (รวม admin/super_admin) — แคชเชียร์/พนักงานไม่ได้", () => {
    for (const r of ["owner", "admin", "super_admin", "manager"]) expect(canSwitchFulfillmentRole(r)).toBe(true);
    for (const r of ["cashier", "staff", null, undefined, ""]) expect(canSwitchFulfillmentRole(r)).toBe(false);
  });

  it("เฉพาะรับที่ร้านที่ยังไม่ส่งมอบ", () => {
    for (const status of ["paid", "cod_pending", "accepted", "preparing", "ready"] as const) {
      expect(canSwitchToDelivery({ fulfillment: "pickup", status })).toBe(true);
      expect(canSwitchToDelivery({ fulfillment: "delivery", status })).toBe(false);
    }
    for (const status of ["completed", "refund_pending", "refunded", "expired", "awaiting_payment", "delivery_failed"] as const) {
      expect(canSwitchToDelivery({ fulfillment: "pickup", status })).toBe(false);
    }
  });

  it("พร้อมรับที่ร้าน → กลับเป็นกำลังทำ แล้วคนส่งกดรับงานได้", () => {
    expect(statusAfterSwitchToDelivery("ready")).toBe("preparing");
    expect(statusAfterSwitchToDelivery("accepted")).toBe("accepted");
    expect(statusAfterSwitchToDelivery("paid")).toBe("paid");
    const after = statusAfterSwitchToDelivery("ready");
    expect(nextStatuses(after, "delivery")).toContain("out_for_delivery");
    expect(riderJobStage({ fulfillment: "delivery", status: after, riderUserId: null, paymentMethod: "beam", billClosed: true })).toBe("claimable");
  });

  it("ก่อนร้านรับ: จ่ายแล้ว = คนส่งเห็นแบบรอร้าน, เก็บปลายทางรอรับ = ยังไม่เห็น", () => {
    const base = { fulfillment: "delivery" as const, riderUserId: null };
    expect(riderJobStage({ ...base, status: statusAfterSwitchToDelivery("paid") })).toBe("awaiting_shop");
    expect(riderJobStage({ ...base, status: statusAfterSwitchToDelivery("cod_pending") })).toBeNull();
    expect(riderJobStage({ ...base, status: "accepted", paymentMethod: "cod", billClosed: false })).toBe("claimable");
  });

  it("อ่านพิกัดจากตัวเลข/ลิงก์ Google Maps; ลิงก์ย่อ/ข้อความมั่ว = null", () => {
    expect(parseLatLngText("13.7563, 100.5018")).toEqual({ lat: 13.7563, lng: 100.5018 });
    expect(parseLatLngText("https://www.google.com/maps/place/x/@13.75,100.49,17z")).toEqual({ lat: 13.75, lng: 100.49 });
    expect(parseLatLngText("https://maps.google.com/?q=13.7%2C100.5")).toEqual({ lat: 13.7, lng: 100.5 });
    expect(parseLatLngText("https://maps.app.goo.gl/abc123")).toBeNull();
    expect(parseLatLngText("95, 100")).toBeNull();
    expect(parseLatLngText("%E0%")).toBeNull();
    expect(parseLatLngText("")).toBeNull();
  });

  it("server: เช็กสิทธิ์ role + CAS สถานะ/รับที่ร้าน + log", () => {
    const src = read("src/app/(dashboard)/website/orders/actions.ts");
    const fn = src.slice(src.indexOf("export async function switchOnlineOrderToDeliveryAction"));
    expect(fn).toMatch(/canSwitchFulfillmentRole\(g\.resolved\.role\)/);
    expect(fn).toMatch(/\.eq\("status", order\.status\)/);
    expect(fn).toMatch(/\.eq\("fulfillment", "pickup"\)/);
    expect(fn).toMatch(/"switchToDelivery"/);
    expect(fn).toMatch(/pickup_at: null/);
    expect(fn).toMatch(/if \(!settings\.deliveryEnabled\)/);
    expect(fn).not.toMatch(/delivery_fee|total:/);
  });

  it("หน้าสั่งออนไลน์: ปุ่มแสดงเฉพาะผู้มีสิทธิ์", () => {
    expect(read("src/app/(dashboard)/website/orders/OnlineOrdersBoard.tsx")).toMatch(/props\.canSwitchFulfillment && canSwitchToDelivery\(o\)/);
    expect(read("src/app/(dashboard)/website/orders/page.tsx")).toMatch(/canSwitchFulfillment=\{canSwitchFulfillmentRole\(resolved\.role\)\}/);
  });
});
