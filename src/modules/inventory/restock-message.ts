/** แต่งข้อความเตือนวัตถุดิบ (pure — เทสต์ได้) · ฐานข้อมูลเป็นคนตัดสินว่าเตือนอะไร ที่นี่แค่เรียบเรียง */
import type { LastCup, NoticeItem, RestockItem, RestockOrder, RestockUnits, StockNotice } from "./restock-types";

/** ตัวส่งรับได้ 1,000 ตัวอักษร เผื่อชื่อร้านและบรรทัดปิดท้าย */
const MAX_MESSAGE = 900;

const number = (value: number) => new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 }).format(value);

/** 1000 ใบ (แถวละ 50) = "20 แถว" · 560 ใบ = "11 แถว 10 ใบ" · ไม่ถึงหนึ่งหน่วยซื้อ = หน่วยใช้ */
export function stockQty(qty: number, unit: RestockUnits): string {
  const per = unit.usagePerPurchase;
  if (per === 1 || qty < per) return `${number(qty)} ${per === 1 ? unit.purchaseUnit : unit.usageUnit}`;
  // นม 1 ลิตร = 1000 มล.: 6700 มล. อ่านง่ายกว่าเป็น 6.7 ลิตร · ของนับชิ้น (แถวละ 50) บอกเศษเป็นชิ้น
  const inPurchase = qty / per;
  if (Number.isInteger(Math.round(inPurchase * 1e4) / 1e4)) return `${number(inPurchase)} ${unit.purchaseUnit}`;
  if (per >= 500) return `${number(inPurchase)} ${unit.purchaseUnit}`;
  const whole = Math.floor(inPurchase);
  return `${number(whole)} ${unit.purchaseUnit} ${number(Math.round((qty - whole * per) * 100) / 100)} ${unit.usageUnit}`;
}

/** 2027-01-09 → 9 ม.ค. */
export function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

const left = (item: RestockItem) => (item.low === "out" && !((item.level ?? 0) > 0) ? "หมด" : `เหลือ ${stockQty(Math.max(item.level ?? 0, 0), item)}`);

const LABEL_LIMIT = 3;
const cupName = (cup: Pick<LastCup, "name" | "variant" | "options">) =>
  [cup.name, ...[cup.variant, ...cup.options].filter((part): part is string => Boolean(part)).slice(0, LABEL_LIMIT)].join(" ");

/** คั่วกลางยังทำได้ 20 แก้ว: บอกเฉพาะตัวเลือกที่ต่างจากแก้วที่เพิ่งขาย */
function otherCup(cup: LastCup, other: LastCup["others"][number]): string {
  const sold = new Set([cup.variant, ...cup.options]);
  const different = [other.variant, ...other.options].filter((part): part is string => Boolean(part) && !sold.has(part));
  return `${different.slice(0, LABEL_LIMIT).join(" ") || "แบบอื่น"}ยังทำได้ ${number(other.cups)} ที่`;
}

