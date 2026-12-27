import {expect,it,vi} from 'vitest';
import fs from 'node:fs';import ts from 'typescript';import vm from 'node:vm';
import {receiptClaimVisible} from '../src/domain/loyalty';
const order={id:'a',number:'B001',status:'paid',createdAt:'2026-10-08',subtotalSatang:4500,discountSatang:0,totalSatang:4500,lines:[],payments:[]};
function render(status:string,claimOrder='a',printer:any=undefined,bt:any=undefined){
 const exports:any={};const states=[{...order,status},{orderId:claimOrder,claim:{points:5,expiresAt:'2099-01-01',imageUri:'data:image/png;base64,AA=='}},'',false,0,printer,false,'',false,bt,false,false,0,false,null,true,null];let index=0;
 const source=fs.readFileSync(new URL('../src/Receipt.tsx',import.meta.url),'utf8');
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{exports,require:(name:string)=>{
  if(name==='react')return {createElement:(type:any,props:any,...children:any[])=>({type,props,children}),useState:()=>[states[index++],vi.fn()],useRef:(v:any)=>({current:v}),useEffect:vi.fn()};
  if(name==='react-native')return {Text:'Text',View:'View',Image:'Image',Pressable:'Pressable',ActivityIndicator:'ActivityIndicator',ScrollView:'ScrollView'};
  if(name==='@react-native-async-storage/async-storage')return {default:{}};
  if(name==='./domain/lan-printer')return {loadLanPrinter:async()=>null,lanPrinterLabel:()=>'192.168.1.20:9100 · 58 mm',lanPrintMessage:()=>''};
  if(name==='./printers/ReceiptPaper')return {ReceiptPaper:'ReceiptPaper'};
  if(name==='./domain/auto-print')return {autoPrintFailed:()=>false,autoPrintReady:()=>false,autoPrintTarget:()=>null,loadAutoPrint:async()=>false,takeAutoPrint:()=>false};
  if(name==='./domain/bt-printer')return {loadBtPrinter:async()=>null,btPrinterVia:()=>'Bluetooth',btPrinterLabel:(p:any)=>`${p.name} · 58 mm`,btPrintMessage:()=>''};
  if(name==='./domain/loyalty')return {receiptClaimVisible};if(name==='./domain/receipt-export')return {paperScale:(a:number,d:number)=>a>0?Math.min(1,a/d):1};if(name==='./theme')return {theme:{}};throw Error(name);
 }});
 return exports.Receipt({orderId:'a',request:vi.fn(),demo:false,storeName:'ร้านสาธิต'});
}
function flatten(n:any):any[]{return !n?[]:[n,...(n.children??[]).flat(Infinity).flatMap(flatten)];}
it('shows a paid bill once, as the receipt paper with its loyalty QR, even without a printer',()=>{
 const nodes=flatten(render('paid'));
 expect(nodes.filter(n=>n.type==='View').some(n=>(n.children??[]).flat(Infinity).some((c:any)=>typeof c==='string'))).toBe(false);
 const papers=nodes.filter(n=>n.type==='ReceiptPaper');expect(papers).toHaveLength(1);
 expect(papers[0].props.order.number).toBe('B001');expect(papers[0].props.claim.points).toBe(5);
 // The text list is not rendered next to the paper (no duplicate receipt).
 const text=nodes.filter(n=>n.type==='Text').map(n=>n.children.flat(Infinity).join('')).join(' ');expect(text).toContain('ใบเสร็จ');expect(text).not.toContain('รวมสินค้า');
 expect(nodes.filter(n=>n.type==='Image')).toHaveLength(0);
});
it('offers image and PDF export for paid bills only',()=>{
 const labels=(n:any[])=>n.map(x=>x.props?.accessibilityLabel).filter(Boolean);
 expect(labels(flatten(render('paid','other')))).toEqual(expect.arrayContaining(['ส่งใบเสร็จเป็นรูปภาพ','ส่งใบเสร็จเป็นไฟล์ PDF']));
 expect(labels(flatten(render('pending')))).not.toContain('ส่งใบเสร็จเป็นรูปภาพ');
});
it('does not render loyalty QR for unpaid or mismatched receipts',()=>{expect(flatten(render('pending')).some(n=>n.type==='Image')).toBe(false);expect(flatten(render('paid','b')).some(n=>n.type==='Image')).toBe(false);});

