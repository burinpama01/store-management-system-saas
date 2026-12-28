"use client";
import {useEffect,useState} from "react";
import {loadPosFloorPlanAction,type PosFloorSnapshot} from "./floor-plan-pos-actions";

/** Load only while table panel is open; suppress results after store/panel changes. */
export function usePosFloorPlan(storeId:string|undefined,active=true) {
 const [state,setState]=useState<{snapshot:PosFloorSnapshot|null;stale:boolean}>({snapshot:null,stale:false});
 useEffect(()=>{
   if(!storeId||!active)return;
   let alive=true,running=false;
   async function refresh(){if(running||document.visibilityState==="hidden")return;running=true;try{const r=await loadPosFloorPlanAction(storeId!);if(!alive)return;if(r.ok)setState({snapshot:r.snapshot,stale:false});else setState(s=>({snapshot:s.snapshot?.storeId===storeId?s.snapshot:null,stale:true}));}catch{if(alive)setState(s=>({snapshot:s.snapshot?.storeId===storeId?s.snapshot:null,stale:true}));}finally{running=false;}}
   void refresh(); const timer=window.setInterval(()=>void refresh(),15000); const visibility=()=>{if(document.visibilityState==="visible")void refresh();}; document.addEventListener("visibilitychange",visibility);
   return()=>{alive=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",visibility);};
 },[storeId,active]);
 return {snapshot:active&&state.snapshot?.storeId===storeId?state.snapshot:null,stale:state.stale};
}
