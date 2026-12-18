/**
 * หน้าขายต้องเปิดกะเงินสดก่อน (เหมือนเว็บ: CashSessionPanel forceOpenPrompt={!cashSession && canRecordCashflow})
 * - 'needed'  = ร้านยังไม่เปิดกะ และผู้ใช้มีสิทธิ์ cashflow.record → แสดงหน้าชวนเปิดกะแทนหน้าขาย
 * - 'open'    = เปิดกะแล้ว หรือผู้ใช้ไม่มีสิทธิ์เปิดกะ (ไม่บังคับ เหมือนเว็บ)
 * - 'unknown' = ยังไม่รู้/โหลดไม่ได้ → ไม่ขวางการขาย (เซิร์ฟเวอร์ยังปฏิเสธรับเงินสดถ้าไม่มีกะอยู่ดี)
 */
export type CashGate = 'unknown' | 'open' | 'needed';

export function cashGateFrom(result: { session: unknown; canRecord?: boolean } | null | undefined): CashGate {
  if (!result || typeof result !== 'object') return 'unknown';
  return !result.session && result.canRecord === true ? 'needed' : 'open';
}

export const CASH_GATE_TEXT = {
  title: 'ยังไม่ได้เปิดกะเงินสด',
  body: 'เปิดกะเงินสดก่อนเริ่มขาย เพื่อให้ยอดเงินในลิ้นชักตรงกับยอดขาย · หน้าอื่นยังใช้งานได้ตามปกติ',
  open: 'เปิดกะเงินสด',
  retry: 'เปิดกะแล้ว ตรวจอีกครั้ง',
} as const;
