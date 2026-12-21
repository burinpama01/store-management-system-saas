import type {PendingPayment} from './beam';

export function canAutoCheckBeam(pending:PendingPayment|null,demo:boolean,now=Date.now()):boolean {
 const qr=pending?.beam;
 return !demo && pending?.input.method==='beam' && pending.state==='beam_waiting' && !pending.orderId &&
  !!pending.input.gatewayPaymentId && !!qr && ['PENDING','REQUIRES_ACTION','PROCESSING'].includes(qr.status) &&
  (!qr.expiresAt || Date.parse(qr.expiresAt)>now);
}

/** ช่วงแรกลูกค้ากำลังสแกน ถามถี่ให้ขึ้นจ่ายแล้วเร็ว · เปิด QR ค้างนานค่อยผ่อนลง */
export const BEAM_FAST_MS=1500;
export const BEAM_SLOW_MS=3000;
export const BEAM_FAST_CHECKS=60;

/** Schedule after settlement, not at fixed intervals: slow requests cannot overlap. */
export function createBeamPolling(check:()=>Promise<void|boolean>,initialActive:boolean){
 let active=initialActive,stopped=false,inFlight=false,failures=0,checks=0;
 let timer:ReturnType<typeof setTimeout>|undefined;
 const clear=()=>{if(timer!==undefined){clearTimeout(timer);timer=undefined;}};
 const schedule=(delay:number)=>{clear();if(active&&!stopped&&!inFlight)timer=setTimeout(()=>void tick(),delay);};
 async function tick(){
  timer=undefined;if(stopped||!active||inFlight)return;inFlight=true;checks+=1;
  try{if(await check()===false)stopped=true;failures=0;}catch{failures=Math.min(failures+1,4);}
  finally{inFlight=false;schedule(failures?Math.min(3000*2**failures,30000):checks<BEAM_FAST_CHECKS?BEAM_FAST_MS:BEAM_SLOW_MS);}
 }
 schedule(BEAM_FAST_MS);
 return {setActive(next:boolean){if(next===active||stopped)return;active=next;clear();if(active)schedule(0);},stop(){stopped=true;clear();}};
}
