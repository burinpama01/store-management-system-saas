// กดยืนยันการ์ด: หน้าเว็บส่งแค่ id ของการ์ด (route ส่ง args เป็น {} เสมอ) — ทุกคำสั่งที่มีการ์ด
// ต้องบันทึกด้วยชุดข้อมูลที่เก็บไว้ฝั่ง server · ใช้ DurableProposalStore ตัวจริงกับตารางจำลอง
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { DurableProposalStore } from "@/modules/ai-assistant/durable-proposal";
import { createDispatcher, ToolRegistry, type Result } from "@/modules/ai-assistant/foundation";
import { registerAccountingTools, type AccountingToolDeps } from "@/modules/ai-assistant/tools/accounting-tools";
import { registerCatalogTools, type CatalogToolDeps } from "@/modules/ai-assistant/tools/catalog-tools";
import { registerQrTools, type QrToolDeps } from "@/modules/ai-assistant/tools/qr-tools";
import { registerStockTools, type StockToolDeps } from "@/modules/ai-assistant/tools/stock-tools";
import { DEFAULT_BILLING_STATE } from "@/modules/billing/types";

type Row = Record<string, unknown> & { id: string; args: unknown; consumed_at: string | null };
let rows: Row[];
const client = {
  from: () => {
    let patch: Partial<Row> | null = null;
    let id = "";
    const chain = {
      // jsonb: ผ่าน JSON จริงเพื่อให้เหมือนอ่านกลับจากฐานข้อมูล
      insert: async (row: Row) => { rows.push({ ...JSON.parse(JSON.stringify(row)), consumed_at: null }); return { error: null }; },
      update: (values: Partial<Row>) => { patch = values; return chain; },
      select: () => chain,
      eq: (_col: string, value: string) => { id = value; return chain; },
      is: () => chain,
      maybeSingle: async () => {
        const row = rows.find((item) => item.id === id && item.consumed_at === null) ?? null;
        const data = row ? { ...row } : null;
        if (row && patch) Object.assign(row, patch);
        return { data, error: null };
      },
    };
    return chain;
  },
};

const product = (id: string, name: string, basePrice: number) => ({
  id, name, basePrice, storeId: "s1", organizationId: "o1", categoryId: "cat-1", isActive: true, outOfStock: false,
  availableForPos: true, availableForQr: false, kitchenStationId: "st-1", sortOrder: 0, variants: [], modifierGroups: [], createdAt: "", updatedAt: "",
});
let products: ReturnType<typeof product>[];
let variants: { variantId: string; productId: string; productName: string; variantName: string; available: number; trackStock: boolean }[];
const writes = { transaction: vi.fn(), create: vi.fn(), update: vi.fn(), qr: vi.fn(), stock: vi.fn(), risky: vi.fn() };
let dispatch: (request: unknown) => Promise<Result>;
let seq = 0;

beforeEach(() => {
  rows = [];
  seq = 0;
  vi.clearAllMocks();
  products = [product("p1", "ลาเต้เย็น", 55)];
  variants = [{ variantId: "v1", productId: "p1", productName: "ข้าวผัด", variantName: "ปกติ", available: 15, trackStock: true }];
  const registry = new ToolRegistry("test");
  registerAccountingTools(registry, {
    listCategories: async () => [{ id: "c1", name: "วัตถุดิบ", type: "expense" }],
    listRecentTransactions: async () => [{ id: "t0", type: "expense", categoryId: "c1", categoryName: "วัตถุดิบ", amount: 450, note: "น้ำแข็ง", date: "2026-12-20" }],
    createTransaction: async (input: unknown) => { writes.transaction(input); return { id: "t1" }; },
  } as unknown as AccountingToolDeps);
  registerCatalogTools(registry, {
    resolveProduct: async (_s: string, query: string) => {
      const found = products.filter((item) => item.name.includes(query));
      if (found.length === 1) return { status: "found", product: found[0] };
      return found.length ? { status: "ambiguous", candidates: found } : { status: "not_found" };
    },
    getProduct: async (id: string) => products.find((item) => item.id === id) ?? null,
    listCategories: async () => [{ id: "cat-1", name: "เครื่องดื่ม" }],
    createProduct: async (input: Record<string, unknown>) => { writes.create(input); return { id: "p9", ...input }; },
    updateProduct: async (id: string, _s: string, patch: unknown) => { writes.update(id, patch); },
  } as unknown as CatalogToolDeps);
  registerQrTools(registry, {
    listProducts: async () => products, listStations: async () => [{ id: "st-1", name: "บาร์" }], getStoreQrEnabled: async () => true,
    setStoreQrEnabled: async () => {}, setProductQrVisibility: async (id: string, _s: string, visible: boolean) => { writes.qr(id, visible); }, assignProductStation: async () => {},
  } as unknown as QrToolDeps);
  registerStockTools(registry, {
    findVariants: async () => variants,
    getVariant: async (_s: string, id: string) => variants.find((item) => item.variantId === id) ?? null,
    setVariantStock: async (id: string, _s: string, quantity: number) => { writes.stock(id, quantity); },
  } as unknown as StockToolDeps);
  registry.register({
    name: "test.write", risk: "safe_write", permissions: [], args: z.object({ value: z.number() }).strict(),
    result: z.object({ ok: z.boolean() }).strict(), execute: async () => { writes.risky(); return { ok: true }; },
  });
  dispatch = createDispatcher({
    registry, enabled: true, mutationsEnabled: true, environment: "test", audit: async () => {},
    resolveContext: async () => ({
      organizationId: "o1", storeId: "s1", userId: "u1", sessionId: "sess-1", role: "owner", expiresAt: Date.now() + 600_000,
      allowedTools: ["accounting.create_transaction", "catalog.create_product", "catalog.update_price", "catalog.set_availability", "qr.bulk_set_visibility", "stock.adjust", "test.write"],
      billing: { ...DEFAULT_BILLING_STATE, plan: "enterprise" as const }, can: () => true,
    }),
    proposals: new DurableProposalStore(client as never), newProposalId: () => `prop-${++seq}`,
  });
});

