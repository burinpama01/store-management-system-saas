/**
 * ยอดขายและกำไรขั้นต้นแยกบาร์กับครัว (/reports/insights) — แปลงผลจาก RPC get_side_sales
 * ฟังก์ชันล้วน ไม่มี I/O · กติกาการแยกฝั่งและการกระจายส่วนลดอยู่ใน migration 20270112120000
 */
import { percentChange } from "./insights";

export type SalesSide = "bar" | "kitchen" | "none" | "extra";
export const SALES_SIDE_LABEL: Record<SalesSide, string> = {
  bar: "บาร์",
  kitchen: "ครัว",
  none: "ไม่ระบุ",
  extra: "ค่าส่งออนไลน์",
};

export interface SideCost {
  cost: number;
  profit: number;
  marginPct: number | null;
}

export interface SideSummary {
  side: SalesSide;
  revenue: number;
  qty: number;
  orders: number;
  share: number;
  prevRevenue: number;
  prevQty: number;
  revenueChange: number | null;
  qtyChange: number | null;
  /** ยอดจากบิลที่ไม่ได้จดสถานีไว้ — แยกฝั่งตามสถานีปัจจุบันของเมนู */
  estimatedRevenue: number;
  /** null = ไม่มีสิทธิ์เห็นต้นทุน หรือไม่มีเมนูที่มีสูตรในฝั่งนี้ */
  gross: SideCost | null;
  prevGross: SideCost | null;
  profitChange: number | null;
  /** ยอดขายของเมนูที่ไม่มีสูตร (ไม่อยู่ในกำไร) — null = ไม่มีสิทธิ์เห็นต้นทุน */
  uncostedRevenue: number | null;
}

export interface SideMenu {
  side: SalesSide;
  productId: string;
  name: string;
  qty: number;
  revenue: number;
  gross: SideCost | null;
}

export interface SideSales {
  range: { from: string; to: string; prevFrom: string; prevTo: string };
  canSeeCost: boolean;
  total: number;
  prevTotal: number;
  sides: SideSummary[];
  menus: SideMenu[];
}

const SIDES: readonly SalesSide[] = ["bar", "kitchen", "none", "extra"];
const satang = (value: unknown): number => {
  const n = Math.round(Number(value ?? 0) * 100);
  return Number.isFinite(n) ? n : 0;
};
const count = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const obj = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const rows = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(obj) : []);
const isSide = (value: unknown): value is SalesSide => SIDES.includes(value as SalesSide);

function grossOf(cost: unknown, costedRevenue: unknown): SideCost | null {
  if (cost === null || cost === undefined) return null;
  const costSt = satang(cost);
  const revenueSt = satang(costedRevenue);
  return {
    cost: costSt / 100,
    profit: (revenueSt - costSt) / 100,
    marginPct: revenueSt > 0 ? Math.round(((revenueSt - costSt) / revenueSt) * 1000) / 10 : null,
  };
}

export function parseSideSales(value: unknown): SideSales {
  const root = obj(value);
  const range = obj(root.range);
  const canSeeCost = root.canSeeCost === true;
  const totalSt = satang(root.total);
  return {
    range: { from: text(range.from), to: text(range.to), prevFrom: text(range.prevFrom), prevTo: text(range.prevTo) },
    canSeeCost,
    total: totalSt / 100,
    prevTotal: satang(root.prevTotal) / 100,
    sides: rows(root.sides)
      .filter((row) => isSide(row.side))
      .map((row) => {
        const revenueSt = satang(row.revenue);
        const revenue = revenueSt / 100;
        const prevRevenue = satang(row.prevRevenue) / 100;
        const gross = canSeeCost ? grossOf(row.cost, row.costedRevenue) : null;
        const prevGross = canSeeCost ? grossOf(row.prevCost, row.prevCostedRevenue) : null;
        return {
          side: row.side as SalesSide,
          revenue,
          qty: count(row.qty),
          orders: count(row.orders),
          share: totalSt > 0 ? Math.round((revenueSt / totalSt) * 1000) / 10 : 0,
          prevRevenue,
          prevQty: count(row.prevQty),
          revenueChange: percentChange(revenue, prevRevenue),
          qtyChange: percentChange(count(row.qty), count(row.prevQty)),
          estimatedRevenue: satang(row.estimatedRevenue) / 100,
          gross,
          prevGross,
          profitChange: gross && prevGross ? percentChange(gross.profit, prevGross.profit) : null,
          uncostedRevenue: canSeeCost ? (revenueSt - satang(row.costedRevenue)) / 100 : null,
        };
      })
      .sort((a, b) => SIDES.indexOf(a.side) - SIDES.indexOf(b.side)),
    menus: rows(root.menus)
      .filter((row) => isSide(row.side))
      .map((row) => ({
        side: row.side as SalesSide,
        productId: text(row.productId),
        name: text(row.name) || "ไม่มีชื่อ",
        qty: count(row.qty),
        revenue: satang(row.revenue) / 100,
        gross: canSeeCost ? grossOf(row.cost, row.costedRevenue) : null,
      })),
  };
}

/** ร้านตั้งฝั่งของสถานีแล้วหรือยัง — ยังไม่ตั้ง = ทุกยอดไปอยู่ "ไม่ระบุ" */
export function hasSideData(data: SideSales): boolean {
  return data.sides.some((side) => (side.side === "bar" || side.side === "kitchen") && (side.qty > 0 || side.prevQty > 0));
}

/** ผลรวมทุกบรรทัดเท่ายอดร้านทุกสตางค์ — ใช้ในเทสต์และเตือนใน log ถ้าไม่ตรง */
export function sidesMatchTotal(data: SideSales): boolean {
  const sum = (pick: (side: SideSummary) => number) => data.sides.reduce((total, side) => total + Math.round(pick(side) * 100), 0);
  return sum((side) => side.revenue) === Math.round(data.total * 100) && sum((side) => side.prevRevenue) === Math.round(data.prevTotal * 100);
}
