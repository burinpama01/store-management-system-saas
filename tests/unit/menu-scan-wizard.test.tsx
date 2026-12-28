// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import "../setup/react";
import { MenuScanWizard } from "@/app/(dashboard)/catalog/MenuScanWizard";
const mocks=vi.hoisted(()=>({upload:vi.fn(),catalog:vi.fn(),save:vi.fn(),quota:vi.fn()}));
vi.mock("@/shared/services/upload",()=>({uploadWithProgress:mocks.upload}));
vi.mock("@/app/(dashboard)/catalog/menu-scan-actions",()=>({getMenuScanCatalogAction:mocks.catalog,saveReviewedMenuScanAction:mocks.save,getMenuScanQuotaAction:mocks.quota}));
const storeId="11111111-1111-4111-8111-111111111111",cat="22222222-2222-4222-8222-222222222222", product="33333333-3333-4333-8333-333333333333", product2="44444444-4444-4444-8444-444444444444";
const catalog={storeId,categories:[{id:cat,name:"กาแฟ",active:true}],products:[{id:product,categoryId:cat,name:"ลาเต้",price:55,active:true},{id:product2,categoryId:cat,name:"อเมริกาโน่",price:50,active:true}]};
beforeEach(()=>{
  mocks.catalog.mockResolvedValue({ok:true,catalog});
  mocks.quota.mockResolvedValue({ok:true,enabled:false,reason:""});
  mocks.upload.mockResolvedValue({data:{ok:true,storeId,items:[{name:"ลาเต้",category:"กาแฟ",price:65,confidence:1},{name:"อเมริกาโน่",category:"กาแฟ",price:50,confidence:1},{name:"ชาไทย",category:"กาแฟ",price:45,confidence:1}]}});
  mocks.save.mockResolvedValue({ok:true,results:[{name:"ลาเต้",status:"updated",message:"อัปเดตแล้ว"},{name:"ชาไทย",status:"added",message:"สร้างแล้ว"}]});
  vi.stubGlobal("Image",class{naturalWidth=600;naturalHeight=600;onload?:()=>void;set src(_v:string){queueMicrotask(()=>this.onload?.())}});
  vi.stubGlobal("URL",Object.assign(URL,{createObjectURL:vi.fn(()=>"blob:mock"),revokeObjectURL:vi.fn()}));
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.clearAllMocks()});
async function openScan(){
  const {container}=render(<MenuScanWizard/>);
  fireEvent.click(screen.getByRole("button",{name:/สแกนเมนูด้วย AI/}));
  fireEvent.change(container.querySelectorAll('input[type=file]')[1],{target:{files:[new File([new Uint8Array(9000)],"menu.jpg",{type:"image/jpeg"})]}});
  await screen.findByAltText("ตัวอย่างรูปเมนู");
  fireEvent.click(screen.getByRole("checkbox",{name:/ยืนยันส่งรูปนี้/}));
  fireEvent.click(screen.getByRole("button",{name:"สแกนเมนู"}));
}
describe("AI menu scan wizard",()=>{
  it("defaults existing items to skip, selects a price update explicitly, sends only selected rows",async()=>{
    await openScan();
    const update=await screen.findByRole("checkbox",{name:"อัปเดตราคา ลาเต้"}) as HTMLInputElement;
    const unchanged=screen.getByRole("checkbox",{name:"อัปเดตราคา อเมริกาโน่"}) as HTMLInputElement;
    const fresh=screen.getByRole("checkbox",{name:"สร้างเมนู ชาไทย"}) as HTMLInputElement;
    expect(update.checked).toBe(false);expect(unchanged.checked).toBe(false);expect(unchanged.disabled).toBe(true);expect(fresh.checked).toBe(true);
    fireEvent.click(update);
    fireEvent.click(screen.getByRole("button",{name:"บันทึก (สร้างใหม่ 1 · อัปเดตราคา 1)"}));
    fireEvent.click(screen.getByRole("button",{name:"ยืนยันบันทึกเมนู"}));
    await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0].items).toEqual([{mode:"update",name:"ลาเต้",category:"กาแฟ",price:65,productId:product,previousPrice:55},{mode:"add",name:"ชาไทย",category:"กาแฟ",price:45}]);
    await screen.findByText(/ชาไทย — สร้างแล้ว/);
    expect((screen.getByRole("button",{name:"บันทึก (สร้างใหม่ 0 · อัปเดตราคา 0)"}) as HTMLButtonElement).disabled).toBe(true);
  });
  it("blocks the review when the store changes between scan and comparison",async()=>{
    mocks.catalog.mockResolvedValueOnce({ok:true,catalog:{...catalog,storeId:"99999999-9999-4999-8999-999999999999"}});
    await openScan();
    await screen.findByText("สาขาเปลี่ยน กรุณาสแกนใหม่");
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
