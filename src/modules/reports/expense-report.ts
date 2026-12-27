/**
 * รายจ่ายแบบละเอียดในรายงานเชิงลึก — ฟังก์ชันล้วน ไม่มี I/O
 * รวม 2 แหล่ง: รายจ่ายที่บันทึกในหน้าบัญชี + งบรายเดือนในหน้าจุดคุ้มทุน (ค่าเช่า ค่าไฟ ฯลฯ เฉลี่ยตามวัน)
 *
 * กันนับซ้ำ: รายจ่ายที่บันทึกนับเต็มเสมอ ส่วนงบนับเพิ่มเฉพาะส่วนที่เกินยอดบันทึกของเรื่องเดียวกัน
 */
import { COST_TYPE_LABELS, VARIABLE_COST_TYPES, type CostBudget, type CostType } from "@/modules/costing/break-even";
import type { PermissionKey, Role } from "@/modules/tenants/types";

/** หมวดที่ระบบเบิกเงินพนักงานสร้างเอง (ensureAdvanceExpenseCategory) — เป็นส่วนหนึ่งของค่าแรง */
const ADVANCE_CATEGORY_NAME = "เบิกเงินพนักงาน";

const EXPENSE_REPORT_ROLES: readonly Role[] = ["super_admin", "owner", "admin"];

/** มีค่าเช่า/งบของร้านอยู่ข้างใน — เจ้าของกับแอดมินเท่านั้น (ผู้จัดการลงไปไม่เห็น) */
export function canViewExpenseReport(role: Role, can: (key: PermissionKey) => boolean): boolean {
  return EXPENSE_REPORT_ROLES.includes(role) && can("reports.view") && can("cashflow.view");
}

export interface ExpenseTransaction {
  id: string;
  date: string;
  amount: number;
  note: string | null;
  paymentMethod: "cash" | "transfer";
  categoryId: string | null;
  categoryName: string;
}

export interface ExpenseItem extends ExpenseTransaction {
  /** ชื่องบที่รายการนี้ถูกนับแทน (null = ไม่ทับกับงบใด) */
  coversBudget: string | null;
}

export interface ExpenseGroup {
  key: string;
  name: string;
  total: number;
  share: number;
  items: ExpenseItem[];
}

export interface BudgetLine {
  id: string;
  name: string;
  typeLabel: string;
  monthlyAmount: number;
  /** งบเฉลี่ยตามวันในช่วงที่เลือก */
  prorated: number;
  /** ยอดที่บันทึกจ่ายจริงแล้วในช่วงนี้ (หักออกจากงบ) */
  recorded: number;
  /** ส่วนที่นับเพิ่มในรายงาน = งบ − ยอดบันทึก (ไม่ต่ำกว่า 0) */
  counted: number;
  share: number;
}

export interface ExpenseReport {
  days: number;
  total: number;
  recordedTotal: number;
  budgetTotal: number;
  groups: ExpenseGroup[];
  budgets: BudgetLine[];
  /** งบวัตถุดิบ/บรรจุภัณฑ์ที่ไม่นำมารวม เพราะยอดซื้อจริงอยู่ในบัญชีแล้ว */
  skippedBudgets: string[];
}

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100);

/** จำนวนเดือนของช่วง (รวมหัวท้าย) โดยแต่ละวันมีน้ำหนัก 1/จำนวนวันของเดือนนั้น */
export function monthFraction(from: string, to: string): { days: number; months: number } {
  const end = Date.parse(`${to}T00:00:00Z`);
  const perMonth = new Map<string, { days: number; length: number }>();
  let days = 0;
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000) {
    const d = new Date(t);
    const key = d.toISOString().slice(0, 7);
    const m = perMonth.get(key) ?? { days: 0, length: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() };
    m.days += 1;
    days += 1;
    perMonth.set(key, m);
  }
  return { days, months: [...perMonth.values()].reduce((s, m) => s + m.days / m.length, 0) };
}

/**
 * หัวข้อของค่าใช้จ่ายจากข้อความ — ต้องขึ้นต้นด้วยคำนั้นและจบคำพอดี
 * ("ค่าน้ำแข็ง" "ค่าน้ำดำ" ไม่ใช่ค่าน้ำประปา · "ค่าเน็ตฟลิกซ์" ไม่ใช่ค่าอินเทอร์เน็ต) จับไม่ได้ = ไม่หักงบ
 */
