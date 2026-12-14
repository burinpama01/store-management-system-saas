import type { EmployeeProfile } from "@/modules/hr/types";
import { addDays, type DayOverride, type WorkingDayEntry } from "@/modules/hr/working-days";

/** ข้อมูลแผง "สลับวันหยุด" ที่ส่งไปหน้าเว็บ (เฉพาะผู้จัดการ) — ไม่มีข้อมูลเงินเดือน */
export interface SwapPanelData {
  weeklyStartDay: number;
  today: string;
  members: { userId: string; name: string; workingDays: number[]; history: WorkingDayEntry[] }[];
  swaps: { swapGroup: string; userId: string; name: string; workDate: string; offDate: string; note?: string }[];
}

/** แสดงการสลับที่ยังไม่ผ่านไปเกินกี่วัน */
const RECENT_DAYS = 35;

export function buildSwapPanel(input: {
  members: { userId: string; name: string }[];
  profiles: EmployeeProfile[];
  rows: DayOverride[];
  today: string;
  weeklyStartDay: number;
}): SwapPanelData {
  const nameByUser = new Map(input.members.map((m) => [m.userId, m.name]));
  const profileByUser = new Map(input.profiles.map((p) => [p.userId, p]));
  const groups = new Map<string, DayOverride[]>();
  for (const r of input.rows) {
    if (!nameByUser.has(r.userId)) continue;
    const list = groups.get(r.swapGroup) ?? [];
    list.push(r);
    groups.set(r.swapGroup, list);
  }
  const since = addDays(input.today, -RECENT_DAYS);
  const swaps: SwapPanelData["swaps"] = [];
  for (const [swapGroup, rows] of groups) {
    const work = rows.find((r) => r.kind === "work");
    const off = rows.find((r) => r.kind === "off");
    if (!work || !off) continue;
    if (work.date < since && off.date < since) continue;
    swaps.push({
      swapGroup,
      userId: work.userId,
      name: nameByUser.get(work.userId) ?? work.userId.slice(0, 8),
      workDate: work.date,
      offDate: off.date,
      note: work.note ?? off.note,
    });
  }
  // ใหม่ → เก่า ตามวันหลังสุดของคู่สลับ
  const latest = (s: { workDate: string; offDate: string }) => (s.workDate > s.offDate ? s.workDate : s.offDate);
  swaps.sort((a, b) => latest(b).localeCompare(latest(a)));
  return {
    weeklyStartDay: input.weeklyStartDay,
    today: input.today,
    members: input.members.map((m) => {
      const p = profileByUser.get(m.userId);
      return { userId: m.userId, name: m.name, workingDays: p?.workingDays ?? [], history: p?.workingDayHistory ?? [] };
    }),
    swaps,
  };
}
