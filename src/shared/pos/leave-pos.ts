/**
 * ออกจากหน้าขายโดยตะกร้าไม่หาย: ตัวเด้งออเดอร์อยู่คนละ component กับ PosTerminal
 * จึงถามผ่าน event — หน้าขายเก็บตะกร้าเป็นตั๋วให้เสร็จก่อน แล้วค่อยเปลี่ยนหน้า
 * ไม่มีใครฟัง (ไม่ได้อยู่หน้าขาย) = ไปได้ทันที
 */
export const POS_LEAVE_EVENT = "storeos:pos-leave";

export type PosLeaveDetail = { tasks: Promise<boolean>[] };

/** true = เปลี่ยนหน้าได้, false = หน้าขายขอให้อยู่ก่อน (กำลังรับเงิน หรือเก็บตะกร้าไม่สำเร็จ) */
export async function requestPosLeave(): Promise<boolean> {
  if (typeof window === "undefined") return true;
  const detail: PosLeaveDetail = { tasks: [] };
  window.dispatchEvent(new CustomEvent<PosLeaveDetail>(POS_LEAVE_EVENT, { detail }));
  const results = await Promise.all(detail.tasks.map((task) => task.catch(() => false)));
  return results.every(Boolean);
}

export type PosLeaveDecision = "go" | "save" | "stay";

/** หลังรับเงินแล้วตะกร้ายังค้างอยู่บนใบเสร็จ — ห้ามเก็บเป็นตั๋วซ้ำ; บิลที่สร้างแล้วต้องรับเงินให้จบก่อน */
export function decidePosLeave(input: { phase: string; billPending: boolean; isPaying: boolean; itemCount: number }): PosLeaveDecision {
  if (input.phase === "receipt") return "go";
  if (input.isPaying || input.billPending) return "stay";
  return input.itemCount > 0 ? "save" : "go";
}
