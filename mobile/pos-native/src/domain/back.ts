/**
 * ปุ่มย้อนกลับของ Android (ปุ่ม/ท่าปัด) บนหน้าทำงาน — iOS ไม่มีปุ่มนี้
 * ค่าเริ่มต้นของ React Native คือปิดแอปทันที ซึ่งทำให้แคชเชียร์หลุดจากหน้าขายกลางคัน
 * ลำดับ: ปิดช่องค้นหา → กลับแท็บหลัก (ขาย หรือ ลงเวลาสำหรับพนักงานหน้างาน) → หน้าแรกของร้าน → ปล่อยให้ระบบปิดแอป
 * (แผ่นงาน/โมดัลจัดการเองด้วย onRequestClose ก่อนถึงตรงนี้)
 */
export type BackAction<T extends string = string> = { kind: 'search' } | { kind: 'tab'; tab: T } | { kind: 'home' } | { kind: 'exit' };

export function backAction<T extends string>(state: { screen: string; tab: T; searching: boolean; homeTab: T; busy: boolean }): BackAction<T> {
  if (state.screen === 'home' || state.screen === 'store-picker') return { kind: 'exit' };
  if (state.searching) return { kind: 'search' };
  // ระหว่างส่งคำขอ (รับเงิน/บันทึก) ห้ามพาออกจากหน้า — กินปุ่มไว้เฉย ๆ ด้วยการกลับแท็บเดิม
  if (state.busy) return { kind: 'tab', tab: state.tab };
  if (state.tab !== state.homeTab) return { kind: 'tab', tab: state.homeTab };
  return { kind: 'home' };
}

/** แท็บหลักของผู้ใช้: พนักงานหน้างานที่ลงเวลาได้เริ่มที่หน้าลงเวลา (กติกาเดียวกับเว็บ) */
export function homeTabFor(parity: { attendanceHome?: boolean; attendance?: boolean } | null | undefined, demo: boolean): 'sale' | 'attendance' {
  return !demo && parity?.attendanceHome && parity.attendance ? 'attendance' : 'sale';
}
