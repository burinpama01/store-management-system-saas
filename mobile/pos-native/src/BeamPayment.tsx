import React,{useEffect,useState} from 'react';
import {View,Text,Pressable,ScrollView,StyleSheet} from 'react-native';
import {beamCardState,type BeamCardState,type PendingPayment} from './domain/beam';
import {theme} from './theme';
import {QrImage} from './QrImage';
const statusLabels:Record<string,string>={PENDING:'รอลูกค้าชำระ',CREATED:'กำลังสร้าง QR',REQUIRES_ACTION:'รอลูกค้าชำระ',PROCESSING:'กำลังตรวจการชำระ',PAID:'Beam ยืนยันรับเงินแล้ว · กำลังตรวจบิล',EXPIRED:'QR หมดอายุ · ตรวจรายการใน StoreOS',CANCELLED:'QR ถูกยกเลิก · ตรวจรายการใน StoreOS',FAILED:'ไม่สำเร็จ · ตรวจรายการเดิมก่อนเริ่มใหม่',LATE_PAID:'รับเงินหลังหมดเวลา · ตรวจรายการใน StoreOS',REVIEW_REQUIRED:'ต้องตรวจรายการใน StoreOS'};
const statusText=(pending:PendingPayment)=>pending.beam?statusLabels[pending.beam.status]??'ตรวจรายการเดิมใน StoreOS':'ยังไม่ทราบผลสร้าง QR · ตรวจคำขอเดิม';
type Props={pending:PendingPayment;busy:boolean;demo:boolean;onCheck:()=>void;onChangeMethod?:()=>void};
export function BeamPayment({pending,busy,demo,onCheck,onChangeMethod,state='waiting',onImageFailed,expired=false}:Props&{expired?:boolean;state?:BeamCardState;onImageFailed?:(failed:boolean)=>void}){
 const qr=pending.beam;const change=state==='unusable'&&onChangeMethod;
 // QR ยังใช้ได้: เปลี่ยนวิธีชำระได้ตลอด (App ถามยืนยันก่อน) ยกเว้น Beam กำลังประมวลผลเงินอยู่
 const changeWhileWaiting=state==='waiting'&&qr?.status!=='PROCESSING'&&onChangeMethod;
 const button=(label:string,text:string,onPress:()=>void)=><Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress} style={[s.button,busy&&{opacity:.5}]}><Text style={s.buttonText}>{text}</Text></Pressable>;
 return <View style={s.panel}>
  <Text style={s.title}>Beam QR · ฿{(pending.input.expectedTotalSatang/100).toFixed(2)}</Text>
  {demo?<Text style={s.text}>สาธิตเท่านั้น · ไม่มีการรับเงินจริง</Text>:null}
  {qr?.status==='PAID'?<Text accessibilityRole="alert" style={s.paid}>✓ ได้รับเงินแล้ว กำลังปิดบิล…</Text>:qr?.imageUri&&!expired&&<QrImage label="QR สำหรับรายการชำระเดิม" source={{uri:qr.imageUri}} style={s.qr} onFailed={onImageFailed}/>}
  <Text accessibilityRole="alert" style={s.text}>{state==='creating'?'กำลังสร้าง QR…':state==='unusable'?(expired||qr?.status==='EXPIRED'?'QR หมดอายุแล้ว':'QR ใช้งานไม่ได้'):statusText(pending)}</Text>
  {state==='waiting'&&qr?.expiresAt?<Text style={s.text}>ใช้ได้ถึง {new Date(qr.expiresAt).toLocaleTimeString('th-TH')}</Text>:null}
  {state==='creating'?null:change?button('เปลี่ยนวิธีชำระเงิน','เปลี่ยนวิธีชำระเงิน',change):button('ตรวจสถานะ Beam',demo?'จำลอง Beam ยืนยันชำระ':'ตรวจสถานะ Beam',onCheck)}
  {changeWhileWaiting?<Pressable accessibilityRole="button" accessibilityLabel="เปลี่ยนวิธีชำระเงิน" disabled={busy} onPress={changeWhileWaiting} style={[s.button,s.outline,busy&&{opacity:.5}]}><Text style={[s.buttonText,{color:theme.text}]}>เปลี่ยนวิธีชำระเงิน</Text></Pressable>:null}
 </View>;
}
/** true เองเมื่อ QR หมดเวลา ไม่ต้องกดตรวจ */
export function useQrExpired(expiresAt:string|null|undefined){
 const [now,setNow]=useState(Date.now());
 useEffect(()=>{setNow(Date.now());const ms=expiresAt?Date.parse(expiresAt)-Date.now():NaN;if(!(ms>0))return;const t=setTimeout(()=>setNow(Date.now()),Math.min(ms+50,2_000_000_000));return()=>clearTimeout(t);},[expiresAt]);
 return !!expiresAt&&Date.parse(expiresAt)<=now;
}
/** การ์ดลอยกลางจอหน้าขาย: ไม่ดันหน้า และพื้นที่รอบการ์ดยังเลื่อนดูได้ · ไม่มีปุ่มปิด เพราะบิลยังรอเงินอยู่ */
export function BeamCard(props:Props){
 const {pending,busy,demo}=props;
 const [imageFailed,setImageFailed]=useState(false);const expired=useQrExpired(pending.beam?.expiresAt);const uri=pending.beam?.imageUri;
 useEffect(()=>{setImageFailed(false);},[uri]);
 return <View pointerEvents="box-none" style={s.overlay}><View style={s.card}><ScrollView>
  <BeamPayment {...props} state={beamCardState(pending,{busy,demo,imageFailed,now:Date.now()})} expired={expired} onImageFailed={setImageFailed}/>
 </ScrollView></View></View>;
}
const s=StyleSheet.create({overlay:{position:'absolute',left:0,right:0,top:0,bottom:0,alignItems:'center',justifyContent:'center',padding:16},card:{width:'100%',maxWidth:420,maxHeight:'100%',borderRadius:18,backgroundColor:theme.surface,borderWidth:1,borderColor:theme.border,elevation:12,shadowColor:'#000',shadowOpacity:.25,shadowRadius:16,shadowOffset:{width:0,height:6}},panel:{gap:14,padding:18,borderRadius:16},title:{fontSize:24,fontWeight:'700',color:theme.text},text:{fontSize:15,lineHeight:23,color:theme.muted},qr:{width:'100%',height:260,backgroundColor:'#fff'},button:{backgroundColor:theme.primary,borderRadius:12,minHeight:52,padding:16,alignItems:'center'},outline:{backgroundColor:theme.surface,borderWidth:2,borderColor:theme.strong},paid:{fontSize:26,fontWeight:'800',color:theme.success,textAlign:'center',paddingVertical:24},buttonText:{fontSize:17,fontWeight:'700',color:'#fff'}});