const propose = (tool: string, args: unknown) => dispatch({ tool, args, idempotencyKey: "propose-1" });
let confirmSeq = 0;
/** รูปเดียวกับที่ route ส่งจริง */
const confirm = (tool: string, proposalId: string, answers: Record<string, string> = {}, args: unknown = {}) =>
  dispatch({ tool, args, idempotencyKey: `confirm-${++confirmSeq}`, confirm: { proposalId, answers } });

describe("กดยืนยันการ์ดแล้วบันทึกได้", () => {
  it.each([
    ["accounting.create_transaction", { type: "expense", amount: 450, note: "น้ำแข็ง", date: "2026-12-21" }, {}, () => expect(writes.transaction).toHaveBeenCalledWith(expect.objectContaining({ amount: 450, categoryId: "c1", note: "น้ำแข็ง" }))],
    ["catalog.create_product", { name: "ชาเย็น", price: 45 }, { category: "cat-1" }, () => expect(writes.create).toHaveBeenCalledWith(expect.objectContaining({ name: "ชาเย็น", basePrice: 45, categoryId: "cat-1" }))],
    ["catalog.update_price", { product: "ลาเต้เย็น", price: 60 }, {}, () => expect(writes.update).toHaveBeenCalledWith("p1", { basePrice: 60 })],
    ["catalog.set_availability", { product: "ลาเต้เย็น", state: "out_of_stock" }, {}, () => expect(writes.update).toHaveBeenCalledWith("p1", { outOfStock: true })],
    ["qr.bulk_set_visibility", { scope: "all", visible: true }, {}, () => expect(writes.qr).toHaveBeenCalledWith("p1", true)],
    ["stock.adjust", { product: "ข้าวผัด", quantity: 25 }, {}, () => expect(writes.stock).toHaveBeenCalledWith("v1", 25)],
  ] as const)("%s", async (tool, args, answers, check) => {
    expect(await propose(tool, args)).toMatchObject({ ok: true, kind: "proposal" });
    const done = await confirm(tool, "prop-1", answers);
    expect(done).toMatchObject({ ok: true });
    expect(done).not.toHaveProperty("kind");
    check();
    // การ์ดใช้ได้ครั้งเดียว
    expect(await confirm(tool, "prop-1", answers)).toEqual({ ok: false, code: "PROPOSAL_NOT_FOUND" });
  });

  it.each([
    ["catalog.update_price", { product: "ลาเต้", price: 60 }, { product: "p2" }, () => expect(writes.update.mock.calls).toEqual([["p2", { basePrice: 60 }]])],
    ["catalog.set_availability", { product: "ลาเต้", state: "hide" }, { product: "p2" }, () => expect(writes.update.mock.calls).toEqual([["p2", { isActive: false }]])],
    ["stock.adjust", { product: "ข้าวผัด", quantity: 25 }, { variant: "v2" }, () => expect(writes.stock.mock.calls).toEqual([["v2", 25]])],
  ] as const)("%s ชื่อกำกวม: เลือกแล้วได้การ์ดใบใหม่ และใบใหม่จำตัวที่เลือกไว้", async (tool, args, answers, check) => {
    products = [product("p1", "ลาเต้เย็น", 55), product("p2", "ลาเต้ร้อน", 50)];
    variants = [variants[0], { ...variants[0], variantId: "v2", variantName: "พิเศษ", available: 8 }];
    await propose(tool, args);
    expect(await confirm(tool, "prop-1", answers)).toMatchObject({ ok: true, kind: "proposal", proposal: { id: "prop-2", prerequisites: [] } });
    // การ์ดใบใหม่ไม่ถามอะไรแล้ว หน้าเว็บจึงส่งคำตอบว่าง
    const done = await confirm(tool, "prop-2");
    expect(done).toMatchObject({ ok: true });
    expect(done).not.toHaveProperty("kind");
    check();
  });

  it("สลับตัวเลือกหลังเห็นการ์ดใบใหม่ไม่ได้ แม้ราคาเดิมเท่ากัน", async () => {
    products = [product("p1", "ลาเต้เย็น", 55), product("p2", "ลาเต้ร้อน", 55)];
    await propose("catalog.update_price", { product: "ลาเต้", price: 60 });
    expect(await confirm("catalog.update_price", "prop-1", { product: "p1" })).toMatchObject({ kind: "proposal", proposal: { summary: expect.stringContaining("ลาเต้เย็น") } });
    await confirm("catalog.update_price", "prop-2", { product: "p2" });
    expect(writes.update.mock.calls).toEqual([["p1", { basePrice: 60 }]]);
  });

  it("ตัวที่เลือกใช้ไม่ได้แล้ว การ์ดใบใหม่ถามอีกครั้ง และเลือกตัวอื่นได้", async () => {
    await propose("catalog.update_price", { product: "ลาเต้", price: 60 });
    products = [product("p1", "ลาเต้เย็น", 55), product("p2", "ลาเต้ร้อน", 50)];
    // สินค้าที่ส่งมาไม่มีจริง และชื่อกลับมากำกวม → การ์ดใบใหม่ต้องถาม ไม่ใช่จำคำตอบเสียไว้
    expect(await confirm("catalog.update_price", "prop-1", { product: "gone" })).toMatchObject({ kind: "proposal", proposal: { id: "prop-2", prerequisites: [{ kind: "choose" }] } });
    expect(await confirm("catalog.update_price", "prop-2", { product: "p2" })).toMatchObject({ kind: "proposal", proposal: { id: "prop-3", prerequisites: [] } });
    expect(await confirm("catalog.update_price", "prop-3")).toMatchObject({ ok: true });
    expect(writes.update.mock.calls).toEqual([["p2", { basePrice: 60 }]]);
  });

  it("การ์ดใบใหม่ที่ข้อมูลเดิมเปลี่ยนระหว่างรอ ยังถูกปฏิเสธ", async () => {
    products = [product("p1", "ลาเต้เย็น", 55), product("p2", "ลาเต้ร้อน", 50)];
    await propose("catalog.update_price", { product: "ลาเต้", price: 60 });
    await confirm("catalog.update_price", "prop-1", { product: "p2" });
    products[1] = product("p2", "ลาเต้ร้อน", 70);
    expect(await confirm("catalog.update_price", "prop-2")).toEqual({ ok: false, code: "PROPOSAL_STALE" });
    expect(writes.update).not.toHaveBeenCalled();
  });
});

