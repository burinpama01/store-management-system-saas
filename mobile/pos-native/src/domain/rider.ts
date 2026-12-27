import type { NativeRiderJob } from '../../../../src/modules/native-pos/parity-contracts';

/** งานรอส่งถามซ้ำทุก 30 วิ เท่าหน้า /rider บนเว็บ; QR Beam ถาม 4 วิ (เซิร์ฟเวอร์ถาม Beam ไม่ถี่กว่า 5 วิเอง) */
export const RIDER_POLL_MS = 30000;
export const RIDER_BEAM_POLL_MS = 4000;
export const RIDER_FAIL_REASON = 'ลูกค้าไม่รับของ/ติดต่อไม่ได้';

/** เงินสดเก็บปลายทางที่คนส่งต้องคืนร้าน */
export const riderCashTotal = (mine: NativeRiderJob[]) => mine.reduce((sum, job) => sum + (job.cashHeldSatang ?? 0), 0);

/** ป้ายเงินของงานส่ง (คำและสีเดียวกับหน้า /rider บนเว็บ) */
export function riderPaymentBadge(job: Pick<NativeRiderJob, 'paymentMethod' | 'totalSatang' | 'cashHeldSatang'>, money: (satang: number) => string): { text: string; background: string; color: string } {
  if (job.paymentMethod !== 'cod') return { text: '✅ ลูกค้าจ่ายแล้ว — ไม่ต้องเก็บเงิน', background: '#047857', color: '#ffffff' };
  if (job.cashHeldSatang) return { text: `💵 ถือเงินสด ${money(job.cashHeldSatang)} — คืนร้าน`, background: '#e0f2fe', color: '#082f49' };
  return { text: `💰 เก็บเงินลูกค้า ${money(job.totalSatang)}`, background: '#fcd34d', color: '#451a03' };
}

/** ปุ่มที่กดได้ของงานนี้ (กติกาเดียวกับหน้า /rider บนเว็บ — เซิร์ฟเวอร์ตรวจซ้ำทุกครั้ง) */
export function riderActions(job: Pick<NativeRiderJob, 'mine' | 'status' | 'paymentMethod'>): Array<'claim' | 'complete' | 'fail'> {
  if (!job.mine) return ['claim'];
  if (job.status !== 'out_for_delivery') return [];
  return job.paymentMethod === 'cod' ? ['complete', 'fail'] : ['complete'];
}

/**
 * ผลตรวจ QR Beam เก็บปลายทาง → ทำอะไรต่อ
 * - done: จ่ายแล้ว เซิร์ฟเวอร์ปิดบิล + ส่งสำเร็จให้แล้ว
 * - review: ลูกค้าจ่ายแล้วแต่ต้องให้ร้านตรวจ — ห้ามสร้าง QR ใหม่ (กันจ่ายซ้ำ)
 * - poll: รอลูกค้าสแกน/กำลังปิดบิล
 * - stop: QR หมดอายุ/ยกเลิก
 */
export function riderBeamNext(result: { status: string; done: boolean }): 'done' | 'review' | 'poll' | 'stop' {
  if (result.done) return 'done';
  if (result.status === 'REVIEW_REQUIRED' || result.status === 'LATE_PAID') return 'review';
  if (['PAID', 'CREATED', 'PENDING', 'REQUIRES_ACTION', 'PROCESSING', 'UNKNOWN'].includes(result.status)) return 'poll';
  return 'stop';
}
