/**
 * สถานะ "จ่ายแล้วหรือยัง" ของลูกค้าที่โต๊ะ — ใช้บนหน้า QR หลังร้านเก็บเงิน
 * ออเดอร์ที่ลูกค้าสั่งถูกย้ายไปรวมเป็นบิลโต๊ะ (merged_into_order_id) จึงต้องตามไปดูบิลปลายทาง
 */

export interface VisitOrderRow {
  id: string;
  status: string;
  paid_at: string | null;
  merged_into_order_id: string | null;
}

/** จ่ายเกินเวลานี้ถือเป็นการมาครั้งก่อน — ไม่ขึ้นขอบคุณซ้ำตอนกลับมาใหม่ */
export const THANK_YOU_WINDOW_MS = 3 * 60 * 60 * 1000;

const OPEN_STATUSES = new Set(["draft", "open", "pending_payment"]);

/**
 * true = ไม่มีออเดอร์ของลูกค้าที่ยังค้างจ่าย และมีบิลที่เพิ่งจ่ายอย่างน้อย 1 ใบ
 * chain = บิลปลายทางที่ออเดอร์ถูกย้ายไป (อาจหลายชั้น)
 */
export function isVisitPaid(orders: readonly VisitOrderRow[], chain: readonly VisitOrderRow[], now: number): boolean {
  const byId = new Map([...orders, ...chain].map((row) => [row.id, row]));
  let paidRecently = false;
  for (const order of orders) {
    let row: VisitOrderRow | undefined = order;
    const seen = new Set<string>();
    while (row?.merged_into_order_id && !seen.has(row.id)) {
      seen.add(row.id);
      row = byId.get(row.merged_into_order_id);
    }
    // ตามไปไม่ถึงบิลปลายทาง = ยังไม่รู้ ห้ามบอกว่าจ่ายแล้ว
    if (!row || OPEN_STATUSES.has(row.status)) return false;
    if (row.status === "paid" && row.paid_at && now - Date.parse(row.paid_at) <= THANK_YOU_WINDOW_MS) {
      paidRecently = true;
    }
  }
  return paidRecently;
}