/** ของหมดหรือไม่พอทำอีกแก้ว */
function outLine(item: NoticeItem): string {
  const some = (item.level ?? 0) > 0;
  const cup = item.lastCup;
  const affected = (item.menus ?? []).filter((name) => name !== cup?.name);
  const parts = [
    cup ? `${cupName(cup)} ขายที่สุดท้ายไปแล้ว` : null,
    some ? `${item.name} ${left(item)} ไม่พอทำเพิ่ม` : `${item.name} หมดแล้ว`,
    cup && cup.others.length > 0 ? otherCup(cup, cup.others[0]) : null,
    affected.length > 0 ? `กระทบ${cup ? "เมนูอื่น" : ""} ${affected.slice(0, LABEL_LIMIT).join(", ")}${affected.length > LABEL_LIMIT ? ` และอีก ${number(affected.length - LABEL_LIMIT)} เมนู` : ""}` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

function shortText(item: RestockItem): string {
  if (!item.short) return "";
  const buy = item.backupNearby
    ? ` ซื้อใกล้ร้านเสริม ${stockQty(item.short.qty, item)}${item.backupNote ? ` (${item.backupNote})` : ""}`
    : "";
  return `ของที่สั่งถึง ${shortDate(item.short.expectedOn)} แต่จะหมดก่อนราว ${number(item.short.days)} วัน${buy}`;
}

function alertLine(item: NoticeItem): string {
  const parts: string[] = [];
  if (item.isNew === false) parts.push(`${item.name}: ${left(item)}`);
  else if (item.low === "out") parts.push(outLine(item));
  else parts.push(`${item.name} ใกล้หมด ${left(item)}${item.minQty !== null ? ` (ขั้นต่ำ ${stockQty(item.minQty, item)})` : ""}`);
  if (item.short) parts.push(shortText(item));
  return parts.join(" · ");
}

/** ใส่ได้เท่าที่พอดี ที่เหลือบอกจำนวน ไม่ตัดกลางบรรทัด */
function fit(lines: string[], more: (rest: number) => string): string {
  const out: string[] = [];
  let used = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (used + lines[i].length + 1 > MAX_MESSAGE) {
      out.push(more(lines.slice(i).filter((line) => line.startsWith("- ")).length));
      break;
    }
    out.push(lines[i]);
    used += lines[i].length + 1;
  }
  return out.join("\n");
}

const moreText = (rest: number) => `และอีก ${number(rest)} รายการ ดูได้ที่หน้าต้องสั่ง`;

function orderLine(order: RestockOrder): string {
  const rest = stockQty(Math.max(order.qty - order.receivedQty, 0), order);
  return order.overdueDays > 0
    ? `- ${order.name} ${rest} เลยกำหนด ${number(order.overdueDays)} วัน`
    : `- ${order.name} ${rest} ถึง ${shortDate(order.expectedOn)}`;
}

export interface StockNoticeText {
  title: string;
  message: string;
  /** ชื่อรายการสั้น ๆ สำหรับร้านที่ตั้งข้อความเอง ({items}) */
  items: string;
}

export function stockNoticeText(notice: Pick<StockNotice, "kind" | "payload">): StockNoticeText {
  const { items, orders = [], ownUse } = notice.payload;
  if (notice.kind === "alert") {
    const out = items.filter((item) => item.isNew !== false && item.low === "out").length;
    const title = items.every((item) => item.isNew === false)
      ? "ของจะหมดก่อนของที่สั่งมาถึง"
      : out === items.length
        ? "วัตถุดิบหมด"
        : out > 0
          ? "วัตถุดิบหมดและใกล้หมด"
          : "วัตถุดิบใกล้หมด";
    const lines = items.map(alertLine);
    return {
      title,
      message: lines.length === 1 ? lines[0] : fit(lines.map((line) => `- ${line}`), moreText),
      items: fit(lines, moreText),
    };
  }

  const buyLine = (item: RestockItem) => `- ${item.name} ${left(item)} ${item.source === "nearby" ? "ซื้อ" : "สั่ง"} ${stockQty(item.buyQty ?? item.lotQty, item)}`;
  const sections: Array<[string, string[]]> = [
    ["สั่งร้านส่ง", items.filter((item) => item.action === "buy" && item.source === "supplier").map(buyLine)],
    [
      "ซื้อใกล้ร้าน",
      [
        ...items.filter((item) => item.action === "buy" && item.source === "nearby").map(buyLine),
        // ของที่สั่งไว้มาไม่ทัน: ให้ซื้อมาเสริมระหว่างรอ
        ...items
          .filter((item) => item.short && item.backupNearby)
          .map((item) => `- ${item.name} ${left(item)} ซื้อ ${stockQty(item.short!.qty, item)} ใช้ระหว่างรอของ${item.backupNote ? ` (${item.backupNote})` : ""}`),
      ],
    ],
    ["จะหมดก่อนของมา", items.filter((item) => item.short && !item.backupNearby).map((item) => `- ${item.name} ${shortText(item)}`)],
    ["ต้องนับก่อน", items.filter((item) => item.action === "count").map((item) => `- ${item.name}`)],
    ["สั่งแล้ว รอของเข้า", [...orders].sort((a, b) => b.overdueDays - a.overdueDays).map(orderLine)],
  ];
  const shown = sections.filter(([, lines]) => lines.length > 0);
  const buyCount = shown.filter(([name]) => name === "สั่งร้านส่ง" || name === "ซื้อใกล้ร้าน").reduce((sum, [, lines]) => sum + lines.length, 0);
  const own = ownUse && ownUse.count > 0 ? [`ใช้เองเมื่อวาน ${number(ownUse.count)} รายการ ต้นทุน ${number(ownUse.cost)} บาท`] : [];
  // ยอดใช้เองอยู่ก่อนรายการยาว ไม่ถูกตัดทิ้งเมื่อข้อความเต็ม
  const message = fit([...own, ...shown.flatMap(([name, lines]) => [`${name} (${number(lines.length)})`, ...lines])], moreText);
  return {
    title: buyCount > 0 ? `วันนี้ต้องซื้อ ${number(buyCount)} รายการ` : "สรุปวัตถุดิบเช้านี้",
    message,
    items: message,
  };
}
