import { beforeEach, describe, expect, it, vi } from "vitest";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const MANAGER_ID = "33333333-3333-4333-8333-333333333333";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  getCurrentUser: vi.fn(),
  getUserStores: vi.fn(),
  resolveCurrentStore: vi.fn(),
  getStore: vi.fn(),
  listStoreMemberships: vi.fn(),
  addPayrollAdjustment: vi.fn(),
  addManualAttendance: vi.fn(),
  findOpenRecordForDay: vi.fn(),
  adjustAttendanceRecord: vi.fn(),
  abandonStaleActiveRecords: vi.fn(),
  getActiveRecordToday: vi.fn(),
  clockIn: vi.fn(),
  clockOut: vi.fn(),
  notifyOwnerSafely: vi.fn(),
  notifyOwnerNow: vi.fn(),
  loadStoreDailySummary: vi.fn(),
  countOpenShiftsInStore: vi.fn(),
  claimDailySummaryNotification: vi.fn(),
  completeDailySummaryNotification: vi.fn(),
  logSystemEvent: vi.fn(),
  logActionError: vi.fn(),
  revalidatePath: vi.fn(),
  decideBackdateRequest: vi.fn(),
  pushPayrollNotification: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock("@/modules/auth/guards", () => ({
  requirePermission: mocks.requirePermission,
}));

vi.mock("@/modules/auth/session", () => ({
  getCurrentUser: mocks.getCurrentUser,
  getUserStores: mocks.getUserStores,
  resolveCurrentStore: mocks.resolveCurrentStore,
}));

vi.mock("@/modules/settings/repository", () => ({
  listStoreMemberships: mocks.listStoreMemberships,
}));

vi.mock("@/modules/stores/repository", () => ({
  getStore: mocks.getStore,
}));

vi.mock("@/modules/hr/repository", () => ({
  addPayrollAdjustment: mocks.addPayrollAdjustment,
  deletePayrollAdjustment: vi.fn(),
  getStoreHrSettings: vi.fn(async () => ({ backdatedRightsPerMonth: 3 })),
}));

vi.mock("@/modules/attendance/repository", () => ({
  abandonStaleActiveRecords: mocks.abandonStaleActiveRecords,
  getActiveRecordToday: mocks.getActiveRecordToday,
  clockIn: mocks.clockIn,
  clockOut: mocks.clockOut,
  getAttendanceSettings: vi.fn(async () => ({ data: null, error: null })),
  upsertAttendanceSettings: vi.fn(),
  addManualAttendance: mocks.addManualAttendance,
  findOpenRecordForDay: mocks.findOpenRecordForDay,
  adjustAttendanceRecord: mocks.adjustAttendanceRecord,
  deleteAttendanceRecord: vi.fn(),
  countSelfBackdated: vi.fn(async () => 0),
  nextMonthStart: vi.fn((date: string) => `${date.slice(0, 7)}-32`),
  addStoreHoliday: vi.fn(),
  deleteStoreHoliday: vi.fn(),
}));

vi.mock("@/modules/billing/billing-service", () => ({
  getOrganizationBillingState: vi.fn(async () => null),
}));

vi.mock("@/modules/notifications/dispatcher", () => ({
  notifyOwnerSafely: mocks.notifyOwnerSafely,
  notifyOwnerNow: mocks.notifyOwnerNow,
}));

vi.mock("@/modules/reports/daily-summary-repository", () => ({
  loadStoreDailySummary: mocks.loadStoreDailySummary,
}));

vi.mock("@/modules/attendance/shift-status-repository", () => ({
  countOpenShiftsInStore: mocks.countOpenShiftsInStore,
  claimDailySummaryNotification: mocks.claimDailySummaryNotification,
  completeDailySummaryNotification: mocks.completeDailySummaryNotification,
}));

// เช็กลิสต์งานหน้าร้าน (ทดสอบแยกใน operations-checklist-rules) — ที่นี่ถือว่าไม่ติดเช็กลิสต์
vi.mock("@/modules/operations/clock-out-gate", () => ({
  checkClockOutChecklistGate: vi.fn(async () => null),
}));

vi.mock("@/modules/system/event-log", () => ({
  logSystemEvent: mocks.logSystemEvent,
  logActionError: mocks.logActionError,
}));

