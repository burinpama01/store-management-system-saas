import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const log = vi.hoisted(() => vi.fn());
vi.mock("@/server/integrations/supabase/server", () => ({
  createSupabaseServiceClient: async () => ({ rpc }),
  createSupabaseServerClient: async () => ({ rpc }),
}));
vi.mock("@/modules/notifications/dispatcher", () => ({ notifyOwnerNow: notify }));
vi.mock("@/modules/system/event-log", () => ({ logSystemEvent: log, logActionError: log }));

import { POST } from "@/app/api/operations/cron/ingredient-alerts/route";
import { stockNoticeText, stockQty } from "@/modules/inventory/restock-message";
import { restockErrorMessage } from "@/modules/inventory/restock-repository";
import type { RestockItem, RestockOrder, StockNotice } from "@/modules/inventory/restock-types";
import { validateRestockConfig, validateRestockOrder, validateRestockSettings } from "@/modules/inventory/restock-validate";
import { isChannelOnByDefault, isPushRecipientRole } from "@/modules/notifications/types";

const cup = { purchaseUnit: "แถว", usageUnit: "ใบ", usagePerPurchase: 50 };
const item = (over: Partial<RestockItem> = {}): RestockItem & { isNew?: boolean } => ({
  ...cup,
  ingredientId: "11111111-1111-4111-8111-111111111111",
  name: "แก้ว 16 ออนซ์",
  source: "supplier",
  supplierName: null,
  leadDays: 7,
  safetyDays: 2,
  minQty: 200,
  targetQty: 400,
  lotQty: 50,
  backupNearby: false,
  backupLotQty: 50,
  backupNote: null,
  level: 150,
  low: "low",
  countedAt: null,
  dailyUse: 20,
  suggestedMin: 180,
  incomingQty: 0,
  action: "buy",
  buyQty: 250,
  short: null,
  ...over,
});
const order = (over: Partial<RestockOrder> = {}): RestockOrder => ({
  ...cup,
  orderId: "22222222-2222-4222-8222-222222222222",
  ingredientId: "11111111-1111-4111-8111-111111111111",
  name: "แก้วสกรีน",
  source: "supplier",
  supplierName: null,
  qty: 1000,
  receivedQty: 0,
  orderedOn: "2027-01-02",
  expectedOn: "2027-01-09",
  note: null,
  overdueDays: 0,
  ...over,
});

describe("จำนวนในข้อความ", () => {
  it("เต็มหน่วยซื้อ มีเศษ ไม่ถึงหน่วยซื้อ และของเหลว", () => {
    expect(stockQty(1000, cup)).toBe("20 แถว");
    expect(stockQty(560, cup)).toBe("11 แถว 10 ใบ");
    expect(stockQty(30, cup)).toBe("30 ใบ");
    expect(stockQty(6700, { purchaseUnit: "ลิตร", usageUnit: "มล.", usagePerPurchase: 1000 })).toBe("6.7 ลิตร");
    expect(stockQty(3, { purchaseUnit: "ขวด", usageUnit: "ขวด", usagePerPurchase: 1 })).toBe("3 ขวด");
  });
});

