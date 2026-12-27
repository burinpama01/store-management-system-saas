import {describe,it,expect,vi,beforeEach} from 'vitest';
const m=vi.hoisted(()=>({auth:vi.fn(),layout:vi.fn(),tables:vi.fn(),bills:vi.fn()}));
vi.mock('@/modules/auth/guards',()=>({getResolvedCurrentPermissions:m.auth}));vi.mock('@/modules/floor-plan/repository',()=>({getPublishedFloorPlan:m.layout}));vi.mock('@/modules/stores/repository',()=>({listStoreTables:m.tables}));vi.mock('@/app/pos/actions',()=>({listTableBillsAction:m.bills}));
import {loadPosFloorPlanAction} from '@/app/pos/floor-plan-pos-actions';
beforeEach(()=>{vi.clearAllMocks();m.auth.mockResolvedValue({ctx:{storeId:'s'},resolved:{can:()=>true}});m.layout.mockResolvedValue({storeId:'s',revision:1,plan:{zones:[{id:'z',name:'ร้าน',width:300,height:200,objects:[]}]}});m.tables.mockResolvedValue({data:[{id:'a',number:'1',status:'occupied',sessionStartedAt:'2026-01-01T00:00:00Z',currentSessionId:'secret',isActive:true}],error:null});m.bills.mockResolvedValue({bills:[{tableId:'a',grandTotal:175,tickets:[{id:'t'}],qrOrders:[{prepStatus:'new'}]}],error:null});});
describe('POS map snapshot',()=>{
 it('uses canonical bill sum including saved tickets without session token exposure',async()=>{const r=await loadPosFloorPlanAction('s');expect(r.ok&&r.snapshot.tables[0]).toMatchObject({id:'a',unpaidTotal:175,unpaidCount:2,prepPending:1,status:'occupied'});expect(JSON.stringify(r)).not.toContain('secret');});
 it('cannot read another branch',async()=>{expect((await loadPosFloorPlanAction('other')).ok).toBe(false);expect(m.layout).not.toHaveBeenCalled();});
 it('omits unpaid amount when source fails instead of showing zero',async()=>{m.bills.mockResolvedValue({bills:[],error:'fail'});const r=await loadPosFloorPlanAction('s');expect(r.ok&&r.snapshot.billDataStale).toBe(true);expect(r.ok&&r.snapshot.tables[0].unpaidTotal).toBeUndefined();});
 it('no published floor plan avoids extra table queries',async()=>{m.layout.mockResolvedValue({storeId:'s',revision:0,plan:{zones:[]}});const r=await loadPosFloorPlanAction('s');expect(r.ok&&r.snapshot.plan.zones).toEqual([]);expect(m.tables).not.toHaveBeenCalled();});
});
