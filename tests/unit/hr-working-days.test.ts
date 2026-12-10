import { describe, expect, it } from "vitest";
import { computePayrollLines } from "@/modules/hr/payroll";
import { computeDayStatuses } from "@/modules/attendance/calendar";
import { monthlyDailyRate } from "@/modules/hr/advanced/weekly";
import { DEFAULT_HR_SETTINGS, type EmployeeProfile, type StoreHrSettings } from "@/modules/hr/types";
import type { AttendanceRecord, PayrollSummary } from "@/modules/attendance/types";
import {
  baseWorkingDaysOn,
  countScheduledDays,
  makeIsWorkDate,
  normalizeWeekdays,
  sameWeekdays,
  validateSwap,
  workingDaysOn,
  type DayOverrideMap,
  type WorkingDayEntry,
} from "@/modules/hr/working-days";

// สัปดาห์ทดสอบ: 30 พ.ย. 2026 (จันทร์) – 6 ธ.ค. 2026 (อาทิตย์)
const TZ = "Asia/Bangkok";
const OFF_MON = [0, 2, 3, 4, 5, 6];
const OFF_TUE = [0, 1, 3, 4, 5, 6];

const settings = (over: Partial<StoreHrSettings> = {}): StoreHrSettings => ({
  ...DEFAULT_HR_SETTINGS,
  storeId: "store-1",
  organizationId: "org-1",
  createdAt: "",
  updatedAt: "",
  ...over,
});

const profile = (over: Partial<EmployeeProfile> = {}): EmployeeProfile => ({
  id: "p1",
  organizationId: "org-1",
  storeId: "store-1",
  userId: "u1",
  payType: "monthly",
  monthlySalary: 30000,
  dailyRate: 0,
  hourlyRate: 0,
  lateGraceMinutes: 0,
  latePenaltyAmount: 0,
  absentPenaltyAmount: 0,
  workingDays: OFF_MON,
  otEligible: false,
  employmentType: "permanent",
  createdAt: "",
  updatedAt: "",
  ...over,
});

function record(date: string): AttendanceRecord {
  const clockIn = `${date}T02:00:00.000Z`;
  return {
    id: `${date}-u1`,
    organizationId: "org-1",
    storeId: "store-1",
    userId: "u1",
    employeeName: "Alice",
    date,
    clockInAt: clockIn,
    clockOutAt: new Date(Date.parse(clockIn) + 8 * 3_600_000).toISOString(),
  } as AttendanceRecord;
}

function run(p: EmployeeProfile, dates: string[]) {
  const records = dates.map(record);
  const summary = { userId: "u1", employeeName: "Alice", totalDays: dates.length, totalHours: dates.length * 8, regularHours: dates.length * 8, overtimeHours: 0 } as PayrollSummary;
  return computePayrollLines({
    summaries: [summary],
    records,
    profiles: [p],
    adjustments: [],
    settings: settings(),
    periodStart: "2026-11-30",
    periodEnd: "2026-12-06",
    today: "2026-12-06",
    timezone: TZ,
  })[0];
}

describe("workingDaysOn — ตารางตามวันที่มีผล", () => {
  const history: WorkingDayEntry[] = [
    { effectiveFrom: "2000-01-01", workingDays: OFF_MON },
    { effectiveFrom: "2026-12-03", workingDays: OFF_TUE },
  ];
  it("วันก่อนวันที่มีผลใช้ตารางเดิม วันนั้นเป็นต้นไปใช้ตารางใหม่", () => {
    expect(workingDaysOn(history, "2026-12-02", OFF_TUE)).toEqual(OFF_MON);
    expect(workingDaysOn(history, "2026-12-03", OFF_TUE)).toEqual(OFF_TUE);
    expect(workingDaysOn(history, "2027-01-01", OFF_TUE)).toEqual(OFF_TUE);
  });
  it("ไม่มีประวัติครอบวันนั้น = ใช้ค่าปัจจุบัน (พฤติกรรมเดิม)", () => {
    expect(workingDaysOn(undefined, "2026-12-01", OFF_TUE)).toEqual(OFF_TUE);
    expect(workingDaysOn([{ effectiveFrom: "2026-12-10", workingDays: [1] }], "2026-12-01", OFF_TUE)).toEqual(OFF_TUE);
  });
  it("ไม่ต้องเรียงประวัติมาก่อน", () => {
    expect(workingDaysOn([...history].reverse(), "2026-12-05", [])).toEqual(OFF_TUE);
  });
  it("พนักงานไม่ได้ตั้งเอง = ใช้วันเปิดทำการร้านตามวันที่มีผล", () => {
    const store = settings({
      workingDays: [1, 2, 3, 4, 5],
      workingDayHistory: [
        { effectiveFrom: "2000-01-01", workingDays: [0, 1, 2, 3, 4, 5, 6] },
        { effectiveFrom: "2026-12-03", workingDays: [1, 2, 3, 4, 5] },
      ],
    });
    expect(baseWorkingDaysOn(profile({ workingDays: [] }), store, "2026-12-01")).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(baseWorkingDaysOn(profile({ workingDays: [] }), store, "2026-12-05")).toEqual([1, 2, 3, 4, 5]);
    expect(baseWorkingDaysOn(profile(), store, "2026-12-05")).toEqual(OFF_MON);
  });
  it("normalize / same", () => {
    expect(normalizeWeekdays([3, 1, 1, 9, -1])).toEqual([1, 3]);
    expect(sameWeekdays([2, 1], [1, 2])).toBe(true);
    expect(sameWeekdays([1], [1, 2])).toBe(false);
  });
});