describe("ข้อความเตือน", () => {
  it("รายการเดียว: บอกยอดเหลือกับขั้นต่ำในบรรทัดเดียว", () => {
    const text = stockNoticeText({ kind: "alert", payload: { items: [item({ isNew: true } as never)] } });
    expect(text.title).toBe("วัตถุดิบใกล้หมด");
    expect(text.message).toBe("แก้ว 16 ออนซ์ ใกล้หมด เหลือ 3 แถว (ขั้นต่ำ 4 แถว)");
  });

  it("หลายรายการรวมเป็นข้อความเดียว หัวข้อบอกทั้งหมดและใกล้หมด", () => {
    const text = stockNoticeText({ kind: "alert", payload: { items: [item(), item({ name: "นม", low: "out", level: 0 })] } });
    expect(text.title).toBe("วัตถุดิบหมดและใกล้หมด");
    expect(text.message.split("\n")).toEqual(["- แก้ว 16 ออนซ์ ใกล้หมด เหลือ 3 แถว (ขั้นต่ำ 4 แถว)", "- นม หมดแล้ว"]);
  });

  it("ของจะหมดก่อนของที่สั่งมาถึง บอกจำนวนซื้อเสริมและสิ่งที่ต้องทำกับของสำรอง", () => {
    const text = stockNoticeText({
      kind: "alert",
      payload: {
        items: [{ ...item({ backupNearby: true, backupNote: "แปะสติกเกอร์", short: { orderId: "x", expectedOn: "2027-01-09", days: 3, qty: 100 } }), isNew: false }],
      },
    });
    expect(text.title).toBe("ของจะหมดก่อนของที่สั่งมาถึง");
    expect(text.message).toContain("9 ม.ค.");
    expect(text.message).toContain("ซื้อใกล้ร้านเสริม 2 แถว (แปะสติกเกอร์)");
  });

  it("แก้วสุดท้าย: บอกเมนูที่เพิ่งขาย ของที่ไม่พอ แบบอื่นที่ยังทำได้ และเมนูอื่นที่กระทบ", () => {
    const beans = { purchaseUnit: "ถุง", usageUnit: "กรัม", usagePerPurchase: 500, name: "เมล็ดกาแฟเข้ม" };
    const lastCup = { name: "อเมริกาโน่", variant: "เย็น", options: ["คั่วเข้ม"], others: [{ variant: "เย็น", options: ["คั่วกลาง"], cups: 20 }] };
    const one = (over: object) => stockNoticeText({ kind: "alert", payload: { items: [{ ...item(beans), isNew: true, low: "out", level: 0, lastCup, menus: ["อเมริกาโน่", "ลาเต้"], ...over }] } });
    expect(one({}).title).toBe("วัตถุดิบหมด");
    expect(one({}).message).toBe("อเมริกาโน่ เย็น คั่วเข้ม ขายที่สุดท้ายไปแล้ว · เมล็ดกาแฟเข้ม หมดแล้ว · คั่วกลางยังทำได้ 20 ที่ · กระทบเมนูอื่น ลาเต้");
    expect(one({ level: 12, menus: ["อเมริกาโน่"], lastCup: { ...lastCup, others: [] } }).message).toBe("อเมริกาโน่ เย็น คั่วเข้ม ขายที่สุดท้ายไปแล้ว · เมล็ดกาแฟเข้ม เหลือ 12 กรัม ไม่พอทำเพิ่ม");
    // นับแล้วหมด ไม่ได้มาจากการขาย: บอกเมนูที่ทำไม่ได้ ไม่เกินสามชื่อ
    expect(one({ lastCup: null, menus: ["ก", "ข", "ค", "ง", "จ"] }).message).toBe("เมล็ดกาแฟเข้ม หมดแล้ว · กระทบ ก, ข, ค และอีก 2 เมนู");
  });

  it("ยอดติดลบแสดงเป็น 0 ไม่ใช่เลขลบ", () => {
    expect(stockNoticeText({ kind: "alert", payload: { items: [item({ level: -20 })] } }).message).toContain("เหลือ 0");
  });
});

