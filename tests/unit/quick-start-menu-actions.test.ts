import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({
  context:vi.fn(), billing:vi.fn(), store:vi.fn(), rpc:vi.fn(), service:vi.fn(), revalidate:vi.fn()
}));
vi.mock("next/cache",()=>({revalidatePath:h.revalidate}));
vi.mock("@/modules/auth/guards",()=>({getResolvedCurrentPermissions:h.context,requirePermission:vi.fn()}));
vi.mock("@/modules/billing/billing-service",()=>({getOrganizationBillingState:h.billing}));
vi.mock("@/modules/stores/repository",()=>({updateStoreSetupProfile:vi.fn()}));
vi.mock("@/server/integrations/supabase/server",()=>({
  createSupabaseServerClient:async()=>({from:()=>({select:()=>({eq:()=>({eq:()=>({maybeSingle:h.store})})})})}),
  createSupabaseServiceClient:h.service,
}));
import { importMenuTemplateAction } from "@/app/onboarding/actions";
const storeId="11111111-1111-4111-8111-111111111111";
const input={storeId,templateId:"cafe",version:1,items:[{index:0,name:"ทดสอบ",price:65}]};
beforeEach(()=>{
  vi.clearAllMocks();
  h.context.mockResolvedValue({user:{id:"actor"},ctx:{storeId,organizationId:"org",role:"owner"},resolved:{can:()=>true}});
  h.billing.mockResolvedValue({plan:"enterprise",status:"trialing",currentPeriodEnd:"2099-12-31T00:00:00Z",trialEnd:"2099-12-31T00:00:00Z",promoTrial:true});
  h.store.mockResolvedValue({data:{setup_profile:{businessMode:"restaurant",usesTables:true,needsPrinting:true}},error:null});
  h.service.mockResolvedValue({rpc:h.rpc});
  h.rpc.mockResolvedValue({data:{added:1,skipped:0},error:null});
});
describe("Quick Start server action",()=>{
  it("ตรวจสิทธิ์สองอย่างก่อนเรียกฐานข้อมูล",async()=>{
    h.context.mockResolvedValue({user:{id:"actor"},ctx:{storeId,organizationId:"org",role:"manager"},resolved:{can:(p:string)=>p==="catalog.manage"}});
    expect((await importMenuTemplateAction(input)).ok).toBe(false);
    expect(h.service).not.toHaveBeenCalled();
  });
  it("ปฏิเสธแพ็กเกจหมดอายุ",async()=>{
    h.billing.mockResolvedValue({plan:"enterprise",status:"trialing",currentPeriodEnd:"2020-01-01T00:00:00Z",promoTrial:true});
    expect((await importMenuTemplateAction(input)).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("ปฏิเสธสาขาที่ถูกเปลี่ยนหรือข้อมูลผิดประเภท",async()=>{
    expect((await importMenuTemplateAction({...input,storeId:"22222222-2222-4222-8222-222222222222"})).ok).toBe(false);
    expect((await importMenuTemplateAction({...input,templateId:"retail"})).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("ใช้ org/store/actor จาก session และข้อมูลกลางที่อนุญาต",async()=>{
    expect(await importMenuTemplateAction(input)).toEqual({ok:true,added:1,skipped:0});
    expect(h.rpc).toHaveBeenCalledWith("import_quick_start_menu",expect.objectContaining({
      p_store_id:storeId,p_organization_id:"org",p_actor_user_id:"actor",p_template_id:"cafe",
      p_items:[expect.objectContaining({name:"ทดสอบ",price:65,category:expect.any(String),key:expect.any(String)})]
    }));
    expect(h.revalidate).toHaveBeenCalledWith("/pos");
  });
  it("ไม่นับเป็นสำเร็จเมื่อ RPC ล้มเหลวหรือผลไม่ครบ",async()=>{
    h.rpc.mockResolvedValueOnce({data:null,error:{code:"42501"}});
    expect((await importMenuTemplateAction(input)).ok).toBe(false);
    h.rpc.mockResolvedValueOnce({data:{added:1},error:null});
    expect((await importMenuTemplateAction(input)).ok).toBe(false);
    expect(h.revalidate).not.toHaveBeenCalled();
  });
});
