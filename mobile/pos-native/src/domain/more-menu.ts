/** เมนูหน้า "เพิ่มเติม" แยกตามหมวด — สิทธิ์การเห็นเท่าเดิม แค่จัดกลุ่มใหม่ */
export type MoreId = 'approvals' | 'attendance' | 'leave' | 'advance' | 'finance' | 'stock' | 'ops' | 'music' | 'home' | 'cash' | 'tickets' | 'tables' | 'kitchen' | 'online' | 'rider' | 'printers' | 'display' | 'settings' | 'ai';
export type MoreItem = { id: MoreId; label: string; icon: string; /** ระหว่างระบบทำงานอยู่ยังกดได้ */ whileBusy?: boolean };
export type MoreSection = { title: string; items: MoreItem[] };
type Access = Partial<Record<'approvals' | 'attendance' | 'leave' | 'advance' | 'finance' | 'stock' | 'ops' | 'music' | 'tables' | 'kitchen' | 'online' | 'rider', unknown>>;

export function moreSections(access: Access | null | undefined, { demo, ai }: { demo: boolean; ai: boolean }): MoreSection[] {
  const real = (id: keyof Access) => !demo && !!access?.[id];
  const rows: Array<[string, Array<[boolean, MoreItem]>]> = [
    ['ขายและออเดอร์', [
      [!!access?.tables, { id: 'tables', label: 'โต๊ะ', icon: '⊞' }],
      [!!access?.online, { id: 'online', label: 'ออเดอร์ออนไลน์', icon: '⇪' }],
      [!!access?.kitchen, { id: 'kitchen', label: 'คิวครัว', icon: '♨' }],
      [true, { id: 'tickets', label: 'บิลพัก', icon: '▣' }],
      [!!access?.rider, { id: 'rider', label: 'หน้าคนส่ง', icon: '➤' }],
      [ai, { id: 'ai', label: 'AI ช่วยเพิ่มสินค้า', icon: '✦' }],
    ]],
    ['เงิน', [
      [true, { id: 'cash', label: 'กะเงินสด', icon: '฿' }],
      [real('finance'), { id: 'finance', label: 'รายรับรายจ่าย / ถ่ายใบเสร็จ', icon: '±' }],
    ]],
    ['พนักงาน', [
      [real('ops'), { id: 'ops', label: 'งานหน้าร้าน / เช็กลิสต์', icon: '☑' }],
      [real('approvals'), { id: 'approvals', label: 'รออนุมัติ', icon: '✓' }],
      [real('attendance'), { id: 'attendance', label: 'ลงเวลาเข้า-ออกงาน', icon: '⏱' }],
      [real('leave'), { id: 'leave', label: 'ขอลา / คำขอของฉัน', icon: '☰' }],
      [real('advance'), { id: 'advance', label: 'เบิกเงิน', icon: '฿' }],
    ]],
    ['ร้านและเครื่อง', [
      [real('stock'), { id: 'stock', label: 'สต็อกวัตถุดิบ / ตรวจนับ', icon: '▥' }],
      [real('music'), { id: 'music', label: 'เพลงในร้าน', icon: '♪' }],
      [true, { id: 'printers', label: 'เครื่องพิมพ์', icon: '▤', whileBusy: true }],
      [!demo, { id: 'display', label: 'จับคู่จอลูกค้า', icon: '▭', whileBusy: true }],
      [true, { id: 'home', label: 'หน้าแรก / เลือกสาขา', icon: '⌂', whileBusy: true }],
      [true, { id: 'settings', label: 'ตั้งค่าและบัญชี', icon: '⚙', whileBusy: true }],
    ]],
  ];
  return rows.map(([title, items]) => ({ title, items: items.filter(([show]) => show).map(([, item]) => item) })).filter(section => section.items.length > 0);
}
