import { beforeEach, describe, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({context:vi.fn(),billing:vi.fn(),rpc:vi.fn(),service:vi.fn(),revalidate:vi.fn(),link:vi.fn(),sync:vi.fn()}));
vi.mock("next/cache",()=>({revalidatePath:h.revalidate}));
vi.mock("@/modules/auth/guards",()=>({getResolvedCurrentPermissions:h.context}));
vi.mock("@/modules/billing/billing-service",()=>({getOrganizationBillingState:h.billing}));
vi.mock("@/modules/catalog/repository",()=>({listCategories:vi.fn()}));
vi.mock("@/server/integrations/supabase/server",()=>({createSupabaseServerClient:vi.fn(),createSupabaseServiceClient:h.service}));
vi.mock("@/modules/connect/repository",()=>({getActiveLinkByStore:h.link}));
vi.mock("@/modules/connect/menu-sync",()=>({syncMenuForLink:h.sync}));
vi.mock("@/modules/ai/gateway",()=>({isAiEnabled:()=>true}));
vi.mock("@/modules/ai/quota",()=>({getQuotaStatus:vi.fn()}));
import { saveReviewedMenuScanAction } from "@/app/(dashboard)/catalog/menu-scan-actions";
const storeId="11111111-1111-4111-8111-111111111111";
const input={storeId,pos:true,qr:false,delivery:false,kitchenStationId:null,items:[{mode:"add",name:"ชาไทย",category:"ชา",price:45}]};
beforeEach(()=>{
  vi.clearAllMocks();
  h.context.mockResolvedValue({user:{id:"actor"},ctx:{storeId,organizationId:"org",role:"manager"},resolved:{can:()=>true}});
  h.billing.mockResolvedValue({plan:"enterprise",status:"trialing",currentPeriodEnd:"2099-12-31T00:00:00Z",trialEnd:"2099-12-31T00:00:00Z",promoTrial:true});
  h.service.mockResolvedValue({rpc:h.rpc});
  h.rpc.mockResolvedValue({data:[{name:"ชาไทย",status:"added",message:"สร้างแล้ว"}],error:null});
  h.link.mockResolvedValue(null);
});
describe("reviewed menu scan server action",()=>{
  it("rejects unauthorized and switched stores before privileged call",async()=>{
    expect((await saveReviewedMenuScanAction({...input,storeId:"22222222-2222-4222-8222-222222222222"})).ok).toBe(false);
    h.context.mockResolvedValueOnce({user:{id:"actor"},ctx:{storeId,organizationId:"org",role:"manager"},resolved:{can:()=>false}});
    expect((await saveReviewedMenuScanAction(input)).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });
  it("uses session scope, permits manager, syncs only after successful mutation",async()=>{
    expect((await saveReviewedMenuScanAction(input)).ok).toBe(true);
    expect(h.rpc).toHaveBeenCalledWith("save_reviewed_menu_scan",expect.objectContaining({p_store_id:storeId,p_actor_user_id:"actor",p_organization_id:"org",p_items:input.items}));
    expect(h.revalidate).toHaveBeenCalledWith("/catalog");expect(h.link).toHaveBeenCalledWith(storeId);
  });
  it("rejects expired billing and malformed RPC results",async()=>{
    h.billing.mockResolvedValueOnce(null);
    expect((await saveReviewedMenuScanAction(input)).ok).toBe(false);
    h.rpc.mockResolvedValueOnce({data:[{arbitrary:true}],error:null});
    expect((await saveReviewedMenuScanAction(input)).ok).toBe(false);
    expect(h.revalidate).not.toHaveBeenCalled();
  });
});
