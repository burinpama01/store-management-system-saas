import { beforeEach, expect, it, vi } from "vitest";

const find = vi.hoisted(() => vi.fn());
vi.mock("@/modules/payments/repository", async (orig) => ({ ...(await orig<object>()), findGatewayPaymentByReference: find }));

import { createTrueMoneyManualPending } from "@/modules/payments/service";

const input = { organizationId: "o", storeId: "s", orderId: "b", amountMajor: 40, actorUserId: "u" };
const row = (id: string, status: string) => ({ data: { id, status, amount: 40, injectedEmvPayload: "qr" }, error: null });

beforeEach(() => find.mockReset());

it("ลองซ้ำบิลเดิม → ใช้รายการรอจ่ายเดิม", async () => {
  find.mockResolvedValue(row("g1", "PENDING"));
  expect(await createTrueMoneyManualPending(input)).toMatchObject({ ok: true, payment: { id: "g1" } });
  expect(find).toHaveBeenCalledWith("s", "tm_manual:s:b:40.00");
});

it.each(["CANCELLED", "EXPIRED", "FAILED"])("รายการเดิม %s → ไม่หยิบมาใช้ ไปรายการถัดไป", async (status) => {
  find.mockResolvedValueOnce(row("g1", status)).mockResolvedValueOnce(row("g2", "PENDING"));
  expect(await createTrueMoneyManualPending(input)).toMatchObject({ ok: true, payment: { id: "g2" } });
  expect(find).toHaveBeenLastCalledWith("s", "tm_manual:s:b:40.00:g1");
});
