// Review helpers only; the database rechecks all matches at save time.
import { z } from "zod";

export type ScanCatalogCategory = { id: string; name: string; active: boolean };
export type ScanCatalogProduct = { id: string; categoryId: string; name: string; price: number; active: boolean };
export type ScanCatalog = { storeId: string; categories: ScanCatalogCategory[]; products: ScanCatalogProduct[] };
export type ScanMatch = { kind: "new" | "existing" | "blocked"; product?: ScanCatalogProduct; reason?: string };

export function menuScanKey(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function compareScannedMenu(name: string, category: string, catalog: ScanCatalog): ScanMatch {
  const key = menuScanKey(name);
  if (!key) return { kind: "blocked", reason: "กรุณาระบุชื่อเมนู" };
  const matches = catalog.products.filter((p) => menuScanKey(p.name) === key);
  const matchingCategories = catalog.categories.filter((c) => menuScanKey(c.name) === menuScanKey(category));
  if (matches.length > 1) return { kind: "blocked", reason: "พบชื่อเดิมหลายรายการในร้าน กรุณาตรวจที่หน้าสินค้า" };
  if (matches.length === 1) {
    const product = matches[0];
    if (!product.active) return { kind: "blocked", product, reason: "มีเมนูเดิมที่ปิดใช้งานอยู่" };
    if (matchingCategories.length !== 1 || !matchingCategories[0].active || matchingCategories[0].id !== product.categoryId)
      return { kind: "blocked", product, reason: "พบชื่อเดิม แต่หมวดไม่ตรงหรือไม่สามารถระบุหมวดได้" };
    return { kind: "existing", product };
  }
  if (!menuScanKey(category) || matchingCategories.length > 1 || matchingCategories.some((c) => !c.active))
    return { kind: "blocked", reason: "หมวดหมู่เดิมซ้ำหรือปิดใช้งานอยู่" };
  return { kind: "new" };
}

const price = z.number().finite().min(0).max(999999).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6);
const name = z.string().trim().min(1).max(120);
const category = z.string().trim().min(1).max(60);
const add = z.object({ mode: z.literal("add"), name, category, price }).strict();
const update = z.object({ mode: z.literal("update"), name, category, price, productId: z.uuid(), previousPrice: price }).strict();
export const MenuScanSaveSchema = z.object({
  storeId: z.uuid(), items: z.array(z.discriminatedUnion("mode", [add, update])).min(1).max(60),
  pos: z.boolean(), qr: z.boolean(), delivery: z.boolean(), kitchenStationId: z.uuid().nullable(),
}).strict().superRefine((request, context) => {
  if (request.items.some((item) => item.mode === "add") && !request.pos && !request.qr && !request.delivery)
    context.addIssue({code:"custom", message:"เลือกจุดแสดงสินค้าใหม่"});
  if (request.qr && request.items.some((item) => item.mode === "add") && !request.kitchenStationId)
    context.addIssue({code:"custom", message:"เลือกครัว/บาร์"});
  const seen = new Set<string>();
  for (const item of request.items) {
    const key = menuScanKey(item.name);
    if (seen.has(key)) context.addIssue({ code: "custom", message: "มีชื่อเมนูซ้ำในรายการที่จะบันทึก" });
    seen.add(key);
  }
});
export type MenuScanSaveItem = z.infer<typeof add> | z.infer<typeof update>;
export const MenuScanResultSchema = z.array(z.object({
  name: z.string(), status: z.enum(["added", "updated", "skipped", "conflict"]), message: z.string(),
})).min(1).max(60);
export type MenuScanSaveResult = z.infer<typeof MenuScanResultSchema>[number];