describe("สรุปเช้า", () => {
  it("แยกกลุ่ม และของเลยกำหนดขึ้นก่อน", () => {
    const text = stockNoticeText({
      kind: "summary",
      payload: {
        items: [
          item(),
          item({ name: "น้ำแข็ง", source: "nearby", low: "out", level: 0, buyQty: 100 }),
          item({ name: "เมล็ดกาแฟ", action: "count", low: null, buyQty: null }),
        ],
        orders: [order(), order({ name: "ฝาโดม", overdueDays: 2 })],
      },
    });
    expect(text.title).toBe("วันนี้ต้องซื้อ 2 รายการ");
    expect(text.message.split("\n")).toEqual([
      "สั่งร้านส่ง (1)",
      "- แก้ว 16 ออนซ์ เหลือ 3 แถว สั่ง 5 แถว",
      "ซื้อใกล้ร้าน (1)",
      "- น้ำแข็ง หมด ซื้อ 2 แถว",
      "ต้องนับก่อน (1)",
      "- เมล็ดกาแฟ",
      "สั่งแล้ว รอของเข้า (2)",
      "- ฝาโดม 20 แถว เลยกำหนด 2 วัน",
      "- แก้วสกรีน 20 แถว ถึง 9 ม.ค.",
    ]);
  });

  it("มีของใช้เองเมื่อวาน: อยู่บรรทัดแรก · ไม่มีก็ไม่เอ่ยถึง", () => {
    const text = (ownUse: { count: number; cost: number } | null) => stockNoticeText({ kind: "summary", payload: { items: [item()], ownUse } }).message.split("\n")[0];
    expect(text({ count: 3, cost: 42.5 })).toBe("ใช้เองเมื่อวาน 3 รายการ ต้นทุน 42.5 บาท");
    expect(text({ count: 0, cost: 0 })).toBe("สั่งร้านส่ง (1)");
    expect(text(null)).toBe("สั่งร้านส่ง (1)");
  });

  it("รายการเยอะ: ไม่เกินที่ตัวส่งรับได้ และบอกว่ายังเหลืออีกกี่รายการ", () => {
    const items = Array.from({ length: 120 }, (_, i) => item({ name: `วัตถุดิบลำดับที่ ${i + 1}` }));
    for (const kind of ["alert", "summary"] as const) {
      const text = stockNoticeText({ kind, payload: { items, orders: [] } });
      expect(text.message.length).toBeLessThan(1000);
      const shown = text.message.split("\n").filter((line) => line.startsWith("- ")).length;
      expect(text.message).toContain(`และอีก ${120 - shown} รายการ`);
    }
  });
});

describe("ใครได้รับ", () => {
  it("มือถือของเจ้าของกับแอดมินเท่านั้น · LINE/Telegram ปิดไว้จนกว่าร้านจะเปิด", () => {
    for (const role of ["owner", "admin", "super_admin"] as const) expect(isPushRecipientRole("ingredient_stock", role)).toBe(true);
    for (const role of ["manager", "cashier", "staff"] as const) expect(isPushRecipientRole("ingredient_stock", role)).toBe(false);
    expect(isChannelOnByDefault("ingredient_stock", "push")).toBe(true);
    expect(isChannelOnByDefault("ingredient_stock", "line")).toBe(false);
    expect(isChannelOnByDefault("ingredient_stock", "telegram")).toBe(false);
    expect(isChannelOnByDefault("new_pos_order", "line")).toBe(true);
  });
});

describe("ตรวจข้อมูลก่อนบันทึก", () => {
  const config = { buySource: null, leadDays: 7, orderLotQty: 1000, restockTargetQty: null, backupNearby: true, backupLotQty: 50, backupNote: " แปะสติกเกอร์ ", buySide: null };
  it("วิธีสั่ง", () => {
    expect(validateRestockConfig(config)).toEqual({ value: { ...config, backupNote: "แปะสติกเกอร์" } });
    expect(validateRestockConfig({ ...config, buySide: undefined as never })).toMatchObject({ value: { buySide: null } });
    for (const bad of [{ leadDays: 1.5 }, { leadDays: 181 }, { leadDays: Number.NaN }, { orderLotQty: 0 }, { restockTargetQty: -1 }, { backupLotQty: Number.NaN }, { buySide: "all" as never }]) {
      expect(validateRestockConfig({ ...config, ...bad })).toHaveProperty("error");
    }
  });
  it("เวลาสรุปเช้า", () => {
    const base = { enabled: true, defaultSource: "supplier" as const };
    expect(validateRestockSettings({ ...base, summaryTime: null })).toHaveProperty("value");
    expect(validateRestockSettings({ ...base, summaryTime: "08:00" })).toHaveProperty("value");
    expect(validateRestockSettings({ ...base, summaryTime: "24:00" })).toHaveProperty("error");
  });
  it("ของที่สั่ง", () => {
    const base = { ingredientId: item().ingredientId, qty: 50, expectedOn: "2027-01-09", source: null, note: null, requestId: order().orderId };
    expect(validateRestockOrder(base)).toBeNull();
    expect(validateRestockOrder({ ...base, qty: 0 })).not.toBeNull();
    expect(validateRestockOrder({ ...base, expectedOn: "9/1/2570" })).not.toBeNull();
    expect(validateRestockOrder({ ...base, requestId: "x" })).not.toBeNull();
  });
  it("ไม่ส่งข้อความ SQL ดิบขึ้นจอ", () => {
    expect(restockErrorMessage("restock_invalid_qty")).toBe("จำนวนต้องมากกว่า 0");
    expect(restockErrorMessage("restock_order_done")).toContain("จบไปแล้ว");
    expect(restockErrorMessage('relation "x" does not exist')).toBe("ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง");
  });
});

