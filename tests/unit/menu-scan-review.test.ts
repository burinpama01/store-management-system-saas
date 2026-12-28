import { describe, expect, it } from "vitest";
import { compareScannedMenu, MenuScanSaveSchema, menuScanKey, type ScanCatalog } from "@/modules/ai/menu-scan-review";
const storeId="11111111-1111-4111-8111-111111111111", categoryId="22222222-2222-4222-8222-222222222222", productId="33333333-3333-4333-8333-333333333333";
const existing={id:productId,categoryId,name:"Iced  Latte",price:55,active:true};
const catalog:ScanCatalog={storeId,categories:[{id:categoryId,name:"กาแฟ",active:true}],products:[existing]};
const request={storeId,pos:true,qr:false,delivery:false,kitchenStationId:null};
describe("AI menu scan review",()=>{
  it("compares normalized name, including spacing and case",()=>{
    expect(menuScanKey(" ICED  Latte ")).toBe("iced latte");
    expect(compareScannedMenu("iced latte","กาแฟ",catalog)).toEqual({kind:"existing",product:existing});
  });
  it("does not create a duplicate when AI assigns another category",()=>{
    expect(compareScannedMenu("iced latte","เครื่องดื่ม",catalog).kind).toBe("blocked");
  });
  it("does not choose among existing duplicate rows or inactive products",()=>{
    expect(compareScannedMenu("iced latte","กาแฟ",{...catalog,products:[existing,{...existing,id:"x"}]}).kind).toBe("blocked");
    expect(compareScannedMenu("iced latte","กาแฟ",{...catalog,products:[{...existing,active:false}]}).kind).toBe("blocked");
  });
  it("identifies new product and blocks ambiguous category",()=>{
    expect(compareScannedMenu("ชาไทย","กาแฟ",catalog).kind).toBe("new");
    expect(compareScannedMenu("ชาไทย","กาแฟ",{...catalog,categories:[...catalog.categories,{...catalog.categories[0],id:"x"}]}).kind).toBe("blocked");
  });
  it("rejects duplicate requested names and requires a previous price for an update",()=>{
    const item={mode:"add",name:"Iced Latte",category:"กาแฟ",price:60};
    expect(MenuScanSaveSchema.safeParse({...request,items:[item,{...item,name:" iced   latte "}]}).success).toBe(false);
    expect(MenuScanSaveSchema.safeParse({...request,items:[{...item,mode:"update",productId}]}).success).toBe(false);
    expect(MenuScanSaveSchema.safeParse({...request,items:[{...item,mode:"update",productId,previousPrice:55}],pos:false}).success).toBe(true);
  });
  it("rejects null/too precise price and new items without channel",()=>{
    const item={mode:"add",name:"ชาไทย",category:"กาแฟ",price:50};
    for(const price of [null,-1,1.234,1000000]) expect(MenuScanSaveSchema.safeParse({...request,items:[{...item,price}]}).success).toBe(false);
    expect(MenuScanSaveSchema.safeParse({...request,pos:false,items:[item]}).success).toBe(false);
    expect(MenuScanSaveSchema.safeParse({...request,items:[item]}).success).toBe(true);
  });
});
