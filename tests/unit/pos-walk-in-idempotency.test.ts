/** เน็ตหลุดตอนรับเงินแล้วกดซ้ำ ต้องได้บิลเดิม — รหัสคำขอของบิลทั่วไปต้องถึงฐานข้อมูลจริง */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCart } from "@/modules/pos/cart";

const rpc = vi.fn();
vi.mock("@/server/integrations/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc }) }));

import { createWalkInOrderIds } from "@/modules/pos/order-repository";

const input = { storeId: "s", organizationId: "o", cashierId: "u", storeTimezone: "Asia/Bangkok", cart: emptyCart("s") };

describe("createWalkInOrderIds", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: "order-1", error: null });
  });

  it("มีรหัสคำขอ → ใช้ RPC ที่จำรหัส โดยไม่ผูกลูกค้า/คูปอง", async () => {
    const res = await createWalkInOrderIds(input, " key-1 ");
    expect(res.data?.id).toBe("order-1");
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(
      "create_pos_order_with_customer_rewards",
      expect.objectContaining({ p_idempotency_key: "key-1", p_customer_id: null, p_coupon_id: null, p_coupon_discount_amount: 0 }),
    );
  });

  it("ไม่มีรหัส → เส้นทางเดิม", async () => {
    await createWalkInOrderIds(input, " ");
    expect(rpc).toHaveBeenCalledWith("create_pos_order_with_items", expect.anything());
  });
});
