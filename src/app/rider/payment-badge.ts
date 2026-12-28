export type RiderPaymentTone = "collect" | "paid" | "holding";

/** ป้ายเงินของงานส่ง — คนส่งต้องรู้ทันทีว่าลูกค้าจ่ายแล้ว หรือต้องเก็บเท่าไหร่ */
export function riderPaymentBadge(job: { paymentMethod: "beam" | "cod"; total: number; cashHeld: number | null }): { tone: RiderPaymentTone; text: string } {
  const baht = (n: number) => `฿${n.toLocaleString("th-TH", { maximumFractionDigits: 2 })}`;
  if (job.paymentMethod !== "cod") return { tone: "paid", text: "✅ ลูกค้าจ่ายแล้ว — ไม่ต้องเก็บเงิน" };
  if (job.cashHeld) return { tone: "holding", text: `💵 ถือเงินสด ${baht(job.cashHeld)} — คืนร้าน` };
  return { tone: "collect", text: `💰 เก็บเงินลูกค้า ${baht(job.total)}` };
}

export const RIDER_PAYMENT_CLASS: Record<RiderPaymentTone, string> = {
  collect: "bg-amber-300 text-amber-950",
  paid: "bg-emerald-700 text-white",
  holding: "bg-sky-100 text-sky-950",
};
