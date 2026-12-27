"use server";

import { createHash } from "node:crypto";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getReceiptSettings, getStore, getTable, listPrinters } from "@/modules/stores/repository";
import { readBillingStateStrict } from "@/modules/billing/billing-service";
import { canUseFeature } from "@/modules/billing/types";
import { readQuickPrintPromptPayId } from "@/modules/printing/table-quick-print-policy";
import { getTableQrSlipAction, listTableBillsAction } from "./actions";
import { buildTableBillReceipt } from "@/modules/printing/table-bill-receipt";
import { buildTableQrReceiptData } from "@/modules/printing/table-qr-slip";
import { tableDisplayName } from "@/shared/utils/table-name";
import { buildTableKitchenCopyReceipt } from "@/modules/printing/table-quick-print-kitchen";
import { resolveKitchenStationScope } from "@/modules/qr-ordering/kitchen-stations";
import type { PermissionKey } from "@/modules/tenants/types";
import type { ReceiptData, Printer } from "@/modules/printing/types";

export interface TableQuickPrintSnapshot {
  storeId: string;
  tableId: string;
  tableLabel: string;
  sessionStartedAt: string | null;
  qr: ReceiptData | null;
  unpaid: ReceiptData | null;
  printers: Printer[];
  kitchenCopies: {orderId:string;orderNumber:string}[];
  fingerprint: string;
}

/** อ่านข้อมูลล่าสุดเท่านั้น ไม่เปิด/ปิดโต๊ะ ไม่ส่งออเดอร์หรือชำระเงิน */
export async function loadTableQuickPrintAction(input: {storeId: string; tableId: string}): Promise<{ok:true;snapshot:TableQuickPrintSnapshot}|{ok:false;error:string}> {
  try {
    const {user,ctx, resolved} = await getResolvedCurrentPermissions();
    if (ctx.storeId !== input.storeId || !resolved.can("pos.use")) return {ok:false,error:"ไม่มีสิทธิ์หรือเปลี่ยนสาขาแล้ว กรุณาเปิดใหม่"};
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.tableId)) return {ok:false,error:"โต๊ะไม่ถูกต้อง"};
    const [tableResult, storeResult, settingsResult, billsResult, printersResult, billingState] = await Promise.all([
      getTable(input.tableId,ctx.storeId),getStore(ctx.storeId),getReceiptSettings(ctx.storeId),listTableBillsAction(),listPrinters(ctx.storeId,ctx.organizationId),readBillingStateStrict(ctx.organizationId),
    ]);
    const table=tableResult.data, store=storeResult.data;
    if (!table?.isActive || !store || table.storeId !== ctx.storeId) return {ok:false,error:"ไม่พบโต๊ะที่ใช้งานในสาขานี้"};
    if (tableResult.error || storeResult.error || settingsResult.error || billsResult.error || printersResult.error) return {ok:false,error:"โหลดข้อมูลโต๊ะ บิล หรือเครื่องพิมพ์ไม่ครบ กรุณาลองใหม่ก่อนพิมพ์"};
    const active=Boolean(table.sessionStartedAt && Number.isFinite(Date.parse(table.sessionStartedAt)) && Date.parse(table.sessionStartedAt)<=Date.now() && (!table.sessionExpiresAt || Date.parse(table.sessionExpiresAt)>Date.now()));
    const bill=billsResult.bills.find(b=>b.tableId===table.id);
    const settings=settingsResult.data ?? null;
    const promptpayId=bill ? await readQuickPrintPromptPayId(ctx.storeId,ctx.organizationId,settings?.promptpayId) : null;
    const unpaid=bill ? {...buildTableBillReceipt(bill,settings,store.name,{status:"unpaid"},!promptpayId),promptpayId:promptpayId??undefined,showQrPayment:!!promptpayId&&bill.grandTotal>0,footerImageUrl:undefined} : null;
    let qr:ReceiptData|null=null;
    if (active && !!billingState && canUseFeature(billingState,"qrOrdering") && store.qrOrderingEnabled && table.qrEnabled && (store.qrOrderingMode!=="session_printed" || table.currentSessionId)) {
      const slipResult=await getTableQrSlipAction(table.id);
      // ตรวจรอบโต๊ะอีกรอบก่อนคืน QR ป้องกันปิด/เปิดใหม่ระหว่างโหลด
      const recheck=await getTable(table.id,ctx.storeId);
      const latest=recheck.data;
      if (!slipResult.error && slipResult.slip && latest?.isActive && latest.qrEnabled && latest.sessionStartedAt===table.sessionStartedAt && latest.currentSessionId===table.currentSessionId && latest.sessionExpiresAt===table.sessionExpiresAt && (!latest.sessionExpiresAt || Date.parse(latest.sessionExpiresAt)>Date.now())) {
        qr={...buildTableQrReceiptData({...slipResult.slip,paperWidth:settings?.paperWidth}),isReprint:true};
      }
    }
    const canCopy=!!bill&&resolved.can("orders.manage_qr")&&(await resolveKitchenStationScope(ctx.storeId,user.id,ctx.role)).canSeeAll;
    const kitchenCopies=canCopy?bill!.qrOrders.filter(order=>order.tableId===table.id&&!order.tableBill&&["preparing","ready","served"].includes(order.prepStatus)&&["open","pending_payment"].includes(order.status)&&order.items.some(item=>!item.voided)).map(order=>({orderId:order.id,orderNumber:order.orderNumber})):[];
    const fingerprint=createHash("sha256").update(JSON.stringify({tableId:table.id,session:table.currentSessionId??null,started:table.sessionStartedAt??null,expires:table.sessionExpiresAt??null,orders:bill?.qrOrders.map(order=>[order.id,order.status,order.prepStatus,order.items.map(item=>[item.id,item.voided])]),tickets:bill?.tickets.map(ticket=>ticket.id)})).digest("hex");
    return {ok:true,snapshot:{storeId:ctx.storeId,tableId:table.id,tableLabel:tableDisplayName(table),sessionStartedAt:table.sessionStartedAt??null,qr,unpaid,printers:printersResult.data??[],kitchenCopies,fingerprint}};
  } catch {
    return {ok:false,error:"ไม่สามารถตรวจข้อมูลล่าสุดของโต๊ะได้ กรุณาลองใหม่ก่อนพิมพ์"};
  }
}

