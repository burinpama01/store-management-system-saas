import {expect,it} from 'vitest';
import fs from 'node:fs';import ts from 'typescript';import vm from 'node:vm';
import * as logo from '../src/domain/receipt-logo';import * as lines from '../src/domain/receipt-lines';
function paper(){const exports:any={};const source=fs.readFileSync(new URL('../src/printers/ReceiptPaper.tsx',import.meta.url),'utf8');
 const React={createElement:(type:any,props:any,...children:any[])=>({type,props,children}),Fragment:'Fragment',forwardRef:(f:any)=>(p:any)=>f(p,null),useState:(v:any)=>[v,()=>undefined]};
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{exports,require:(name:string)=>{
  if(name==='react')return {__esModule:true,default:React,...React};if(name==='react-native')return{View:'View',Text:'Text',Image:'Image'};
  if(name==='../domain/receipt-logo')return logo;if(name==='../domain/receipt-lines')return lines;throw Error(name);}});
 return exports.ReceiptPaper;}
function text(node:any):string{if(node==null||node===false)return '';if(typeof node!=='object')return String(node);return (node.children??[]).flat(Infinity).map(text).join(' ');}
const order={id:'o1',number:'A-12',status:'paid',totalSatang:6000,createdAt:'2026-12-19T03:00:00Z',lines:[],subtotalSatang:6000,discountSatang:0,payments:[]};

it('บิลผูกลูกค้าพิมพ์แต้มที่ได้ แต้มคงเหลือ และภารกิจสะสม (เหมือนใบเสร็จเว็บ)',()=>{
 const out=text(paper()({order:{...order,loyalty:{pointsEarned:6,pointsBalance:106.5},missions:[{name:'ดื่มครบ 10 แก้ว',progress:'4/10',note:'อีก 6 ชิ้น ได้รางวัล!'}]},storeName:'ร้าน',dots:384}));
 expect(out).toContain('สะสมแต้ม');expect(out).toContain('แต้มที่ได้รับ');expect(out).toContain('+6');
 expect(out).toContain('แต้มคงเหลือ');expect(out).toContain('106.5');
 expect(out).toContain('ภารกิจสะสม');expect(out).toContain('4/10');expect(out).toContain('อีก 6 ชิ้น ได้รางวัล!');
});
it('บิลไม่ผูกลูกค้าไม่มีส่วนแต้ม',()=>{
 const out=text(paper()({order,storeName:'ร้าน',dots:384}));
 expect(out).not.toContain('สะสมแต้ม');expect(out).not.toContain('ภารกิจสะสม');
});