describe("cron ส่งข้อความ", () => {
  const notice = (over: Partial<StockNotice> = {}): StockNotice => ({
    id: "n1",
    organizationId: "org",
    storeId: "store",
    kind: "alert",
    summaryDate: null,
    attempt: 1,
    payload: { items: [item()] },
    ...over,
  });
  const run = (key = "k") => POST(new Request("http://x/api", { method: "POST", headers: key ? { "x-closing-summary-key": key } : {} }));
  let taken: unknown;
  beforeEach(() => {
    taken = { notices: [], errors: [] };
    notify.mockReset().mockResolvedValue(true);
    log.mockReset().mockResolvedValue(undefined);
    rpc.mockReset().mockImplementation(async (name: string, args?: Record<string, unknown>) => {
      if (name === "verify_closing_summary_cron_key") return { data: args?.p_key === "k", error: null };
      if (name === "ingredient_notice_take") return { data: taken, error: null };
      return { data: null, error: null };
    });
  });

  it("กุญแจผิดหรือไม่มี: 401 และไม่แตะคิว", async () => {
    expect((await run("wrong")).status).toBe(401);
    expect((await run("")).status).toBe(401);
    expect(rpc.mock.calls.some(([name]) => name === "ingredient_notice_take")).toBe(false);
  });

  it("ส่งแล้วรายงานผล · ครั้งที่สองไม่ลงศูนย์แจ้งเตือนซ้ำ", async () => {
    taken = { notices: [notice(), notice({ id: "n2", attempt: 2 })], errors: [] };
    expect(await (await run()).json()).toEqual({ ok: true, taken: 2, sent: 2, failed: 0 });
    expect(notify.mock.calls.map(([input]) => [input.type, input.storeId, input.isRetry])).toEqual([
      ["ingredient_stock", "store", false],
      ["ingredient_stock", "store", true],
    ]);
    expect(rpc).toHaveBeenCalledWith("ingredient_notice_finish", { p_id: "n1", p_ok: true });
    expect(rpc).toHaveBeenCalledWith("ingredient_notice_finish", { p_id: "n2", p_ok: true });
  });

  it("ร้านหนึ่งพัง ร้านอื่นยังได้ · ส่งไม่สำเร็จรายงานว่าไม่สำเร็จ", async () => {
    taken = { notices: [notice(), notice({ id: "n2" }), notice({ id: "n3" })], errors: [{ storeId: "s9", job: "alert", error: "boom" }] };
    notify.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect(await (await run()).json()).toEqual({ ok: true, taken: 3, sent: 1, failed: 2 });
    expect(rpc).not.toHaveBeenCalledWith("ingredient_notice_finish", expect.objectContaining({ p_id: "n1" }));
    expect(rpc).toHaveBeenCalledWith("ingredient_notice_finish", { p_id: "n2", p_ok: false });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ level: "error", action: "alert", message: "boom", storeId: "s9" }));
  });
});
