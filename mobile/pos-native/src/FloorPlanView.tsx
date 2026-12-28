import React,{useState} from 'react';
import {Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import type {FloorPlan} from '../../../src/modules/floor-plan/types';
import type {NativeTable,NativeTableBill} from '../../../src/modules/native-pos/parity-contracts';
import {Btn,money} from './ParityUi';
import {theme} from './theme';

const marks: Record<string,string>={door:'ประตู',wall:'ผนัง',bar:'เคาน์เตอร์',plant:'ต้นไม้',restroom:'ห้องน้ำ',label:'ป้าย'};
const statusColors={available:{label:'ว่าง',bg:'#dcfce7',border:'#15803d'},occupied:{label:'มีลูกค้า',bg:'#ffedd5',border:'#c2410c'},reserved:{label:'จอง',bg:'#ede9fe',border:'#6d28d9'},cleaning:{label:'กำลังเก็บ',bg:'#e5e7eb',border:'#4b5563'},unknown:{label:'ไม่ทราบสถานะ',bg:'#f3f4f6',border:'#6b7280'}};
import {nativeTableStatus,logicalTableRect,unplacedTableIds,nativeSeatPositions} from './domain/floor-plan';

/** Read-only map; all operational actions live in the existing Tables panel. */
export function NativeFloorPlanView({plan,tables,bills,selected,disabled,onSelect,stale=false}:{plan:FloorPlan;tables:NativeTable[];bills:NativeTableBill[];selected:string|null;disabled:boolean;onSelect:(id:string)=>void;stale?:boolean}){
 const [zoneId,setZoneId]=useState<string|null>(null);const [viewportWidth,setViewportWidth]=useState(350);
 const zone=plan.zones.find(z=>z.id===zoneId)??plan.zones[0];if(!zone)return null;
 const byId=new Map(tables.map(t=>[t.id,t]));const billById=new Map(bills.map(b=>[b.tableId,b]));
 // Keep targets large enough to locate when zoomed: horizontal scroll instead of shrinking tiny labels.
 const width=Math.max(560,viewportWidth);const scale=width/zone.width;const height=zone.height*scale;
 const unplaced=new Set(unplacedTableIds(plan,tables));const omitted=tables.filter(t=>unplaced.has(t.id));
 return <View style={{gap:12}} onLayout={e=>setViewportWidth(e.nativeEvent.layout.width)}>
   <View style={s.zones}>{plan.zones.map(z=><Btn key={z.id} label={z.name} secondary={z.id!==zone.id} disabled={disabled} onPress={()=>setZoneId(z.id)}/>)}</View>
   <Text style={s.muted}>{stale?'ข้อมูลโต๊ะอาจไม่ล่าสุด · กรุณาตรวจบิลก่อนดำเนินการ':'เลื่อนผังเพื่อดูโต๊ะ · แตะโต๊ะเพื่อเปิดรายละเอียด'}</Text>
   <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator style={s.scroll} accessibilityLabel={`ผัง ${zone.name}`}>
    <View style={[s.canvas,{width,height}]}>
     {zone.objects.filter(o=>o.kind!=='table').map(o=><View key={o.id} pointerEvents="none" style={[s.decor,logicalTableRect(o,scale),{transform:[{rotate:`${o.rotation}deg`}],backgroundColor:o.kind==='wall'?'#a89d91':'#e9e1d7'}]}><Text numberOfLines={1} style={s.decorText}>{o.label??marks[o.kind]}</Text></View>)}
     {zone.objects.filter(o=>o.kind==='table').flatMap(o=>nativeSeatPositions(o,o.tableId?byId.get(o.tableId)?.seats:undefined,scale).map((pos,i)=><View key={`${o.id}:chair:${i}`} pointerEvents="none" accessible={false} style={{position:'absolute',left:pos.x-4,top:pos.y-4,width:8,height:8,borderRadius:3,backgroundColor:'#b8a89a',borderWidth:1,borderColor:'#907f70'}}/>))}
     {zone.objects.filter(o=>o.kind==='table').map(o=>{const t=o.tableId?byId.get(o.tableId):null;if(!t)return null;const status=statusColors[nativeTableStatus(t)]??statusColors.unknown;const due=billById.get(t.id)?.grandTotalSatang??0;const rect=logicalTableRect(o,scale);return <Pressable key={o.id} accessibilityRole="button" accessibilityState={{selected:t.id===selected,disabled}} accessibilityLabel={`โต๊ะ ${t.label} ${status.label}${due>0?` ค้าง ${money(due)}`:''}`} disabled={disabled} onPress={()=>onSelect(t.id)} style={[s.table,rect,{borderColor:t.id===selected?theme.strong:status.border,borderWidth:t.id===selected?3:1.5,backgroundColor:status.bg,borderRadius:o.shape==='round'?Math.min(rect.height,rect.width):8,transform:[{rotate:`${o.rotation}deg`}]}]}><View pointerEvents="none" style={{alignItems:'center',transform:[{rotate:`${-o.rotation}deg`}]}}><Text numberOfLines={1} style={s.tableText}>{t.label}</Text><Text numberOfLines={1} style={s.status}>{status.label}{t.seats?` · ${t.seats} ที่`:''}</Text>{due>0&&<Text numberOfLines={1} style={s.due}>{money(due)}</Text>}</View></Pressable>;})}
    </View>
   </ScrollView>
   <View style={s.zones}>{Object.entries(statusColors).filter(([k])=>k!=='unknown').map(([k,v])=><View key={k} style={s.key}><View style={{width:10,height:10,borderRadius:5,backgroundColor:v.border}}/><Text style={s.muted}>{v.label}</Text></View>)}</View>
   {omitted.length>0&&<><Text style={s.bold}>ยังไม่ได้วางในผัง</Text><View style={s.zones}>{omitted.map(t=><Btn key={t.id} label={`${t.label}${(billById.get(t.id)?.grandTotalSatang??0)>0?` · ${money(billById.get(t.id)!.grandTotalSatang)}`:''}`} secondary={selected!==t.id} disabled={disabled} onPress={()=>onSelect(t.id)}/>)}</View></>}
 </View>;
}
const s=StyleSheet.create({zones:{flexDirection:'row',flexWrap:'wrap',gap:8,alignItems:'center'},muted:{fontSize:12,color:theme.muted},bold:{fontSize:15,fontWeight:'700',color:theme.text},scroll:{borderWidth:1,borderColor:theme.borderStrong,borderRadius:12,backgroundColor:'#fbf8f3'},canvas:{position:'relative',backgroundColor:'#fbf8f3'},decor:{position:'absolute',borderRadius:3,borderWidth:1,borderColor:'#c8bdae',justifyContent:'center',alignItems:'center',overflow:'hidden'},decorText:{fontSize:10,color:'#675b50'},table:{position:'absolute',alignItems:'center',justifyContent:'center',overflow:'hidden'},tableText:{fontSize:13,color:theme.text,fontWeight:'700'},status:{fontSize:10,color:theme.text},due:{fontSize:12,fontWeight:'700',color:theme.danger},key:{flexDirection:'row',gap:4,alignItems:'center'}});
