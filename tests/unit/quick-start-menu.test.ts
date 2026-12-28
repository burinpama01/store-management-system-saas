import { describe, expect, it } from "vitest";
import { MENU_TEMPLATES, TEMPLATE_VERSION, resolveTemplateImport, templatesForMode, applySuggestedMarkup } from "@/modules/onboarding/menu-templates";
import { addToCart, emptyCart } from "@/modules/pos/cart";
import { buildTrustedCartFromCatalog } from "@/modules/pos/server-cart";
import type { Product } from "@/modules/catalog/types";
const storeId = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const input = { storeId, templateId: "cafe", version: TEMPLATE_VERSION, items: [{ index: 0, name: "เมนูทดสอบ", price: 65 }] };

describe("เทมเพลตเมนู Quick Start", () => {
  it("แสดงชุดเมนูตามประเภทร้าน ไม่เปลี่ยน businessMode เดิม", () => {
    expect(templatesForMode("restaurant").map(t => t.id)).toEqual(["cafe","restaurant","bar"]);
    expect(templatesForMode("retail").map(t => t.id)).toEqual(["retail"]);
    expect(templatesForMode("service")).toEqual([]);
    expect(templatesForMode(null)).toEqual([]);
  });
  it("ข้อมูลกลางทุกชุดราคาและตัวเลือกถูกต้อง ไม่มีรหัสร้านต้นทาง", () => {
    for (const t of MENU_TEMPLATES) {
      expect(t.items.length).toBeGreaterThan(0);
      expect(new Set(t.items.map(x => x.category + ":" + x.name)).size).toBe(t.items.length);
      for (const i of t.items) {
        expect(i.price).toBeGreaterThan(0);
        expect(Object.keys(i).every(k => ["category","name","price","groups","variants"].includes(k))).toBe(true);
        for (const g of i.groups ?? []) {
          expect(["single","multiple"]).toContain(g.type);
          expect(g.min).toBeLessThanOrEqual(g.max);
          expect(g.max).toBeLessThanOrEqual(g.options.length);
          if (g.required) expect(g.min).toBeGreaterThan(0);
          if (g.type === "single") expect(g.max).toBe(1);
          for (const o of g.options) expect(Number.isFinite(o.adjustment)).toBe(true);
        }
      }
    }
  });
  it("ยอมให้แก้ชื่อและราคาที่เลือก แต่ใช้หมวดและตัวเลือกจากเทมเพลตเท่านั้น", () => {
    const result = resolveTemplateImport(input, "restaurant")!;
    expect(result.items[0]).toMatchObject({ name: "เมนูทดสอบ", price: 65, category: MENU_TEMPLATES[0].items[0].category });
    expect(resolveTemplateImport({...input, items:[{...input.items[0],category:"ร้านอื่น"}]}, "restaurant")).toBeNull();
    expect(resolveTemplateImport({...input, items:[{...input.items[0],price:-1}]}, "restaurant")).toBeNull();
    expect(resolveTemplateImport({...input, items:[{...input.items[0],price:1.001}]}, "restaurant")).toBeNull();
    expect(resolveTemplateImport({...input, items:[{...input.items[0],index:999}]}, "restaurant")).toBeNull();
  });
  it("ปฏิเสธ version เก่า, หมวดคนละประเภท, คำขอซ้ำและชื่อซ้ำ", () => {
    expect(resolveTemplateImport({...input,version:0}, "restaurant")).toBeNull();
    expect(resolveTemplateImport(input, "retail")).toBeNull();
    expect(resolveTemplateImport({...input,items:[input.items[0],input.items[0]]}, "restaurant")).toBeNull();
    expect(resolveTemplateImport({...input,items:[input.items[0],{...input.items[0],index:1}]}, "restaurant")).toBeNull();
    expect(resolveTemplateImport({...input,items:[]}, "restaurant")).toBeNull();
  });
  it("ปรับราคาแบบเปอร์เซ็นต์หรือบาทจากราคาแนะนำเสมอ", () => {
    expect(applySuggestedMarkup(50,"percent",20)).toBe(60);
    expect(applySuggestedMarkup(50,"baht",15)).toBe(65);
    expect(applySuggestedMarkup(35,"percent",12.5)).toBe(39.38);
    expect(applySuggestedMarkup(50,"percent",0)).toBe(50);
    expect(applySuggestedMarkup(50,"baht",-5)).toBeNull();
    expect(applySuggestedMarkup(50,"baht",0.001)).toBeNull();
    expect(applySuggestedMarkup(999999,"baht",1)).toBeNull();
  });
  it("ราคาแก้ไข 65 + ไซซ์ 10 + ท็อปปิ้ง 5 = 80 ทั้ง client และ server cart", () => {
    const product: Product = {
      id:"new-product",storeId,organizationId:"org",categoryId:"new-category",name:"ลาเต้ทดสอบ",basePrice:65,isActive:true,availableForPos:true,availableForQr:false,sortOrder:0,createdAt:"2026-12-28",updatedAt:"2026-12-28",
      variants:[{id:"new-variant",productId:"new-product",name:"ใหญ่",priceAdjustment:10,trackStock:false,isActive:true,sortOrder:0}],
      modifierGroups:[
        {id:"sweet",productId:"new-product",name:"หวาน",selectionType:"single",isRequired:true,minSelections:1,maxSelections:1,sortOrder:0,options:[{id:"sweet0",modifierGroupId:"sweet",name:"ไม่หวาน",priceAdjustment:0,isDefault:false,isActive:true,sortOrder:0}]},
        {id:"top",productId:"new-product",name:"ท็อปปิ้ง",selectionType:"single",isRequired:false,minSelections:0,maxSelections:1,sortOrder:1,options:[{id:"top5",modifierGroupId:"top",name:"วิป",priceAdjustment:5,isDefault:false,isActive:true,sortOrder:0}]},
      ],
    };
    const cart = addToCart(emptyCart(storeId), {product,variant:product.variants[0],modifiers:product.modifierGroups.map(g=>({groupId:g.id,groupName:g.name,option:g.options[0]}))});
    expect(cart.total).toBe(80);
    expect(buildTrustedCartFromCatalog(cart,[product],{storeId,canDiscount:false}).total).toBe(80);
  });
});