/** สำเนาที่มีการเลือกออเดอร์แล้วเท่านั้น ไม่ส่งครัวหรือบันทึกสถานะ */
export async function loadTableKitchenCopyAction(input:{storeId:string;tableId:string;orderId:string}):Promise<{ok:true;data:ReceiptData;printers:Printer[]}|{ok:false;error:string}> {
 try{const {user,ctx,resolved}=await getResolvedCurrentPermissions();if(ctx.storeId!==input.storeId||!resolved.can("pos.use")||!resolved.can("orders.manage_qr"))return {ok:false,error:"ไม่มีสิทธิ์พิมพ์สำเนาครัว"};
 const [table,store,settings,bills,printers]=await Promise.all([getTable(input.tableId,ctx.storeId),getStore(ctx.storeId),getReceiptSettings(ctx.storeId),listTableBillsAction(),listPrinters(ctx.storeId,ctx.organizationId)]);
 const bill=bills.bills.find(x=>x.tableId===input.tableId);if(!table.data?.isActive||!store.data||!bill||table.error||store.error||bills.error||settings.error||printers.error)return {ok:false,error:"ไม่สามารถอ่านออเดอร์เดิมของโต๊ะได้"};
 const copy=await buildTableKitchenCopyReceipt({storeId:ctx.storeId,userId:user.id,role:ctx.role,can:(p)=>resolved.can(p as PermissionKey)},bill,input.orderId,store.data.name,settings.data?.paperWidth??"80mm");
 if(!copy.ok)return {ok:false,error:copy.error};return {ok:true,data:copy.data,printers:printers.data??[]};
 }catch{return {ok:false,error:"โหลดสำเนาออเดอร์ไม่สำเร็จ"};}
}