describe("เงินเดือน — แก้ตารางแล้วไม่ย้อนหลัง", () => {
  // หยุดจันทร์มาตลอด → 3 ธ.ค. เปลี่ยนเป็นหยุดอังคาร · มาทำงานครบทุกวันทำงานตามตารางที่มีผลในวันนั้น
  const worked = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
  it("ไม่มีประวัติ (แบบเดิม): จันทร์ 30 พ.ย. ถูกนับขาดตามตารางใหม่", () => {
    const line = run(profile({ workingDays: OFF_TUE }), worked);
    expect(line.absentDays).toBe(1);
  });
  it("มีประวัติ: จันทร์ 30 พ.ย. ยังเป็นวันหยุดตามตารางเดิม ไม่ขาด", () => {
    const line = run(
      profile({
        workingDays: OFF_TUE,
        workingDayHistory: [
          { effectiveFrom: "2000-01-01", workingDays: OFF_MON },
          { effectiveFrom: "2026-12-03", workingDays: OFF_TUE },
        ],
      }),
      worked,
    );
    expect(line.absentDays).toBe(0);
    expect(line.days.find((d) => d.date === "2026-11-30")?.status).toBe("off");
  });
  it("ตัวหารค่าต่อวันนับตามตารางที่มีผลแต่ละวัน", () => {
    const daysOn = (d: string) =>
      workingDaysOn(
        [
          { effectiveFrom: "2000-01-01", workingDays: [1, 2, 3, 4, 5] },
          { effectiveFrom: "2026-12-03", workingDays: [0, 1, 2, 3, 4, 5, 6] },
        ],
        d,
        [],
      );
    // 30 พ.ย.–2 ธ.ค. จ–พ (3 วันทำงาน) + 3–6 ธ.ค. ทุกวัน (4) = 7
    expect(countScheduledDays("2026-11-30", "2026-12-06", daysOn)).toBe(7);
  });
});

