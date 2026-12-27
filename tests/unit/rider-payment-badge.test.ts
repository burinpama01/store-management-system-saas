import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { RIDER_PAYMENT_CLASS, riderPaymentBadge } from "@/app/rider/payment-badge";

it("บอกชัดว่าจ่ายแล้ว ต้องเก็บเท่าไหร่ หรือถือเงินสดอยู่", () => {
  expect(riderPaymentBadge({ paymentMethod: "beam", total: 250, cashHeld: null })).toEqual({ tone: "paid", text: "✅ ลูกค้าจ่ายแล้ว — ไม่ต้องเก็บเงิน" });
  expect(riderPaymentBadge({ paymentMethod: "cod", total: 1250.5, cashHeld: null })).toEqual({ tone: "collect", text: "💰 เก็บเงินลูกค้า ฿1,250.5" });
  expect(riderPaymentBadge({ paymentMethod: "cod", total: 250, cashHeld: 200 })).toEqual({ tone: "holding", text: "💵 ถือเงินสด ฿200 — คืนร้าน" });
  expect(new Set(Object.values(RIDER_PAYMENT_CLASS)).size).toBe(3);
});
it("แสดงทั้งในรายการงาน และในโหมดขับทั้งตอนวิ่งและตอนถึง", () => {
  expect(readFileSync("src/app/rider/RiderApp.tsx", "utf8").match(/riderPaymentBadge\(job\)/g)).toHaveLength(1);
  expect(readFileSync("src/app/rider/DriveMode.tsx", "utf8").match(/\{payment\.text\}/g)).toHaveLength(2);
});
