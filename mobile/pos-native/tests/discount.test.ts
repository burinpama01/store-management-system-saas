import {describe,expect,it,vi} from 'vitest';
import fs from 'node:fs';import ts from 'typescript';import vm from 'node:vm';
import * as discount from '../src/domain/discount';
const {discountKey,discountSatang,maxDiscountSatang,presetsFor}=discount;

describe('ส่วนลดท้ายบิล (เหมือนเว็บ)',()=>{
 it('ปุ่มลัด % ใช้ได้เสมอ ส่วนบาทต้องน้อยกว่ายอด',()=>{
  expect(presetsFor(4500).map(p=>p.label)).toEqual(['5%','10%','20%','฿10','฿20']);
  expect(presetsFor(100000).map(p=>p.label)).toEqual(['5%','10%','20%','฿10','฿20','฿50']);
  expect(presetsFor(1000).map(p=>p.label)).toEqual(['5%','10%','20%']);
 });
 it('แปลง % และบาทเป็นสตางค์ ปัดเศษสตางค์',()=>{
  expect(discountSatang('percentage','10',12345)).toBe(1235);
  expect(discountSatang('amount','15.5',12345)).toBe(1550);
  expect(discountSatang('amount','20',12345)).toBe(2000);
 });
 it('ไม่รับค่าว่าง/ศูนย์/รูปแบบผิด/% เกิน 100',()=>{
  for(const v of ['','0','0.00','abc','1.234','-5'])expect(discountSatang('amount',v,5000)).toBeNull();
  expect(discountSatang('percentage','101',5000)).toBeNull();
 });
 it('ลดได้ไม่ถึงยอดบิล (ระบบไม่รับบิลยอด 0)',()=>{
  expect(maxDiscountSatang(5000)).toBe(4999);
  expect(discountSatang('percentage','100',5000)).toBe(4999);
  expect(discountSatang('amount','80',5000)).toBe(4999);
 });
 it('แป้นตัวเลข: จุดครั้งเดียว ทศนิยม 2 ตำแหน่ง ตัดศูนย์นำหน้า',()=>{
  let v='';for(const k of ['0','5','.','.','2','5','9'])v=discountKey(v,k);
  expect(v).toBe('5.25');
  expect(discountKey('','.')).toBe('0.');
  expect(discountKey('12','backspace')).toBe('1');
  expect(discountKey('12','clear')).toBe('');
  expect(discountKey('12345678','9')).toBe('12345678');
 });
});

describe('ยอดสรุปท้ายบิล',()=>{
 it('ยังไม่ตรวจยอด: หักส่วนลดบาทได้เลย คูปองรอตรวจตอนรับชำระ',()=>{
  expect(discount.billSummary(12000,{manualDiscountSatang:1000,couponCode:' SAVE5 '},null)).toEqual({subtotalSatang:12000,manualDiscountSatang:1000,couponCode:'SAVE5',couponDiscountSatang:null,totalSatang:11000,confirmed:false});
  expect(discount.billSummary(12000,{},null)).toMatchObject({manualDiscountSatang:0,couponCode:null,couponDiscountSatang:0,totalSatang:12000});
 });
 it('ส่วนลดเท่ายอดบิล (เช่นลบสินค้าออกทีหลัง) ไม่แสดงยอด ฿0',()=>{
  expect(discount.billSummary(1000,{manualDiscountSatang:1000},null)).toMatchObject({manualDiscountSatang:999,totalSatang:1});
 });
 it('ตรวจยอดแล้ว: ใช้ตัวเลขจากระบบ',()=>{
  const quote={subtotalSatang:12000,manualDiscountSatang:1000,couponDiscountSatang:550,totalSatang:10450,couponCode:'SAVE5'};
  expect(discount.billSummary(12000,{manualDiscountSatang:1000,couponCode:'SAVE5'},quote)).toEqual({...quote,confirmed:true});
 });
});

function component(){const exports:any={};const source=fs.readFileSync(new URL('../src/DiscountTools.tsx',import.meta.url),'utf8');
 let state:any[]=[];let i=0;
 const React={createElement:(type:any,props:any,...children:any[])=>({type,props,children}),Fragment:'Fragment'};
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{exports,require:(name:string)=>{
  if(name==='react')return {__esModule:true,default:React,...React,useState:(init:any)=>{const k=i++;if(!(k in state))state[k]=init;return [state[k],(next:any)=>{state[k]=typeof next==='function'?next(state[k]):next;}];}};
  if(name==='./theme')return{theme:{}};if(name==='./domain/discount')return discount;
  if(name==='react-native')return{View:'View',Text:'Text',Pressable:'Pressable',StyleSheet:{create:(x:any)=>x}};throw Error(name);}});
 return (props:any)=>{i=0;return exports.DiscountTools(props);};}
function flatten(node:any):any[]{return !node||typeof node!=='object'?[]:[node,...(node.children??[]).flat(Infinity).flatMap(flatten)];}
const press=(nodes:any[],label:string)=>nodes.find(n=>n.type==='Pressable'&&n.props.accessibilityLabel===label);

describe('แผงส่วนลดในแอป',()=>{
 it('แตะปุ่มลัด 10% แล้วใช้ส่วนลดทันที',()=>{
  const apply=vi.fn();const render=component();const nodes=flatten(render({subtotalSatang:12000,valueSatang:0,disabled:false,apply}));
  press(nodes,'ส่วนลด 10%').props.onPress();expect(apply).toHaveBeenCalledWith(1200);
 });
 it('กรอกเองด้วยแป้น แล้วปุ่มใช้ส่วนลดบอกยอด',()=>{
  const apply=vi.fn();const render=component();const props={subtotalSatang:12000,valueSatang:0,disabled:false,apply};
  let nodes=flatten(render(props));expect(press(nodes,'ใช้ส่วนลด').props.disabled).toBe(true);
  press(nodes,'เลข 2').props.onPress();nodes=flatten(render(props));press(nodes,'เลข 5').props.onPress();nodes=flatten(render(props));
  const btn=press(nodes,'ใช้ส่วนลด');expect(btn.props.disabled).toBe(false);btn.props.onPress();expect(apply).toHaveBeenCalledWith(2500);
 });
 it('มีส่วนลดอยู่ → แสดงยอดและปุ่มล้าง (ส่ง 0)',()=>{
  const apply=vi.fn();const nodes=flatten(component()({subtotalSatang:12000,valueSatang:1000,disabled:false,apply}));
  press(nodes,'ล้างส่วนลด').props.onPress();expect(apply).toHaveBeenCalledWith(0);
 });
 it('ล็อกบิลอยู่ → ปุ่มทั้งหมดกดไม่ได้',()=>{
  const nodes=flatten(component()({subtotalSatang:12000,valueSatang:0,disabled:true,apply:vi.fn()}));
  expect(nodes.filter(n=>n.type==='Pressable').every(n=>n.props.disabled===true)).toBe(true);
 });
});
