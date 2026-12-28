import {describe,it,expect} from 'vitest';
import {logicalTableRect,nativeTableStatus,unplacedTableIds,nativeSeatPositions} from '../src/domain/floor-plan';
import type {NativeTable} from '../../../src/modules/native-pos/parity-contracts';
const table=(id:string,override:Partial<NativeTable>={}):NativeTable=>({id,label:id,occupied:false,noExpiry:false,expiresAt:null,unpaidCount:0,unpaidSatang:0,...override});
describe('native read-only floor layout',()=>{
 it('scales actual table object positions with unchanged table ID',()=>{const obj={id:'p',kind:'table' as const,tableId:'a',x:12,y:21,width:30,height:40,rotation:45};expect(logicalTableRect(obj,2)).toEqual({left:24,top:42,width:60,height:80});expect(obj.tableId).toBe('a');});
 it('renders passive chair positions capped at eight',()=>{const obj={id:'a',kind:'table' as const,x:100,y:100,width:80,height:80,rotation:0,shape:'round' as const};expect(nativeSeatPositions(obj,100,1)).toHaveLength(8);expect(nativeSeatPositions(obj,0,1)).toEqual([]);expect(nativeSeatPositions(obj,4,1)[0].y).toBeLessThan(100);});
 it('keeps occupied and reserved/cleaning states and legacy server fallback',()=>{expect(nativeTableStatus(table('a',{occupied:true,status:'available'}))).toBe('occupied');expect(nativeTableStatus(table('b',{status:'reserved'}))).toBe('reserved');expect(nativeTableStatus(table('c',{status:'cleaning'}))).toBe('cleaning');expect(nativeTableStatus(table('d'))).toBe('available');});
 it('retains all unplaced/new tables even across multiple zones',()=>{const plan={zones:[{id:'z',name:'x',width:100,height:100,objects:[{id:'p',kind:'table' as const,tableId:'a',x:0,y:0,width:10,height:10,rotation:0}]},{id:'z2',name:'y',width:100,height:100,objects:[{id:'q',kind:'table' as const,tableId:'b',x:0,y:0,width:10,height:10,rotation:0}]}]};expect(unplacedTableIds(plan,[table('a'),table('c'),table('b')])).toEqual(['c']);});
});
