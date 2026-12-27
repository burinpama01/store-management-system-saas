import {expect,it,vi} from 'vitest';
import fs from 'node:fs';import {beamCardState} from '../src/domain/beam';import ts from 'typescript';import vm from 'node:vm';
function component(){const exports:any={};const source=fs.readFileSync(new URL('../src/BeamPayment.tsx',import.meta.url),'utf8');vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText,{exports,require:(name:string)=>{if(name==='react')return {createElement:(type:any,props:any,...children:any[])=>({type,props,children})};if(name==='./QrImage')return{QrImage:'Image'};if(name==='./theme')return{theme:{}};if(name==='./domain/beam-polling')return{canAutoCheckBeam:()=>false};if(name==='./domain/beam')return{beamCardState};if(name==='react-native')return{View:'View',Text:'Text',Image:'Image',Pressable:'Pressable',StyleSheet:{create:(x:any)=>x}};throw Error(name);}});return exports;}
function flatten(node:any):any[]{return !node?[]:[node,...(node.children??[]).flat(Infinity).flatMap(flatten)];}
it('shows local QR and a disabled status action while busy, without a cashier paid switch',()=>{
 const check=vi.fn();const tree=component().BeamPayment({pending:{input:{expectedTotalSatang:6500},beam:{status:'PENDING',imageUri:'data:image/png;base64,AA==',expiresAt:null}},busy:true,demo:false,onCheck:check});const nodes=flatten(tree);const button=nodes.find(n=>n.type==='Pressable');expect(button.props.disabled).toBe(true);expect(button.props.accessibilityLabel).toBe('ตรวจสถานะ Beam');expect(nodes.find(n=>n.type==='Image').props.source.uri).toMatch(/^data:/);expect(nodes.filter(n=>n.type==='Pressable')).toHaveLength(1);
});

const waiting:any={operationId:'op',state:'beam_waiting',input:{method:'beam',expectedTotalSatang:3200,gatewayPaymentId:'g'},beam:{gatewayPaymentId:'g',totalSatang:3200,status:'PENDING',imageUri:'data:image/png;base64,AA==',expiresAt:null}};
const buttons=(props:any)=>flatten(component().BeamPayment({pending:waiting,busy:false,demo:false,onCheck:()=>undefined,...props})).filter(n=>n.type==='Pressable');
it('an unusable QR offers only "change payment method" — no close button',()=>{
 const onChangeMethod=vi.fn();const list=buttons({state:'unusable',onChangeMethod});
 expect(list.map(n=>n.props.accessibilityLabel)).toEqual(['เปลี่ยนวิธีชำระเงิน']);list[0].props.onPress();expect(onChangeMethod).toHaveBeenCalledTimes(1);
});
it('never offers a method change while the QR works, money arrived, or the feature is off',()=>{
 for(const state of ['waiting','locked'])expect(buttons({state,onChangeMethod:vi.fn()}).map(n=>n.props.accessibilityLabel)).toEqual(['ตรวจสถานะ Beam']);
 expect(buttons({state:'unusable'}).map(n=>n.props.accessibilityLabel)).toEqual(['ตรวจสถานะ Beam']);
 expect(buttons({state:'creating',onChangeMethod:vi.fn()})).toHaveLength(0);
});
it('floats over the sale page instead of pushing it, and lets touches around the card through',()=>{
 const source=fs.readFileSync(new URL('../src/BeamPayment.tsx',import.meta.url),'utf8');expect(source).toContain('pointerEvents="box-none"');expect(source).toMatch(/overlay:\{position:'absolute'/);
 const app=fs.readFileSync(new URL('../App.tsx',import.meta.url),'utf8');expect(app.match(/<BeamCard /g)).toHaveLength(1);expect(app).not.toContain('<BeamPayment ');
 expect(app).toContain('FEATURES.beamChangeMethod ? ()=>void run(changeBeamMethod) : undefined');
});
it('decides when a QR is unusable',()=>{
 const at=(patch:any={},o:any={})=>beamCardState({...waiting,...patch},{busy:false,demo:false,imageFailed:false,now:1000,...o});const qr=(patch:any)=>({beam:{...waiting.beam,...patch}});
 expect(at()).toBe('waiting');expect(at({},{imageFailed:true})).toBe('unusable');expect(at(qr({imageUri:null}))).toBe('unusable');
 expect(at(qr({expiresAt:new Date(999).toISOString()}))).toBe('unusable');expect(at(qr({expiresAt:new Date(5000).toISOString()}))).toBe('waiting');
 for(const status of ['EXPIRED','FAILED','CANCELLED'])expect(at(qr({status}))).toBe('unusable');
 for(const status of ['PAID','LATE_PAID','REVIEW_REQUIRED','REFUND_PENDING'])expect(at(qr({status,imageUri:null}),{imageFailed:true})).toBe('locked');
 expect(at({beam:undefined,state:'beam_creating'},{busy:true})).toBe('creating');expect(at({beam:undefined,state:'beam_creating'})).toBe('unusable');
 expect(at({orderId:'o'},{imageFailed:true})).toBe('locked');for(const state of ['sending','unknown','partial'])expect(at({state},{imageFailed:true})).toBe('locked');
});
it('an expired QR says so, disappears, and offers the change button by itself',()=>{
 const nodes=flatten(component().BeamPayment({pending:waiting,busy:false,demo:false,expired:true,state:'unusable',onCheck:()=>undefined,onChangeMethod:()=>undefined}));
 expect(nodes.some(n=>n.type==='Image')).toBe(false);expect(nodes.some(n=>n.children?.flat?.().includes('QR หมดอายุแล้ว'))).toBe(true);
 expect(nodes.filter(n=>n.type==='Pressable').map(n=>n.props.accessibilityLabel)).toEqual(['เปลี่ยนวิธีชำระเงิน']);
});