it('shows no WiFi print button until a LAN printer is saved',()=>{
 expect(flatten(render('paid')).some(n=>n.props?.accessibilityLabel==='พิมพ์ใบเสร็จผ่าน WiFi')).toBe(false);
});
it('renders the paper at printer width and waits for the loyalty QR before printing',()=>{
 const nodes=flatten(render('paid','a',{host:'192.168.1.20',port:9100,dots:576,cut:false}));
 const paper=nodes.find(n=>n.type==='ReceiptPaper');expect(paper.props.dots).toBe(576);expect(paper.props.claim.points).toBe(5);
 const button=nodes.find(n=>n.props?.accessibilityLabel==='พิมพ์ใบเสร็จผ่าน WiFi');expect(button.props.disabled).toBe(true);
});
it('enables WiFi printing for a paid receipt without a loyalty QR',()=>{
 const nodes=flatten(render('paid','other',{host:'192.168.1.20',port:9100,dots:384,cut:false}));
 expect(nodes.find(n=>n.type==='ReceiptPaper').props.claim).toBeNull();
 expect(nodes.find(n=>n.props?.accessibilityLabel==='พิมพ์ใบเสร็จผ่าน WiFi').props.disabled).toBe(false);
});
it('does not offer WiFi printing for an unpaid bill',()=>{
 expect(flatten(render('pending','other',{host:'192.168.1.20',port:9100,dots:384,cut:false})).some(n=>n.props?.accessibilityLabel==='พิมพ์ใบเสร็จผ่าน WiFi')).toBe(false);
});

it('offers Bluetooth printing when only a Bluetooth printer is saved, at its paper width',()=>{
 const nodes=flatten(render('paid','b',undefined,{id:'AA:BB',name:'PT-210',dots:576}));
 expect(nodes.some(n=>n.props?.accessibilityLabel==='พิมพ์ใบเสร็จผ่าน WiFi')).toBe(false);
 const bt=nodes.find(n=>n.props?.accessibilityLabel==='พิมพ์ใบเสร็จผ่าน Bluetooth');
 expect(bt?.props.disabled).toBe(false);
 expect(nodes.find(n=>n.type==='ReceiptPaper')?.props.dots).toBe(576);
});
it('shows both print buttons when WiFi and Bluetooth printers are saved, but not for unpaid bills',()=>{
 const both=flatten(render('paid','b',{host:'192.168.1.20',port:9100,dots:384,cut:false},{id:'AA:BB',name:'PT-210',dots:576}));
 expect(both.filter(n=>/พิมพ์ใบเสร็จผ่าน/.test(n.props?.accessibilityLabel??''))).toHaveLength(2);
 expect(both.find(n=>n.type==='ReceiptPaper')?.props.dots).toBe(384);
 expect(flatten(render('pending','b',undefined,{id:'AA:BB',name:'PT-210',dots:384})).some(n=>n.props?.accessibilityLabel==='พิมพ์ใบเสร็จผ่าน Bluetooth')).toBe(false);
});
it('lays out a separate paper at the Bluetooth width when the two printers differ, so nothing is scaled',()=>{
 const papers=flatten(render('paid','b',{host:'192.168.1.20',port:9100,dots:576,cut:false},{id:'AA:BB',name:'PT-210',dots:384})).filter(n=>n.type==='ReceiptPaper');
 expect(papers.map(p=>p.props.dots)).toEqual([576,384]);
 const same=flatten(render('paid','b',{host:'192.168.1.20',port:9100,dots:384,cut:false},{id:'AA:BB',name:'PT-210',dots:384})).filter(n=>n.type==='ReceiptPaper');
 expect(same).toHaveLength(1);
});