describe("เงินเดือน — สลับวันหยุดเฉพาะสัปดาห์", () => {
  const swap: DayOverrideMap = { "2026-11-30": "work", "2026-12-02": "off" };
  it("วันที่สลับมาทำงานแล้วไม่มา = ขาด · วันที่สลับไปหยุด = หยุด", () => {
    const line = run(profile({ dayOverrides: swap }), ["2026-12-01", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(line.absentDays).toBe(1);
    expect(line.days.find((d) => d.date === "2026-11-30")?.status).toBe("absent");
    expect(line.days.find((d) => d.date === "2026-12-02")?.status).toBe("off");
  });
  it("ค่าปรับต่อวันเท่าเดิม (ตัวหารไม่นับการสลับ)", () => {
    const missOne = ["2026-12-01", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
    const plain = run(profile(), missOne); // ไม่สลับ: ขาดพุธ 2 ธ.ค.
    const swapped = run(profile({ dayOverrides: swap }), missOne); // สลับ: ขาดจันทร์ 30 พ.ย.
    expect(plain.absentDays).toBe(1);
    expect(swapped.absentPenalty).toBe(plain.absentPenalty);
  });
  it("มาทำงานในวันที่สลับไปหยุดแต่ไม่ลงออก = ไม่คิดเงิน ไม่ขาด", () => {
    const p = profile({ dayOverrides: swap });
    const records = ["2026-11-30", "2026-12-01", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"].map(record);
    records.push({ ...record("2026-12-02"), clockOutAt: null } as AttendanceRecord);
    const line = computePayrollLines({
      summaries: [{ userId: "u1", employeeName: "Alice", totalDays: 7, totalHours: 48, regularHours: 48, overtimeHours: 0 } as PayrollSummary],
      records,
      profiles: [p],
      adjustments: [],
      settings: settings(),
      periodStart: "2026-11-30",
      periodEnd: "2026-12-06",
      today: "2026-12-06",
      timezone: TZ,
    })[0];
    expect(line.absentDays).toBe(0);
    expect(line.days.find((d) => d.date === "2026-12-02")?.status).toBe("unpaid_holiday");
  });
});

describe("ปฏิทิน — ใช้ตัวตัดสินวันทำงานตามวันที่", () => {
  it("makeIsWorkDate รวมประวัติ + การสลับ", () => {
    const p = profile({
      workingDays: OFF_TUE,
      workingDayHistory: [
        { effectiveFrom: "2000-01-01", workingDays: OFF_MON },
        { effectiveFrom: "2026-12-03", workingDays: OFF_TUE },
      ],
      dayOverrides: { "2026-12-08": "work", "2026-12-10": "off" },
    });
    const isWork = makeIsWorkDate(p, settings());
    expect(isWork("2026-11-30")).toBe(false); // จันทร์ ตารางเดิมหยุด
    expect(isWork("2026-12-01")).toBe(true); // อังคาร ตารางเดิมทำงาน
    expect(isWork("2026-12-08")).toBe(true); // อังคาร ตารางใหม่หยุด แต่สลับมาทำงาน
    expect(isWork("2026-12-10")).toBe(false); // พฤหัส สลับไปหยุด
  });
  it("computeDayStatuses ใช้ isWorkDate แทน workingDays", () => {
    const map = computeDayStatuses({
      month: "2026-11",
      today: "2026-11-30",
      timezone: TZ,
      records: [],
      profile: { lateGraceMinutes: 0, workingDays: OFF_TUE, isWorkDate: (d) => d !== "2026-11-30" },
      holidays: new Set(),
      leaveDates: new Set(),
      scanFrom: "2026-11-30",
    });
    expect(map.get("2026-11-30")).toBe("off");
  });
});

describe("จ่ายรายสัปดาห์ — เรทรายวันใช้วันเปิดทำการตามวันที่", () => {
  it("พนักงานไม่ได้ตั้งเอง: นับวันทำงานตามประวัติร้าน", () => {
    const opts = {
      basis: "working_days" as const,
      storeWorkingDays: [1, 2, 3, 4, 5, 6],
      storeWorkingDayHistory: [{ effectiveFrom: "2000-01-01", workingDays: [1, 2, 3, 4, 5, 6] }],
      payCycleStartDay: 1,
      payDay: 0,
    };
    const p = { monthlySalary: 30000, dailyRate: 0, workingDays: [] as number[] };
    // พ.ย. 2026 มี จ–ส 25 วัน → 1200 (เท่าเดิมเมื่อประวัติตรงกับค่าปัจจุบัน)
    expect(monthlyDailyRate(p, "2026-11-10", opts)).toBe(1200);
  });
});

describe("validateSwap", () => {
  const base = {
    ownDaysOn: () => OFF_MON,
    week: { start: "2026-12-07", end: "2026-12-13" },
    holidays: new Set<string>(),
    existing: {} as DayOverrideMap,
    isClosedDate: () => false,
  };
  it("สลับได้: จันทร์ (หยุดประจำ) ↔ พุธ (วันทำงาน)", () => {
    expect(validateSwap({ ...base, workDate: "2026-12-07", offDate: "2026-12-09" })).toBeNull();
  });
  it("ปฏิเสธเมื่อผิดกติกา", () => {
    expect(validateSwap({ ...base, workDate: "2026-12-07", offDate: "2026-12-14" })).toMatch("สัปดาห์เดียวกัน");
    expect(validateSwap({ ...base, workDate: "2026-12-08", offDate: "2026-12-09" })).toMatch("วันหยุดประจำ");
    expect(validateSwap({ ...base, workDate: "2026-12-07", offDate: "2026-12-07" })).toMatch("คนละวัน");
    expect(validateSwap({ ...base, holidays: new Set(["2026-12-09"]), workDate: "2026-12-07", offDate: "2026-12-09" })).toMatch("วันหยุดร้าน");
    expect(validateSwap({ ...base, existing: { "2026-12-09": "off" }, workDate: "2026-12-07", offDate: "2026-12-09" })).toMatch("สลับไว้แล้ว");
    expect(validateSwap({ ...base, isClosedDate: (d) => d === "2026-12-07", workDate: "2026-12-07", offDate: "2026-12-09" })).toMatch("ปิดแล้ว");
    expect(validateSwap({ ...base, ownDaysOn: () => [], workDate: "2026-12-07", offDate: "2026-12-09" })).toMatch("ตั้งวันทำงานประจำ");
    expect(validateSwap({ ...base, employedTo: "2026-12-08", workDate: "2026-12-07", offDate: "2026-12-09" })).toMatch("ออกงาน");
    expect(validateSwap({ ...base, employedFrom: "2026-12-08", workDate: "2026-12-07", offDate: "2026-12-09" })).toMatch("เริ่มงาน");
  });
});
