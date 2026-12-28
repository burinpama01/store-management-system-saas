"use server";

import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { listStoreTables } from "@/modules/stores/repository";
import { getPublishedFloorPlan } from "@/modules/floor-plan/repository";
import { listTableBillsAction } from "./actions";
import type { FloorPlan } from "@/modules/floor-plan/types";
import type { FloorPlanTableSummary } from "@/modules/floor-plan/FloorPlanView";

export type PosFloorSnapshot = {storeId:string;plan:FloorPlan;tables:FloorPlanTableSummary[];revision:number;checkedAt:string;billDataStale:boolean};
/** Lazy POS read, scoped to current store. Never return round tokens or customer details. */
export async function loadPosFloorPlanAction(storeId:string):Promise<{ok:true;snapshot:PosFloorSnapshot}|{ok:false;error:string}> {
  try {
    const {ctx,resolved}=await getResolvedCurrentPermissions();
    if(ctx.storeId!==storeId||!resolved.can("pos.use"))return {ok:false,error:"ไม่มีสิทธิ์หรือเปลี่ยนสาขาแล้ว"};
    const layout=await getPublishedFloorPlan(storeId);
    if(!layout.plan.zones.length)return {ok:true,snapshot:{storeId,plan:layout.plan,tables:[],revision:layout.revision,checkedAt:new Date().toISOString(),billDataStale:false}};
    const [tablesResult,billsResult]=await Promise.all([listStoreTables(storeId),listTableBillsAction()]);
    if(tablesResult.error)return {ok:false,error:"โหลดสถานะโต๊ะไม่สำเร็จ โปรดใช้รายการโต๊ะ"};
    const totals=new Map(billsResult.bills.map(b=>[b.tableId,b]));
    const now=Date.now();
    return {ok:true,snapshot:{storeId,plan:layout.plan,revision:layout.revision,checkedAt:new Date().toISOString(),billDataStale:!!billsResult.error,tables:(tablesResult.data??[]).map(t=>{
      const bill=totals.get(t.id);
      const active=Boolean(t.sessionStartedAt&&(!t.sessionExpiresAt||Date.parse(t.sessionExpiresAt)>now));
      return {id:t.id,number:t.number,label:t.label,seats:t.seats,isActive:t.isActive,status:active?"occupied":t.status,sessionStartedAt:t.sessionStartedAt,expiresAt:t.sessionExpiresAt,...(billsResult.error?{}:{unpaidCount:(bill?.qrOrders.length??0)+(bill?.tickets.length??0),unpaidTotal:bill?.grandTotal??0,prepPending:bill?.qrOrders.filter(o=>o.prepStatus==="new"||o.prepStatus==="preparing").length??0})};
    })}};
  }catch{return {ok:false,error:"โหลดผังร้านไม่สำเร็จ โปรดใช้รายการโต๊ะ"};}
}