describe("ด่านตรวจข้อมูลยังอยู่ครบ", () => {
  it("ตอนสั่ง (ยังไม่มีการ์ด) ข้อมูลผิดยังถูกปฏิเสธ", async () => {
    expect(await propose("catalog.update_price", {})).toEqual({ ok: false, code: "INVALID_ARGS" });
    expect(rows).toEqual([]);
  });
  it("ข้อมูลที่แอบส่งมาตอนยืนยันไม่มีผล", async () => {
    await propose("catalog.update_price", { product: "ลาเต้เย็น", price: 60 });
    await confirm("catalog.update_price", "prop-1", {}, { product: "ลาเต้เย็น", price: 1 });
    expect(writes.update.mock.calls).toEqual([["p1", { basePrice: 60 }]]);
  });
  it("ชุดที่เก็บไว้เสียหาย = ไม่บันทึก", async () => {
    await propose("catalog.update_price", { product: "ลาเต้เย็น", price: 60 });
    rows[0].args = { product: "ลาเต้เย็น", price: "หกสิบ" };
    expect(await confirm("catalog.update_price", "prop-1")).toEqual({ ok: false, code: "INVALID_ARGS" });
    expect(writes.update).not.toHaveBeenCalled();
  });
  it("คำสั่งที่ไม่มีการ์ด แนบ confirm มาก็ข้ามการตรวจไม่ได้", async () => {
    expect(await confirm("test.write", "prop-1")).toEqual({ ok: false, code: "INVALID_ARGS" });
    expect(writes.risky).not.toHaveBeenCalled();
  });
});
