import React, { useEffect, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import type { NativeCustomer, NativeSalesInput } from '../../../src/modules/native-pos/contracts';
import type { NativeMemberPass, NativeMemberVerification } from '../../../src/modules/native-pos/parity-contracts';
import type { Draft } from './domain/cart';
import { passCreditsUsed, setLinePass } from './domain/parity';
import { Btn, money, ui } from './ParityUi';
import { theme } from './theme';

type Props = {
  value: NativeSalesInput; cart: Draft; disabled: boolean;
  member: NativeMemberVerification | null;
  setMember: (member: NativeMemberVerification | null) => void;
  change: (value: NativeSalesInput, customer?: NativeCustomer | null) => void;
  changeCart: (draft: Draft) => Promise<void>;
  request: <T>(operation: string, body?: unknown) => Promise<T>;
  perform: (work: () => Promise<void>) => Promise<void>;
};

/**
 * รหัสสมาชิก 6 หลัก (ลูกค้าเปิดจากหน้าสมาชิก) — ยืนยันตัวลูกค้า แสดงระดับสมาชิก คูปองตามระดับ
 * และแพ็กซื้อล่วงหน้า เลือกใช้แพ็กกับรายการในบิลได้ เซิร์ฟเวอร์ตรวจสิทธิ์/เครดิตซ้ำตอนปิดบิล
 */
export function MemberPasses({ value, cart, disabled, member, setMember, change, changeCart, request, perform }: Props) {
  const [code, setCode] = useState(''); const [passes, setPasses] = useState<NativeMemberPass[]>([]); const [notice, setNotice] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const verified = member && value.memberVerificationId === member.verificationId ? member : null;
  async function loadPasses(verificationId: string) {
    const result = await request<{ passes: NativeMemberPass[] }>(`member-passes?verificationId=${encodeURIComponent(verificationId)}`);
    if (alive.current) setPasses(result.passes);
  }
  useEffect(() => { if (!verified) setPasses([]); }, [verified?.verificationId]);
  const verify = () => void perform(async () => {
    setNotice('');
    try {
      const result = await request<NativeMemberVerification>('member-verify', { code: code.trim() });
      setMember(result);
      change({ ...value, customerId: result.customer.id, memberVerificationId: result.verificationId }, { id: result.customer.id, name: result.customer.name, phoneHint: result.customer.phoneHint } as NativeCustomer);
      setCode('');
      await loadPasses(result.verificationId);
    } catch (error) { if (alive.current) setNotice(error instanceof Error ? error.message : 'ยืนยันรหัสไม่สำเร็จ'); }
  });

  return <View style={[ui.card, { marginTop: 8 }]}>
    <Text style={ui.section}>รหัสสมาชิก (ระดับ / คูปอง / แพ็ก)</Text>
    {!verified ? <>
      <Text style={ui.small}>ให้ลูกค้าเปิดรหัส 6 หลักจากหน้าสมาชิก แล้วกรอกที่นี่ — ใช้ยืนยันตัวลูกค้าก่อนใช้แพ็กหรือคูปองตามระดับ</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput accessibilityLabel="รหัสสมาชิก 6 หลัก" editable={!disabled} value={code} onChangeText={text => setCode(text.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} placeholder="000000" style={[ui.input, { flex: 1, letterSpacing: 6 }]} />
        <Btn label="ยืนยันรหัส" disabled={disabled || code.length !== 6} onPress={verify} />
      </View>
    </> : <>
      <View style={ui.rowBetween}>
        <Text style={ui.bold}>{verified.customer.name} {verified.customer.phoneHint}</Text>
        {verified.tier ? <Text style={[ui.chip, { backgroundColor: verified.tier.color || theme.soft, color: '#fff' }]}>{verified.tier.name}</Text> : null}
      </View>
      <Text style={ui.small}>ยืนยันแล้ว ใช้ได้ถึง {new Date(verified.expiresAt).toLocaleTimeString('th-TH', { timeStyle: 'short' })} · เปลี่ยนลูกค้าจะยกเลิกการยืนยันและแพ็กในบิล</Text>
      {verified.tierCoupons.length > 0 && <>
        <Text style={ui.text}>คูปองตามระดับสมาชิก</Text>
        <View style={ui.actions}>{verified.tierCoupons.map(coupon => <Btn key={coupon.code} secondary={value.couponCode !== coupon.code} label={`${coupon.name} · ${coupon.label}${coupon.minSubtotalSatang ? ` (ขั้นต่ำ ${money(coupon.minSubtotalSatang)})` : ''} · เหลือ ${coupon.remaining}`} disabled={disabled || coupon.remaining < 1} onPress={() => change({ ...value, couponCode: value.couponCode === coupon.code ? null : coupon.code })} />)}</View>
      </>}
      <View style={ui.rowBetween}><Text style={ui.text}>แพ็กซื้อล่วงหน้า</Text><Btn secondary label="โหลดแพ็กใหม่" disabled={disabled} onPress={() => void perform(() => loadPasses(verified.verificationId))} /></View>
      {!passes.length && <Text style={ui.small}>ไม่มีแพ็กที่ใช้ได้</Text>}
      {passes.map(pass => {
        const used = passCreditsUsed(cart, pass.id);
        const left = pass.creditsRemaining - used;
        const eligible = cart.lines.filter(line => !line.passId && pass.productIds.includes(line.productId));
        const applied = cart.lines.filter(line => line.passId === pass.id);
        return <View key={pass.id} style={{ gap: 6, borderTopWidth: 1, borderColor: theme.border, paddingTop: 8 }}>
          <Text style={ui.bold}>{pass.planName} · เหลือ {pass.creditsRemaining}/{pass.creditsTotal}{used ? ` (บิลนี้ใช้ ${used})` : ''}</Text>
          {pass.expiresAt ? <Text style={ui.small}>หมดอายุ {new Date(pass.expiresAt).toLocaleDateString('th-TH')}</Text> : null}
          {!pass.usableHere ? <Text style={ui.small}>ใช้ที่สาขานี้ไม่ได้</Text> : <>
            {eligible.map(line => <Btn key={line.key} secondary label={`ใช้แพ็กกับ ${line.name}${line.choiceLabel ? ` (${line.choiceLabel})` : ''} × ${line.quantity}`} disabled={disabled || line.quantity > left} onPress={() => void perform(async () => { await changeCart(setLinePass(cart, line.key, pass.id)); })} />)}
            {applied.map(line => <Btn key={line.key} secondary danger label={`เลิกใช้แพ็กกับ ${line.name} × ${line.quantity}`} disabled={disabled} onPress={() => void perform(async () => { await changeCart(setLinePass(cart, line.key, null)); })} />)}
            {!eligible.length && !applied.length && <Text style={ui.small}>ยังไม่มีเมนูในบิลที่แพ็กนี้ครอบคลุม</Text>}
          </>}
        </View>;
      })}
      <Text style={ui.small}>รายการที่ใช้แพ็กคิดเงินเฉพาะตัวเลือกที่แพ็กไม่ครอบคลุม · ยอดจริงคำนวณตอนกดรับชำระ</Text>
      <Btn secondary label="ยกเลิกการยืนยันสมาชิก" disabled={disabled} onPress={() => change({ ...value, memberVerificationId: null, couponCode: verified.tierCoupons.some(c => c.code === value.couponCode) ? null : value.couponCode })} />
    </>}
    {notice ? <Text accessibilityRole="alert" style={ui.error}>{notice}</Text> : null}
  </View>;
}
