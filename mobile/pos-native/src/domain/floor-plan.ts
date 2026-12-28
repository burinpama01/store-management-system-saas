import type {FloorObject,FloorPlan} from '../../../../src/modules/floor-plan/types';
import type {NativeTable} from '../../../../src/modules/native-pos/parity-contracts';
export function nativeTableStatus(table:NativeTable){return table.occupied?'occupied':table.status??'available';}
export function logicalTableRect(object:FloorObject,scale:number){return {left:object.x*scale,top:object.y*scale,width:object.width*scale,height:object.height*scale};}
export function unplacedTableIds(plan:FloorPlan,tables:readonly Pick<NativeTable,'id'>[]):string[]{const placed=new Set(plan.zones.flatMap(z=>z.objects.flatMap(o=>o.kind==='table'&&o.tableId?[o.tableId]:[])));return tables.filter(t=>!placed.has(t.id)).map(t=>t.id);}

/** Decorative chair centers around the table perimeter; cap at eight for readability. */
export function nativeSeatPositions(object:FloorObject,seats:number|undefined|null,scale:number){
 const count=Math.max(0,Math.min(8,Math.floor(seats??0)));if(!count)return [];
 const r=object.rotation*Math.PI/180,cx=object.x+object.width/2,cy=object.y+object.height/2;const gap=Math.max(3,Math.min(12,Math.min(object.width,object.height)*.10));
 return Array.from({length:count},(_,i)=>{const a=(i/count)*Math.PI*2-Math.PI/2;let dx=Math.cos(a)*(object.width/2+gap),dy=Math.sin(a)*(object.height/2+gap);if(object.shape!=="round"){const factor=1/Math.max(Math.abs(Math.cos(a)),Math.abs(Math.sin(a)));dx*=factor;dy*=factor;}return {x:(cx+dx*Math.cos(r)-dy*Math.sin(r))*scale,y:(cy+dx*Math.sin(r)+dy*Math.cos(r))*scale};});
}
