/** ตรวจข้อมูลจากหน้าต้องสั่ง (pure — เทสต์ได้) · จำนวนทุกช่องเป็นหน่วยใช้ */
import type { BuySide, BuySource, RestockItemConfig, RestockSettings } from "./restock-types";

const MAX_QTY = 9_999_999_999;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isSource = (value: unknown): value is BuySource => value === "supplier" || value === "nearby";
export const isBuySide = (value: unknown): value is BuySide => value === "bar" || value === "kitchen";
export const isQty = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= MAX_QTY;
export const isDate = (value: unknown): value is string => typeof value === "string" && DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

export function cleanNote(value: string | null | undefined, max: number): string | null {
  const text = (value ?? "").trim();
  return text ? text.slice(0, max) : null;
}

export function validateRestockSettings(input: RestockSettings): { value: RestockSettings } | { error: string } {
  if (typeof input.enabled !== "boolean" || !isSource(input.defaultSource)) return { error: "ข้อมูลที่ส่งไม่ถูกต้อง" };
  if (input.summaryTime !== null && !TIME_RE.test(input.summaryTime)) return { error: "เวลาส่งสรุปไม่ถูกต้อง" };
  return { value: { enabled: input.enabled, summaryTime: input.summaryTime, defaultSource: input.defaultSource } };
}

export function validateRestockConfig(input: RestockItemConfig): { value: RestockItemConfig } | { error: string } {
  if (input.buySource !== null && !isSource(input.buySource)) return { error: "วิธีได้ของไม่ถูกต้อง" };
  // หน้าที่เปิดค้างไว้ก่อนอัปเดตเว็บยังไม่ส่งช่องนี้ = ดูจากสูตร
  const buySide = input.buySide ?? null;
  if (buySide !== null && !isBuySide(buySide)) return { error: "ฝั่งที่ออกไปซื้อไม่ถูกต้อง" };
  if (input.leadDays !== null && (!Number.isInteger(input.leadDays) || input.leadDays < 0 || input.leadDays > 180)) {
    return { error: "วันรอของต้องเป็นจำนวนเต็ม 0–180 วัน" };
  }
  for (const [value, label] of [
    [input.orderLotQty, "จำนวนต่อครั้งที่สั่ง"],
    [input.restockTargetQty, "จำนวนที่เติมให้ถึง"],
    [input.backupLotQty, "จำนวนต่อครั้งที่ซื้อใกล้ร้าน"],
  ] as const) {
    if (value !== null && !isQty(value)) return { error: `${label}ต้องมากกว่า 0` };
  }
  return {
    value: {
      buySource: input.buySource,
      leadDays: input.leadDays,
      orderLotQty: input.orderLotQty,
      restockTargetQty: input.restockTargetQty,
      backupNearby: input.backupNearby === true,
      backupLotQty: input.backupLotQty,
      backupNote: cleanNote(input.backupNote, 100),
      buySide,
    },
  };
}

export function validateRestockOrder(input: {
  ingredientId: string;
  qty: number;
  expectedOn: string | null;
  source: BuySource | null;
  note: string | null;
  requestId: string;
}): string | null {
  if (!UUID_RE.test(input.ingredientId) || !UUID_RE.test(input.requestId)) return "ข้อมูลที่ส่งไม่ถูกต้อง";
  if (!isQty(input.qty)) return "จำนวนต้องมากกว่า 0";
  if (input.expectedOn !== null && !isDate(input.expectedOn)) return "วันที่ของจะถึงไม่ถูกต้อง";
  if (input.source !== null && !isSource(input.source)) return "วิธีได้ของไม่ถูกต้อง";
  return null;
}
