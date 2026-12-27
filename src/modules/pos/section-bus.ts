"use client";

/**
 * สะพานสั่งงานระหว่างแถบหัวของ POS รวม กับ PosTerminal.
 *
 * ทั้งสองตัวไม่มี parent ร่วมที่ถือ state ได้ (PosTerminal ถูกสร้างจาก server
 * component แล้วส่งเข้ามาเป็น prop `sell`) การยุบปุ่มโต๊ะ/ครัว/บิลให้เหลือปุ่มเดียว
 * จึงต้องให้ dialog ของ shell สั่งเปิด modal ที่เป็น state ภายในของ PosTerminal ได้
 * ผ่าน CustomEvent — เบากว่าและตรงกว่าการยก state ทั้งก้อนขึ้นไป
 */
/**
 * `open-checkout` = "กดปุ่มคิดเงิน" แทนพนักงาน (ผู้ช่วย AI ใช้เส้นทางนี้)
 * ตั้งใจให้ทำได้แค่ "เปิดแผงรับชำระตัวเดิม" เท่านั้น — การเตรียม QR / จอลูกค้า / การยืนยัน
 * ยังเป็นโค้ดเดิมและเป็นหน้าที่ของคนทั้งหมด
 */
export type PosCommand = "open-table" | "settle-table" | "open-checkout";

const EVENT_NAME = "storeos:pos-command";

export function emitPosCommand(command: PosCommand): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<PosCommand>(EVENT_NAME, { detail: command }));
}

/** คืนฟังก์ชันเลิกฟัง — ใช้ใน useEffect cleanup */
export function onPosCommand(handler: (command: PosCommand) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<PosCommand>).detail;
    if (detail === "open-table" || detail === "settle-table" || detail === "open-checkout") handler(detail);
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}

const TABLE_EVENT_NAME = "storeos:pos-table-selection";
export type PosTableSelection = { kind: "open" | "quick-print"; tableId: string };
export function emitPosTableSelection(detail: PosTableSelection): void {
  if(typeof window!=="undefined") window.dispatchEvent(new CustomEvent(TABLE_EVENT_NAME,{detail}));
}
export function onPosTableSelection(handler:(selection:PosTableSelection)=>void):()=>void {
  if(typeof window==="undefined")return ()=>{};
  const listener=(event:Event)=>{const d=(event as CustomEvent<PosTableSelection>).detail;if(d&&(d.kind==="open"||d.kind==="quick-print")&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.tableId))handler(d);};
  window.addEventListener(TABLE_EVENT_NAME,listener);return()=>window.removeEventListener(TABLE_EVENT_NAME,listener);
}
