import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Image,Pressable,Text,View} from 'react-native';
import {paperScale} from './domain/receipt-export';
import type {NativeOrderDetail} from '../../../src/modules/native-pos/workflow-contracts';
import type {NativeReceiptClaim} from '../../../src/modules/native-pos/loyalty-contracts';
import {receiptClaimVisible} from './domain/loyalty';
import {theme} from './theme';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {loadLanPrinter,lanPrinterLabel,lanPrintMessage,type SavedLanPrinter} from './domain/lan-printer';
import {ReceiptPaper} from './printers/ReceiptPaper';
import {loadBtPrinter,btPrinterLabel,btPrinterVia,btPrintMessage,type SavedBtPrinter} from './domain/bt-printer';
import type {NativeReceiptHeader} from '../../../src/modules/native-pos/parity-contracts';
import {autoPrintFailed,autoPrintReady,autoPrintTarget,loadAutoPrint,takeAutoPrint,type AutoPrintTarget} from './domain/auto-print';
type Request=<T>(operation:string,body?:unknown)=>Promise<T>;
const money=(n:number)=>`฿${(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
export function Receipt({orderId,request,demo,storeName,header}:{orderId:string;request:Request;demo:boolean;storeName:string;header?:NativeReceiptHeader|null}){
 const [order,setOrder]=useState<NativeOrderDetail|null>(null);const [receipt,setReceipt]=useState<NativeReceiptClaim|null>(null);const [error,setError]=useState('');const [loading,setLoading]=useState(false);const [now,setNow]=useState(Date.now());
 const generation=useRef(0);const lock=useRef(false);
 // Printing state is declared after the receipt state on purpose (UI tests rely on hook order).
 const [printer,setPrinter]=useState<SavedLanPrinter|null>(null);const [printing,setPrinting]=useState(false);const [printMessage,setPrintMessage]=useState('');const [qrReady,setQrReady]=useState(false);
 const [btPrinter,setBtPrinter]=useState<SavedBtPrinter|null>(null);
 const [logoReady,setLogoReady]=useState(false);const [btLogoReady,setBtLogoReady]=useState(false);
 const [boxWidth,setBoxWidth]=useState(0);const [exporting,setExporting]=useState(false);
 // Auto print after payment (appended last: UI tests rely on hook order).
 const [autoOn,setAutoOn]=useState<boolean|null>(null);const [printersLoaded,setPrintersLoaded]=useState(false);const [autoFailed,setAutoFailed]=useState<AutoPrintTarget|null>(null);
 const paper=useRef<View>(null);const btPaper=useRef<View>(null);const printLock=useRef(false);const alive=useRef(true);
 // If the QR image never reports load/error, do not leave printing disabled forever.
 const qrUri=receipt?.claim?.imageUri;
 useEffect(()=>{if(!qrUri)return;const t=setTimeout(()=>{if(alive.current)setQrReady(true)},3000);return()=>clearTimeout(t);},[qrUri]);
 // Same for the store logo: print without it rather than never.
 const logoUri=header?.logoUrl;
 useEffect(()=>{setLogoReady(false);setBtLogoReady(false);if(!logoUri)return;const t=setTimeout(()=>{if(alive.current){setLogoReady(true);setBtLogoReady(true);}},5000);return()=>clearTimeout(t);},[logoUri]);
 useEffect(()=>{alive.current=true;void Promise.all([loadLanPrinter(AsyncStorage).then(p=>{if(alive.current)setPrinter(p)}),loadBtPrinter(AsyncStorage).then(p=>{if(alive.current)setBtPrinter(p)})]).then(()=>{if(alive.current)setPrintersLoaded(true)});void loadAutoPrint(AsyncStorage).then(v=>{if(alive.current)setAutoOn(v)});return()=>{alive.current=false};},[]);
 async function printLan():Promise<boolean|null>{
  if(!printer||!order||order.status!=='paid'||printLock.current)return null;takeAutoPrint(orderId);printLock.current=true;setPrinting(true);setPrintMessage('');setAutoFailed(null);
  try{const {printViewToLan}=await import('./printers/lan-print');const result=await printViewToLan(paper,printer);if(alive.current)setPrintMessage(lanPrintMessage(result.state,result.error));return autoPrintFailed(result.state);}
  catch(e){if(alive.current)setPrintMessage(e instanceof Error?e.message:'พิมพ์ใบเสร็จไม่สำเร็จ');return true;}
  finally{printLock.current=false;if(alive.current)setPrinting(false);}
 }
 async function printBt():Promise<boolean|null>{
  if(!btPrinter||!order||order.status!=='paid'||printLock.current)return null;takeAutoPrint(orderId);printLock.current=true;setPrinting(true);setPrintMessage('');setAutoFailed(null);
  try{const {printViewToBluetooth}=await import('./printers/bt-print');// A second paper exists only when the Bluetooth printer's width differs from the WiFi one.
  const result=await printViewToBluetooth(printer&&printer.dots!==btPrinter.dots?btPaper:paper,btPrinter);if(alive.current)setPrintMessage(btPrintMessage(result.state,result.error,btPrinterVia(btPrinter)!=='Bluetooth'));return autoPrintFailed(result.state);}
  catch(e){if(alive.current)setPrintMessage(e instanceof Error?e.message:'พิมพ์ใบเสร็จไม่สำเร็จ');return true;}
  finally{printLock.current=false;if(alive.current)setPrinting(false);}
 }
 async function exportReceipt(kind:'image'|'pdf'){
  if(!order||order.status!=='paid'||printLock.current)return;printLock.current=true;setExporting(true);setPrintMessage('');
  try{const share=await import('./printers/receipt-share');const dots=printer?.dots??btPrinter?.dots??384;if(kind==='image')await share.shareReceiptImage(paper,order.number,dots);else await share.shareReceiptPdf(paper,dots);}
  catch(e){if(alive.current)setPrintMessage(e instanceof Error?e.message:'ส่งออกใบเสร็จไม่สำเร็จ');}
  finally{printLock.current=false;if(alive.current)setExporting(false);}
 }
 async function load(){if(lock.current)return;lock.current=true;const version=++generation.current;setLoading(true);setError('');setReceipt(null);setQrReady(false);
  try{const result=await request<{order:NativeOrderDetail}>(`order-detail?id=${encodeURIComponent(orderId)}`);if(version!==generation.current)return;if(result.order.id!==orderId)throw new Error('ใบเสร็จไม่ตรงกับบิล');setOrder(result.order);
   if(result.order.status==='paid'&&!demo){try{const claim=await request<NativeReceiptClaim>('receipt',{orderId});if(version===generation.current)setReceipt(claim);}catch(e){if(version===generation.current)setError(e instanceof Error?e.message:'โหลด QR รับแต้มไม่ได้');}}
  }catch(e){if(version===generation.current)setError(e instanceof Error?e.message:'โหลดใบเสร็จไม่ได้');}finally{if(version===generation.current){setLoading(false);lock.current=false;}}
 }
 useEffect(()=>{void load();const timer=setInterval(()=>setNow(Date.now()),30000);return()=>{generation.current++;lock.current=false;clearInterval(timer)};},[orderId]);
 // With a printer set up the paper preview below is the receipt itself: do not list the bill twice.
 const paperShown=!!order&&order.status==='paid';
 const claimNow=!!order&&receiptClaimVisible(order,receipt,now)&&!!receipt?.claim;const twoPapersNow=!!(printer&&btPrinter&&printer.dots!==btPrinter.dots);
 const paperReady=boxWidth>0&&!(claimNow&&!qrReady)&&!(!!logoUri&&(!logoReady||(twoPapersNow&&!btLogoReady)));
 async function autoPrint(target:AutoPrintTarget){const failed=target==='lan'?await printLan():await printBt();if(failed&&alive.current)setAutoFailed(target);}
 // After payment on this device: print once to the saved printer (WiFi first), never in demo mode.
 // A manual print takes the bill's turn first (takeAutoPrint in printLan/printBt), so it is never printed twice.
 // printer/btPrinter are not deps on purpose: printersLoaded is set only after both are final.
 useEffect(()=>{
  if(autoOn===false){takeAutoPrint(orderId);return;}
  if(!autoPrintReady({demo,enabled:autoOn,printersLoaded,paid:!!order&&order.id===orderId&&order.status==='paid',busy:loading||printing||exporting,paperReady}))return;
  // Let the paper finish laying out before it is captured.
  const t=setTimeout(()=>{if(!alive.current||!takeAutoPrint(orderId))return;const target=autoPrintTarget(printer,btPrinter);
   if(!target){setPrintMessage('เปิดพิมพ์ใบเสร็จอัตโนมัติไว้ แต่ยังไม่ได้บันทึกเครื่องพิมพ์ Bluetooth หรือ WiFi');return;}void autoPrint(target);},400);
  return()=>clearTimeout(t);
 },[autoOn,printersLoaded,order,orderId,loading,printing,exporting,paperReady,demo]);
 return <View style={{backgroundColor:'#fff',padding:20,borderRadius:16,gap:14}}>
  <Text style={{color:theme.text,fontSize:24,fontWeight:'700'}}>ใบเสร็จ · {header?.storeName||storeName}</Text>{demo&&<Text>สาธิตเท่านั้น ไม่มีแต้มจริงหรือ QR รับแต้ม</Text>}
  {loading&&<ActivityIndicator color={theme.primary}/>}
  {order&&!paperShown&&<><Text style={{fontSize:20,fontWeight:'700'}}>{order.number}</Text><Text>{new Date(order.createdAt).toLocaleString('th-TH')} · {order.status}</Text>
   {order.lines.map(l=><View key={l.key} style={{gap:4}}><Text>{l.name} × {l.quantity}</Text>{l.choiceLabel?<Text>{l.choiceLabel}</Text>:null}<Text>{money(l.unitSatang*l.quantity)}</Text>{l.note?<Text>{l.note}</Text>:null}</View>)}
   <Text>รวมสินค้า {money(order.subtotalSatang)}</Text><Text>ส่วนลด {money(order.discountSatang)}</Text><Text style={{fontSize:24,fontWeight:'700'}}>ยอดสุทธิ {money(order.totalSatang)}</Text>
   {order.payments.map((p,i)=><Text key={i}>{p.method} · {p.status} · {money(p.amountSatang)}{p.receivedSatang!==undefined?` · รับ ${money(p.receivedSatang)} ทอน ${money(p.changeSatang??0)}`:''}</Text>)}
   {receiptClaimVisible(order,receipt,now)&&receipt?.claim&&<View style={{gap:10,alignItems:'center'}}><Text style={{fontSize:20,fontWeight:'700'}}>สแกนรับ {receipt.claim.points} แต้ม</Text><Image accessibilityLabel="QR รับแต้มบนใบเสร็จ" source={{uri:receipt.claim.imageUri}} resizeMode="contain" style={{width:'100%',maxWidth:320,height:320}}/><Text>ใช้ได้ถึง {new Date(receipt.claim.expiresAt).toLocaleString('th-TH')}</Text></View>}
  </>}
  {order&&receipt&&!paperShown&&(!receipt.claim||!receiptClaimVisible(order,receipt,now))&&<Text style={{color:theme.muted}}>ไม่มี QR รับแต้มที่ใช้ได้สำหรับใบเสร็จนี้ · บิลผูกลูกค้าจะรับแต้มผ่านระบบเดิม</Text>}
  {order&&order.status==='paid'&&(()=>{const claim=receiptClaimVisible(order,receipt,now)&&receipt?.claim?receipt.claim:null;const twoPapers=!!(printer&&btPrinter&&printer.dots!==btPrinter.dots);const waitQr=(!!claim&&!qrReady)||(!!logoUri&&(!logoReady||(twoPapers&&!btLogoReady)));const off=printing||exporting||loading||waitQr;
   // Each printer prints a paper laid out at its own width (no scaling).
   const dots=printer?.dots??btPrinter?.dots??384;
   return <View style={{gap:10}} onLayout={event=>setBoxWidth(event.nativeEvent.layout.width)}>
    {printer||btPrinter?<Text style={{color:theme.text,fontWeight:'700'}}>{[printer&&`พิมพ์ผ่าน WiFi · ${lanPrinterLabel(printer)}`,btPrinter&&`พิมพ์ผ่าน ${btPrinterVia(btPrinter)} · ${btPrinterLabel(btPrinter)}`].filter(Boolean).join('\n')}</Text>:null}
    <FitPaper available={boxWidth} dots={dots}><ReceiptPaper key={logoUri??'no-logo'} ref={paper} order={order} storeName={storeName} header={header} dots={dots} claim={claim} onQrLoad={()=>setQrReady(true)} onLogoLoad={()=>setLogoReady(true)}/></FitPaper>
    {printer&&btPrinter&&printer.dots!==btPrinter.dots?<FitPaper available={boxWidth} dots={btPrinter.dots}><ReceiptPaper key={logoUri??'no-logo'} ref={btPaper} order={order} storeName={storeName} header={header} dots={btPrinter.dots} claim={claim} onLogoLoad={()=>setBtLogoReady(true)}/></FitPaper>:null}
    {printer?<Pressable accessibilityRole="button" accessibilityLabel="พิมพ์ใบเสร็จผ่าน WiFi" disabled={off} onPress={()=>void printLan()} style={{minHeight:52,padding:16,borderRadius:12,backgroundColor:off?theme.soft:theme.primary}}><Text style={{color:off?theme.muted:'#fff',fontWeight:'700'}}>{printing?'กำลังส่งงานพิมพ์…':waitQr?'กำลังเตรียมภาพ…':'พิมพ์ใบเสร็จ (WiFi)'}</Text></Pressable>:null}
    {btPrinter?<Pressable accessibilityRole="button" accessibilityLabel={`พิมพ์ใบเสร็จผ่าน ${btPrinterVia(btPrinter)}`} disabled={off} onPress={()=>void printBt()} style={{minHeight:52,padding:16,borderRadius:12,backgroundColor:off?theme.soft:theme.primary}}><Text style={{color:off?theme.muted:'#fff',fontWeight:'700'}}>{printing?'กำลังส่งงานพิมพ์…':waitQr?'กำลังเตรียมภาพ…':`พิมพ์ใบเสร็จ (${btPrinterVia(btPrinter)})`}</Text></Pressable>:null}
    <View style={{flexDirection:'row',gap:10}}>
     <Pressable accessibilityRole="button" accessibilityLabel="ส่งใบเสร็จเป็นรูปภาพ" disabled={off} onPress={()=>void exportReceipt('image')} style={{flex:1,minHeight:52,padding:14,borderRadius:12,backgroundColor:theme.soft,opacity:off?.5:1,alignItems:'center',justifyContent:'center'}}><Text style={{color:theme.primary,fontWeight:'700'}}>{exporting?'กำลังเตรียมไฟล์…':'ส่งเป็นรูปภาพ'}</Text></Pressable>
     <Pressable accessibilityRole="button" accessibilityLabel="ส่งใบเสร็จเป็นไฟล์ PDF" disabled={off} onPress={()=>void exportReceipt('pdf')} style={{flex:1,minHeight:52,padding:14,borderRadius:12,backgroundColor:theme.soft,opacity:off?.5:1,alignItems:'center',justifyContent:'center'}}><Text style={{color:theme.primary,fontWeight:'700'}}>{exporting?'กำลังเตรียมไฟล์…':'ส่งเป็น PDF'}</Text></Pressable>
    </View>
    {autoFailed?<View accessibilityRole="alert" style={{gap:8,padding:12,borderRadius:12,borderWidth:1,borderColor:theme.danger}}><Text style={{color:theme.danger,fontWeight:'700'}}>พิมพ์ใบเสร็จอัตโนมัติไม่ออก · ตรวจเครื่องพิมพ์ ({autoFailed==='lan'?'WiFi':btPrinter?btPrinterVia(btPrinter):'Bluetooth'}) แล้วกดพิมพ์ใหม่</Text>
     <Pressable accessibilityRole="button" accessibilityLabel="พิมพ์ใบเสร็จใหม่" disabled={off} onPress={()=>void autoPrint(autoFailed)} style={{minHeight:48,padding:12,borderRadius:12,backgroundColor:off?theme.soft:theme.danger,alignItems:'center'}}><Text style={{color:off?theme.muted:'#fff',fontWeight:'700'}}>{printing?'กำลังส่งงานพิมพ์…':'พิมพ์ใหม่'}</Text></Pressable></View>:null}
    {printMessage?<Text accessibilityRole="alert" style={{color:theme.text,lineHeight:22}}>{printMessage}</Text>:null}
   </View>;})()}
  {error?<Text accessibilityRole="alert" style={{color:theme.danger}}>โหลดใบเสร็จหรือ QR รับแต้มไม่ครบ: {error} · ไม่เปลี่ยนผลชำระของบิล</Text>:null}
  <Pressable accessibilityRole="button" disabled={loading} onPress={()=>void load()} style={{minHeight:52,padding:16,borderRadius:12,backgroundColor:theme.soft}}><Text style={{color:theme.primary,fontWeight:'700'}}>โหลดใบเสร็จล่าสุด</Text></Pressable>
 </View>;
}

/**
 * Shows a paper laid out at the printer's dot width shrunk to the space on screen. Only the wrapper is
 * scaled: the paper view itself keeps its real width, so print capture and exported files are unchanged.
 */
function FitPaper({available,dots,children}:{available:number;dots:number;children:React.ReactNode}){
 const [height,setHeight]=useState(0);
 // Wait for the first measure: otherwise a phone briefly shows the paper at full printer width.
 if(!(available>0))return null;
 const scale=paperScale(available,dots);
 return <View style={{width:dots*scale,height:height?height*scale:undefined,alignSelf:'center',overflow:'hidden',borderWidth:1,borderColor:theme.border}}>
  <View onLayout={event=>setHeight(event.nativeEvent.layout.height)} style={{width:dots,transform:[{scale}],transformOrigin:'top left'}}>{children}</View>
 </View>;
}