const END = String.raw`(?=$|[\s\d(/.,:+&-]|เดือน|ประจำ|งวด|รอบ)`;
const DRINK = String.raw`(?!\s*(แข็ง|มัน|ดื่ม|ยา|ส้ม|ถัง|หวาน|เชื่อม|ตาล|ปลา|ดำ|แดง|โซดา|มะนาว|สมุนไพร))`;
const TOPICS: Array<{ topic: string; type: CostType; pattern: RegExp }> = [
  { topic: "rent", type: "rent", pattern: new RegExp(`^ค่าเช่า(ที่|ร้าน|ตึก|อาคาร|พื้นที่|สถานที่|ห้อง|บ้าน)*${END}`) },
  // จ่ายน้ำกับไฟในบิลเดียว: หักจากงบประเภทเดียวกันรวมกัน ไม่ผูกกับงบใดงบหนึ่ง
  { topic: "utilities", type: "utility", pattern: /^ค่า(น้ำ(ประปา)?|ไฟ(ฟ้า)?)\s*(และ|กับ|[+/&,-])?\s*(ค่า)?(น้ำ(ประปา)?|ไฟ(ฟ้า)?)(?=$|[\s\d(])/ },
  { topic: "electric", type: "utility", pattern: new RegExp(`^ค่าไฟ(ฟ้า)?${END}`) },
  { topic: "water", type: "utility", pattern: new RegExp(`^ค่าน้ำ(ประปา)?${DRINK}${END}`) },
  { topic: "internet", type: "system", pattern: new RegExp(`^(ค่า)?\\s*(เน็ต|อินเ[ทต]อร์เน็ต)(ร้าน|บ้าน)?${END}`) },
  { topic: "wage", type: "labor", pattern: /^(ค่าแรง|ค่าจ้าง|เงินเดือน)(?!\s*(ช่าง|ซ่อม|ติดตั้ง|ทำ|ขนส่ง))/ },
];
const topicOf = (text: string | null) => (text ? (TOPICS.find((t) => t.pattern.test(text.trim())) ?? null) : null);
const normalize = (text: string | null) => (text ?? "").replace(/[\s\u200b]+/g, "").toLowerCase();

interface Target {
  type: CostType;
  budgetId: string | null;
}

/** รายจ่ายนี้เป็นเรื่องเดียวกับงบไหน: ชื่อตรง → หัวข้อเดียวกัน → ประเภทของหมวดบัญชี */
function matchBudget(tx: ExpenseTransaction, categoryType: CostType | null, budgets: CostBudget[]): Target | null {
  if (categoryType && VARIABLE_COST_TYPES.includes(categoryType)) return null;
  const names = [normalize(tx.note), normalize(tx.categoryName)].filter(Boolean);
  const exact = budgets.find((b) => names.includes(normalize(b.name)));
  if (exact) return { type: exact.costType, budgetId: exact.id };

  const topic = topicOf(tx.note) ?? topicOf(tx.categoryName);
  if (topic) {
    const sameTopic = budgets.find((b) => topicOf(b.name)?.topic === topic.topic);
    if (sameTopic) return { type: sameTopic.costType, budgetId: sameTopic.id };
  }

  const type = categoryType ?? (tx.categoryName.trim() === ADVANCE_CATEGORY_NAME ? "labor" : (topic?.type ?? null));
  // "อื่น ๆ" กว้างเกินกว่าจะถือว่าเป็นเรื่องเดียวกับงบ — ต้องชื่อตรงเท่านั้น
  if (!type || type === "other") return null;
  return budgets.some((b) => b.costType === type) ? { type, budgetId: null } : null;
}

export function buildExpenseReport(input: {
  from: string;
  to: string;
  transactions: ExpenseTransaction[];
  categoryTypes: ReadonlyMap<string, CostType | null>;
  budgets: CostBudget[];
}): ExpenseReport {
  const { days, months } = monthFraction(input.from, input.to);
  const monthly = input.budgets.filter((b) => b.kind === "monthly" && b.isActive && b.amount > 0);
  const budgets = monthly.filter((b) => !VARIABLE_COST_TYPES.includes(b.costType));

  const byBudget = new Map<string, number>();
  const byType = new Map<CostType, number>();
  const groups = new Map<string, { cents: number; items: ExpenseItem[] }>();
  let recorded = 0;
  for (const tx of input.transactions) {
    const amount = cents(tx.amount);
    recorded += amount;
    const target = matchBudget(tx, tx.categoryId ? (input.categoryTypes.get(tx.categoryId) ?? null) : null, budgets);
    let coversBudget: string | null = null;
    if (target?.budgetId) {
      byBudget.set(target.budgetId, (byBudget.get(target.budgetId) ?? 0) + amount);
      coversBudget = budgets.find((b) => b.id === target.budgetId)?.name ?? null;
    } else if (target) {
      byType.set(target.type, (byType.get(target.type) ?? 0) + amount);
      coversBudget = `ประเภท${COST_TYPE_LABELS[target.type]}`;
    }
    const key = tx.categoryId ?? `name:${tx.categoryName}`;
    const group = groups.get(key) ?? { cents: 0, items: [] };
    group.cents += amount;
    group.items.push({ ...tx, coversBudget });
    groups.set(key, group);
  }

  let budgetCents = 0;
  const lines = budgets.map((b) => {
    const prorated = cents(b.amount * months);
    const own = byBudget.get(b.id) ?? 0;
    // ยอดที่รู้แค่ประเภท (เช่นหมวด "สาธารณูปโภค") หักจากงบประเภทเดียวกันที่ยังเหลือ
    const pool = Math.min(byType.get(b.costType) ?? 0, Math.max(0, prorated - own));
    if (pool > 0) byType.set(b.costType, (byType.get(b.costType) ?? 0) - pool);
    const counted = Math.max(0, prorated - own - pool);
    budgetCents += counted;
    return { id: b.id, name: b.name, typeLabel: COST_TYPE_LABELS[b.costType], monthlyAmount: b.amount, prorated: prorated / 100, recorded: (own + pool) / 100, counted: counted / 100, share: 0 };
  });

  const total = recorded + budgetCents;
  const share = (c: number) => (total > 0 ? Math.round((c / total) * 1000) / 10 : 0);
  return {
    days,
    total: total / 100,
    recordedTotal: recorded / 100,
    budgetTotal: budgetCents / 100,
    groups: [...groups.entries()]
      .map(([key, g]) => {
        const items = g.items.sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);
        // หมวดที่เคยเปลี่ยนชื่อ: ใช้ชื่อจากรายการล่าสุด
        return { key, name: items[0].categoryName, total: g.cents / 100, share: share(g.cents), items };
      })
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "th")),
    budgets: lines.map((l) => ({ ...l, share: share(cents(l.counted)) })).sort((a, b) => b.counted - a.counted),
    skippedBudgets: monthly.filter((b) => VARIABLE_COST_TYPES.includes(b.costType)).map((b) => b.name),
  };
}