vi.mock("@/modules/attendance/backdate-requests", () => ({
  decideBackdateRequest: mocks.decideBackdateRequest,
  submitBackdateRequest: vi.fn(),
}));

vi.mock("@/modules/hr/advanced/notify", () => ({
  pushPayrollNotification: mocks.pushPayrollNotification,
}));

function fd(values: Record<string, string>) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(values)) formData.set(key, value);
  return formData;
}

describe("attendance manager actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePermission.mockResolvedValue(undefined);
    mocks.getCurrentUser.mockResolvedValue({ id: MANAGER_ID, email: "manager@example.com" });
    mocks.getUserStores.mockResolvedValue({ organizations: [], stores: [], memberships: [] });
    mocks.resolveCurrentStore.mockResolvedValue({
      organizationId: "org-1",
      storeId: "store-1",
      storeTimezone: "Asia/Bangkok",
    });
    mocks.getStore.mockResolvedValue({ data: { timezone: "Asia/Bangkok" }, error: null });
    mocks.listStoreMemberships.mockResolvedValue({
      data: [
        {
          userId: USER_ID,
          email: "staff@example.com",
          role: "staff",
        },
      ],
      error: null,
    });
    mocks.addPayrollAdjustment.mockResolvedValue({ ok: true, error: null });
    mocks.addManualAttendance.mockResolvedValue({ ok: true, error: null });
    mocks.findOpenRecordForDay.mockResolvedValue(null);
    mocks.getActiveRecordToday.mockResolvedValue(null);
    mocks.abandonStaleActiveRecords.mockResolvedValue({ count: 0, error: null });
    mocks.clockIn.mockResolvedValue({ data: null, error: null });
    mocks.clockOut.mockResolvedValue({ data: null, error: null });
    mocks.notifyOwnerNow.mockResolvedValue(true);
    mocks.loadStoreDailySummary.mockResolvedValue(null);
    mocks.countOpenShiftsInStore.mockResolvedValue(0);
    mocks.claimDailySummaryNotification.mockResolvedValue(true);
    mocks.completeDailySummaryNotification.mockResolvedValue(undefined);
  });

  it("notifies owners after a successful employee clock-in", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-20T02:15:00.000Z"));
    mocks.clockIn.mockResolvedValue({
      data: {
        id: "att-1",
        userId: MANAGER_ID,
        organizationId: "org-1",
        storeId: "store-1",
        employeeName: "manager@example.com",
        date: "2026-06-20",
        clockInAt: "2026-06-20T02:15:00.000Z",
        clockOutAt: null,
        status: "active",
        createdAt: "2026-06-20T02:15:00.000Z",
        updatedAt: "2026-06-20T02:15:00.000Z",
      },
      error: null,
    });
    const { clockInAction } = await import("@/app/(dashboard)/attendance/actions");

    try {
      const result = await clockInAction(fd({ lat: "13.75", lng: "100.5", locationLabel: "หน้าร้าน" }));

      expect(result.error).toBeNull();
      expect(mocks.notifyOwnerSafely).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "attendance_clock_in",
          organizationId: "org-1",
          storeId: "store-1",
          title: "พนักงานเข้างาน",
          message: expect.stringContaining("manager@example.com"),
          metadata: expect.objectContaining({
            attendanceRecordId: "att-1",
            userId: MANAGER_ID,
            action: "clock_in",
          }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("notifies owners after a successful employee clock-out", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-20T11:05:00.000Z"));
    mocks.getActiveRecordToday.mockResolvedValue({
      id: "att-1",
      userId: MANAGER_ID,
      organizationId: "org-1",
      storeId: "store-1",
      employeeName: "manager@example.com",
      date: "2026-06-20",
      clockInAt: "2026-06-20T02:15:00.000Z",
      clockOutAt: null,
      status: "active",
      createdAt: "2026-06-20T02:15:00.000Z",
      updatedAt: "2026-06-20T02:15:00.000Z",
    });
    mocks.clockOut.mockResolvedValue({
      data: {
        id: "att-1",
        userId: MANAGER_ID,
        organizationId: "org-1",
        storeId: "store-1",
        employeeName: "manager@example.com",
        date: "2026-06-20",
        clockInAt: "2026-06-20T02:15:00.000Z",
        clockOutAt: "2026-06-20T11:05:00.000Z",
        status: "completed",
        createdAt: "2026-06-20T02:15:00.000Z",
        updatedAt: "2026-06-20T11:05:00.000Z",
      },
      error: null,
    });
    const { clockOutAction } = await import("@/app/(dashboard)/attendance/actions");

    try {
      const result = await clockOutAction(fd({ lat: "13.75", lng: "100.5", locationLabel: "หน้าร้าน" }));

      expect(result.error).toBeNull();
      expect(mocks.notifyOwnerSafely).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "attendance_clock_out",
          organizationId: "org-1",
          storeId: "store-1",
          title: "พนักงานออกงาน",
          message: expect.stringContaining("manager@example.com"),
          metadata: expect.objectContaining({
            attendanceRecordId: "att-1",
            userId: MANAGER_ID,
            action: "clock_out",
          }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  // งานใหม่ 2026-09-09: คนสุดท้ายที่ออกงาน = เจ้าของได้สรุปยอดของวันนั้นทาง LINE/Telegram/Push
  it("ส่งสรุปยอดของวันนั้นถึงเจ้าของเมื่อคนสุดท้ายกดออกงานและวันนั้นมีการขาย", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-20T11:05:00.000Z"));
    mocks.getActiveRecordToday.mockResolvedValue({
      id: "att-1",
      userId: MANAGER_ID,
      organizationId: "org-1",
      storeId: "store-1",
      employeeName: "manager@example.com",
      date: "2026-06-20",
      clockInAt: "2026-06-20T02:15:00.000Z",
      clockOutAt: null,
      status: "active",
      createdAt: "2026-06-20T02:15:00.000Z",
      updatedAt: "2026-06-20T02:15:00.000Z",
    });
    // current context อาจอยู่คนละสาขา แต่สรุปต้องใช้ timezone ของ recordStoreId
    mocks.resolveCurrentStore.mockResolvedValue({
      organizationId: "org-1",
      storeId: "store-other",
      storeTimezone: "America/Los_Angeles",
    });
    mocks.clockOut.mockResolvedValue({
      data: {
        id: "att-1",
        userId: MANAGER_ID,
        organizationId: "org-1",
        storeId: "store-1",
        employeeName: "manager@example.com",
        date: "2026-06-20",
        clockInAt: "2026-06-20T02:15:00.000Z",
        clockOutAt: "2026-06-20T11:05:00.000Z",
        status: "completed",
        createdAt: "2026-06-20T02:15:00.000Z",
        updatedAt: "2026-06-20T11:05:00.000Z",
      },
      error: null,
    });
    mocks.loadStoreDailySummary.mockResolvedValue({
      storeId: "store-1",
      storeName: "",
      orderCount: 12,
      revenue: 3450,
      avgOrderValue: 287.5,
      posOrderCount: 10,
      qrOrderCount: 2,
      deliveryOrderCount: 0,
      voidedCount: 0,
      paymentMethods: [{ method: "cash", count: 10, amount: 2450 }],
      topProducts: [{ name: "กาแฟเย็น", quantity: 9, revenue: 540 }],
    });
    const { clockOutAction } = await import("@/app/(dashboard)/attendance/actions");

    try {
      const result = await clockOutAction(fd({}));
      expect(result.error).toBeNull();
      // after() ไม่มี request context ในเทสต์ จึงตกไปทาง fallback ที่รันทันที — รอ microtask ให้จบก่อน
      await vi.waitFor(() => expect(mocks.notifyOwnerNow).toHaveBeenCalled());

      expect(mocks.loadStoreDailySummary).toHaveBeenCalledWith(
        expect.objectContaining({ storeId: "store-1", organizationId: "org-1", date: "2026-06-20", timezone: "Asia/Bangkok" }),
      );
      expect(mocks.claimDailySummaryNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          storeId: "store-1",
          organizationId: "org-1",
          date: "2026-06-20",
          attendanceRecordId: "att-1",
        }),
      );
      expect(mocks.notifyOwnerNow).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "daily_summary",
          organizationId: "org-1",
          storeId: "store-1",
          message: expect.stringContaining("3,450.00"),
          metadata: expect.objectContaining({ orderCount: 12, revenue: 3450 }),
        }),
      );
      expect(mocks.completeDailySummaryNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          storeId: "store-1",
          organizationId: "org-1",
          date: "2026-06-20",
          delivered: true,
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  // ผู้ใช้สั่ง 2026-09-09: ส่งเฉพาะคนสุดท้าย ไม่งั้นเจ้าของโดนข้อความซ้ำทุกคนที่ออกงาน
  it("ไม่ส่งสรุปยอดเมื่อยังมีเพื่อนร่วมงานค้างกะอยู่", async () => {
    mocks.getActiveRecordToday.mockResolvedValue({
      id: "att-3",
      userId: MANAGER_ID,
      organizationId: "org-1",
      storeId: "store-1",
      employeeName: "manager@example.com",
      date: "2026-06-22",
      clockInAt: "2026-06-22T02:15:00.000Z",
      clockOutAt: null,
      status: "active",
      createdAt: "2026-06-22T02:15:00.000Z",
      updatedAt: "2026-06-22T02:15:00.000Z",
    });
    mocks.clockOut.mockResolvedValue({
      data: {
        id: "att-3",
        userId: MANAGER_ID,
        organizationId: "org-1",
        storeId: "store-1",
        employeeName: "manager@example.com",
        date: "2026-06-22",
        clockInAt: "2026-06-22T02:15:00.000Z",
        clockOutAt: "2026-06-22T08:00:00.000Z",
        status: "completed",
        createdAt: "2026-06-22T02:15:00.000Z",
        updatedAt: "2026-06-22T08:00:00.000Z",
      },
      error: null,
    });
    mocks.countOpenShiftsInStore.mockResolvedValue(2);
    const { clockOutAction } = await import("@/app/(dashboard)/attendance/actions");

    const result = await clockOutAction(fd({}));

    expect(result.error).toBeNull();
    await vi.waitFor(() => expect(mocks.countOpenShiftsInStore).toHaveBeenCalled());
    expect(mocks.countOpenShiftsInStore).toHaveBeenCalledWith(
      expect.objectContaining({ storeId: "store-1", date: "2026-06-22", excludeRecordId: "att-3" }),
    );
    // ไม่แตะฐานข้อมูลรายงานเลยเมื่อยังไม่ใช่คนสุดท้าย
    expect(mocks.loadStoreDailySummary).not.toHaveBeenCalled();
    expect(mocks.notifyOwnerNow).not.toHaveBeenCalled();
  });

  it("ไม่ส่งสรุปยอดเมื่อเช็คคนค้างกะไม่ได้", async () => {
    mocks.getActiveRecordToday.mockResolvedValue({
      id: "att-4",
      userId: MANAGER_ID,
      organizationId: "org-1",
      storeId: "store-1",
      employeeName: "manager@example.com",
      date: "2026-06-23",
      clockInAt: "2026-06-23T02:15:00.000Z",
      clockOutAt: null,
      status: "active",
      createdAt: "2026-06-23T02:15:00.000Z",
      updatedAt: "2026-06-23T02:15:00.000Z",
    });
    mocks.clockOut.mockResolvedValue({
      data: {
        id: "att-4",
        userId: MANAGER_ID,
        organizationId: "org-1",
        storeId: "store-1",
        employeeName: "manager@example.com",
        date: "2026-06-23",
        clockInAt: "2026-06-23T02:15:00.000Z",
        clockOutAt: "2026-06-23T08:00:00.000Z",
        status: "completed",
        createdAt: "2026-06-23T02:15:00.000Z",
        updatedAt: "2026-06-23T08:00:00.000Z",
      },
      error: null,
    });
    mocks.countOpenShiftsInStore.mockResolvedValue(null);
    const { clockOutAction } = await import("@/app/(dashboard)/attendance/actions");

    const result = await clockOutAction(fd({}));

    expect(result.error).toBeNull();
    await vi.waitFor(() => expect(mocks.logSystemEvent).toHaveBeenCalled());
    expect(mocks.loadStoreDailySummary).not.toHaveBeenCalled();
    expect(mocks.claimDailySummaryNotification).not.toHaveBeenCalled();
    expect(mocks.notifyOwnerNow).not.toHaveBeenCalled();
  });

  it("ไม่ส่งสรุปซ้ำเมื่ออีกคำขอจองสิทธิ์ของร้านและวันเดียวกันไปแล้ว", async () => {
    mocks.getActiveRecordToday.mockResolvedValue({
      id: "att-5",
      userId: MANAGER_ID,
      organizationId: "org-1",
      storeId: "store-1",
      employeeName: "manager@example.com",
      date: "2026-06-24",
      clockInAt: "2026-06-24T02:15:00.000Z",
      clockOutAt: null,
      status: "active",
      createdAt: "2026-06-24T02:15:00.000Z",
      updatedAt: "2026-06-24T02:15:00.000Z",
    });
    mocks.clockOut.mockResolvedValue({
      data: {
        id: "att-5",
        userId: MANAGER_ID,
        organizationId: "org-1",
        storeId: "store-1",
        employeeName: "manager@example.com",
        date: "2026-06-24",
        clockInAt: "2026-06-24T02:15:00.000Z",
        clockOutAt: "2026-06-24T08:00:00.000Z",
        status: "completed",
        createdAt: "2026-06-24T02:15:00.000Z",
        updatedAt: "2026-06-24T08:00:00.000Z",
      },
      error: null,
    });
    mocks.loadStoreDailySummary.mockResolvedValue({
      storeId: "store-1",
      storeName: "",
      orderCount: 2,
      revenue: 500,
      avgOrderValue: 250,
      posOrderCount: 2,
      qrOrderCount: 0,
      deliveryOrderCount: 0,
      voidedCount: 0,
      paymentMethods: [],
      topProducts: [],
    });
    mocks.claimDailySummaryNotification.mockResolvedValue(false);
    const { clockOutAction } = await import("@/app/(dashboard)/attendance/actions");

    const result = await clockOutAction(fd({}));

    expect(result.error).toBeNull();
    await vi.waitFor(() => expect(mocks.claimDailySummaryNotification).toHaveBeenCalled());
    expect(mocks.notifyOwnerNow).not.toHaveBeenCalled();
    expect(mocks.completeDailySummaryNotification).not.toHaveBeenCalled();
  });

  it("ไม่ส่งสรุปยอดเมื่อวันนั้นยังไม่มีออเดอร์เลย", async () => {
    mocks.getActiveRecordToday.mockResolvedValue({
      id: "att-2",
      userId: MANAGER_ID,
      organizationId: "org-1",
      storeId: "store-1",
      employeeName: "manager@example.com",
      date: "2026-06-21",
      clockInAt: "2026-06-21T02:15:00.000Z",
      clockOutAt: null,
      status: "active",
      createdAt: "2026-06-21T02:15:00.000Z",
      updatedAt: "2026-06-21T02:15:00.000Z",
    });
    mocks.clockOut.mockResolvedValue({
      data: {
        id: "att-2",
        userId: MANAGER_ID,
        organizationId: "org-1",
        storeId: "store-1",
        employeeName: "manager@example.com",
        date: "2026-06-21",
        clockInAt: "2026-06-21T02:15:00.000Z",
        clockOutAt: "2026-06-21T11:05:00.000Z",
        status: "completed",
        createdAt: "2026-06-21T02:15:00.000Z",
        updatedAt: "2026-06-21T11:05:00.000Z",
      },
      error: null,
    });
    mocks.loadStoreDailySummary.mockResolvedValue(null);
    mocks.countOpenShiftsInStore.mockResolvedValue(0);
    const { clockOutAction } = await import("@/app/(dashboard)/attendance/actions");

    const result = await clockOutAction(fd({}));

    expect(result.error).toBeNull();
    await vi.waitFor(() => expect(mocks.loadStoreDailySummary).toHaveBeenCalled());
    expect(mocks.notifyOwnerNow).not.toHaveBeenCalled();
  });

  it("rejects employee leave for a user outside the current store before inserting payroll adjustment", async () => {
    const { addEmployeeLeaveAction } = await import("@/app/(dashboard)/attendance/actions");

    const result = await addEmployeeLeaveAction(fd({
      userId: OTHER_USER_ID,
      employeeName: "Injected Name",
      date: "2026-06-17",
    }));

    expect(result.error).toBe("ไม่พบพนักงานในร้านนี้");
    expect(mocks.addPayrollAdjustment).not.toHaveBeenCalled();
  });

  it("uses the server-side member email for employee leave instead of hidden employeeName", async () => {
    const { addEmployeeLeaveAction } = await import("@/app/(dashboard)/attendance/actions");

    const result = await addEmployeeLeaveAction(fd({
      userId: USER_ID,
      employeeName: "Injected Name",
      date: "2026-06-17",
      note: "ลาพักร้อน",
    }));

    expect(result.error).toBeNull();
    expect(mocks.addPayrollAdjustment).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        employeeName: "staff@example.com",
        date: "2026-06-17",
        type: "leave",
        amount: 0,
      }),
    );
  });

  it("เพิ่มย้อนหลังวันที่มีแถวลืมกดออกงาน → แก้แถวเดิม ไม่สร้างแถวซ้อน", async () => {
    mocks.findOpenRecordForDay.mockResolvedValue({ id: "att-open", storeId: "store-2", note: null });
    mocks.adjustAttendanceRecord.mockResolvedValue({ data: {}, error: null });
    const { addManualAttendanceAction } = await import("@/app/(dashboard)/attendance/actions");
    const result = await addManualAttendanceAction(fd({
      userId: USER_ID,
      date: "2026-06-17",
      clockInAt: "2026-06-17T09:00",
      clockOutAt: "2026-06-17T18:00",
    }));
    expect(result.error).toBeNull();
    // แถวอยู่สาขาอื่น → แก้ที่สาขาของแถวนั้น
    expect(mocks.adjustAttendanceRecord).toHaveBeenCalledWith("att-open", "store-2", expect.objectContaining({ clockOutAt: expect.any(String) }));
    expect(mocks.addManualAttendance).not.toHaveBeenCalled();
  });

  it("uses the server-side member email for manual attendance instead of hidden employeeName", async () => {
    const { addManualAttendanceAction } = await import("@/app/(dashboard)/attendance/actions");

    const result = await addManualAttendanceAction(fd({
      userId: USER_ID,
      employeeName: "Injected Name",
      date: "2026-06-17",
      clockInAt: "2026-06-17T09:00",
      clockOutAt: "2026-06-17T18:00",
    }));

    expect(result.error).toBeNull();
    expect(mocks.addManualAttendance).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        employeeName: "staff@example.com",
      }),
    );
  });

  it("เรียกปิดรายการค้างด้วยวันที่ตามเวลาร้าน ก่อนเช็คว่ากดเข้างานซ้ำไหม", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-20T02:15:00.000Z")); // 09:15 ตามเวลาไทย
    mocks.abandonStaleActiveRecords.mockResolvedValue({ count: 1, error: null });
    mocks.clockIn.mockResolvedValue({
      data: {
        id: "att-9",
        userId: MANAGER_ID,
        organizationId: "org-1",
        storeId: "store-1",
        employeeName: "manager@example.com",
        date: "2026-06-20",
        clockInAt: "2026-06-20T02:15:00.000Z",
        clockOutAt: null,
        status: "active",
        createdAt: "2026-06-20T02:15:00.000Z",
        updatedAt: "2026-06-20T02:15:00.000Z",
      },
      error: null,
    });
    const { clockInAction } = await import("@/app/(dashboard)/attendance/actions");

    try {
      const result = await clockInAction(fd({}));

      expect(result.error).toBeNull();
      expect(mocks.abandonStaleActiveRecords).toHaveBeenCalledWith(MANAGER_ID, "org-1", "2026-06-20");
      // ต้องบันทึกไว้ว่าปิดให้กี่รายการ ไม่งั้นพนักงานงงว่าวันเก่าหายไปไหน
      expect(mocks.logSystemEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          source: "attendance.clock",
          action: "abandonStaleRecords",
          context: expect.objectContaining({ abandoned: 1, userId: MANAGER_ID }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("ไม่มีรายการค้าง = ไม่ต้องบันทึก log อะไร", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-20T02:15:00.000Z"));
    mocks.abandonStaleActiveRecords.mockResolvedValue({ count: 0, error: null });
    const { clockInAction } = await import("@/app/(dashboard)/attendance/actions");

    try {
      await clockInAction(fd({}));

      expect(mocks.abandonStaleActiveRecords).toHaveBeenCalledTimes(1);
      expect(mocks.logSystemEvent).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: "abandonStaleRecords" }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("ปิดแถวเก่าไม่สำเร็จ ต้องไม่กันคนเข้างาน แต่ต้องบันทึกไว้ไม่ให้พังเงียบ", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-20T02:15:00.000Z"));
    // เคสจริง: migration ยังไม่ขึ้น constraint เดิมจึงปฏิเสธค่า abandoned
    mocks.abandonStaleActiveRecords.mockResolvedValue({
      count: 0,
      error: { userMessage: "อัปเดตไม่สำเร็จ" },
    });
    const { clockInAction } = await import("@/app/(dashboard)/attendance/actions");

    try {
      const result = await clockInAction(fd({}));

      expect(result.error).toBeNull();
      expect(mocks.clockIn).toHaveBeenCalledTimes(1);
      expect(mocks.logSystemEvent).toHaveBeenCalledWith(
        expect.objectContaining({ level: "error", action: "abandonStaleRecordsFailed" }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("กดเข้างานซ้ำในวันเดียวกันยังถูกปฏิเสธเหมือนเดิม", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-20T02:15:00.000Z"));
    mocks.getActiveRecordToday.mockResolvedValue({ id: "att-today", status: "active" });
    const { clockInAction } = await import("@/app/(dashboard)/attendance/actions");

    try {
      const result = await clockInAction(fd({}));

      expect(result.error).toBe("คุณได้ลงชื่อเข้างานแล้ว");
      expect(mocks.clockIn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  describe("แจ้งผลคำขอลงเวลาย้อนหลังถึงพนักงาน", () => {
    const REQUEST_ID = "44444444-4444-4444-8444-444444444444";
    beforeEach(() => {
      mocks.decideBackdateRequest.mockResolvedValue({
        data: { id: REQUEST_ID, storeId: "store-1", userId: USER_ID, employeeName: "staff", date: "2026-12-20" },
        error: null,
      });
      mocks.pushPayrollNotification.mockResolvedValue({ sent: 1, devices: 1 });
    });

    it("อนุมัติ → แจ้งเฉพาะเจ้าของคำขอ", async () => {
      const { decideBackdateRequestAction } = await import("@/app/(dashboard)/attendance/actions");
      expect(await decideBackdateRequestAction(REQUEST_ID, "approve")).toEqual({ error: null });
      expect(mocks.pushPayrollNotification).toHaveBeenCalledTimes(1);
      expect(mocks.pushPayrollNotification).toHaveBeenCalledWith({
        organizationId: "org-1",
        storeId: "store-1",
        userIds: [USER_ID],
        kind: "backdate_approved",
        dedupeKey: REQUEST_ID,
        title: "อนุมัติคำขอลงเวลาย้อนหลังแล้ว",
        message: "วันที่ 2026-12-20",
      });
    });

    it("ปฏิเสธ → แจ้งพร้อมเหตุผล", async () => {
      const { decideBackdateRequestAction } = await import("@/app/(dashboard)/attendance/actions");
      await decideBackdateRequestAction(REQUEST_ID, "reject", " เวลาไม่ตรง ");
      expect(mocks.pushPayrollNotification).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "backdate_rejected", userIds: [USER_ID], message: "วันที่ 2026-12-20 · เวลาไม่ตรง" }),
      );
    });

    it("พนักงานยกเลิกเอง / จัดการคำขอตัวเอง / ทำรายการไม่สำเร็จ → ไม่แจ้ง", async () => {
      const { decideBackdateRequestAction } = await import("@/app/(dashboard)/attendance/actions");
      await decideBackdateRequestAction(REQUEST_ID, "cancel");
      mocks.getCurrentUser.mockResolvedValue({ id: USER_ID, email: "staff@example.com" });
      await decideBackdateRequestAction(REQUEST_ID, "reject");
      mocks.decideBackdateRequest.mockResolvedValue({ data: null, error: "คำขอนี้ถูกดำเนินการไปแล้ว" });
      expect(await decideBackdateRequestAction(REQUEST_ID, "approve")).toEqual({ error: "คำขอนี้ถูกดำเนินการไปแล้ว" });
      expect(mocks.pushPayrollNotification).not.toHaveBeenCalled();
    });

    it("ส่งแจ้งเตือนล้ม → การอนุมัติยังสำเร็จ", async () => {
      mocks.pushPayrollNotification.mockRejectedValue(new Error("fcm down"));
      const { decideBackdateRequestAction } = await import("@/app/(dashboard)/attendance/actions");
      expect(await decideBackdateRequestAction(REQUEST_ID, "approve")).toEqual({ error: null });
    });
  });
});
