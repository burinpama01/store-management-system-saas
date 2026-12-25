import { beforeEach, expect, it, vi } from "vitest";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/server/integrations/supabase/server", () => {
  const query = { select: () => query, eq: () => query, maybeSingle: () => read() };
  return { createSupabaseServiceClient: async () => ({ from: () => query }) };
});

import { getOrganizationBillingState, readBillingStateStrict } from "@/modules/billing/billing-service";
import { DEFAULT_BILLING_STATE } from "@/modules/billing/types";

beforeEach(() => { read.mockReset(); });

it("อ่านไม่สำเร็จ: ตัวเดิมยังคืน null เหมือนก่อน · ตัวใหม่คืน null = ให้ลองใหม่", async () => {
  read.mockResolvedValue({ data: null, error: { message: "timeout" } });
  expect(await getOrganizationBillingState("o1")).toBeNull();
  expect(await readBillingStateStrict("o1")).toBeNull();
});

it("ฐานข้อมูลโยน error: ตัวเดิมยังโยนต่อ · ตัวใหม่คืน null", async () => {
  read.mockRejectedValue(new Error("network"));
  await expect(getOrganizationBillingState("o2")).rejects.toThrow("network");
  expect(await readBillingStateStrict("o2")).toBeNull();
});

it("ร้านที่ไม่มีแถวแพ็กเกจจริง ยังเป็นแพ็กเกจฟรี", async () => {
  read.mockResolvedValue({ data: null, error: null });
  expect(await getOrganizationBillingState("o3")).toBeNull();
  expect(await readBillingStateStrict("o3")).toEqual(DEFAULT_BILLING_STATE);
});

it("อ่านได้ปกติ ได้ค่าเดียวกันทั้งสองตัว", async () => {
  read.mockResolvedValue({ data: { plan: "enterprise", status: "active", current_period_end: null, cancel_at_period_end: false, trial_end: null }, error: null });
  const strict = await readBillingStateStrict("o4");
  expect(strict).toMatchObject({ plan: "enterprise", status: "active" });
  expect(await getOrganizationBillingState("o4")).toEqual(strict);
});
