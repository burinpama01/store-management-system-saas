import { createSupabaseServerClient } from "@/server/integrations/supabase/server";
import { addCalendarDays, normalizeDayStartHour, storeBusinessDate, storeDayRange, storeDayStartUtc } from "@/shared/utils/datetime";
import { getDeliveryGpReport } from "@/modules/delivery-apps/repository";
import type {
  SalesSummary,
  PaymentMethodSummary,
  TopProduct,
  DailySales,
  ReportData,
  DashboardData,
  BranchSalesSummary,
} from "./types";

type DashboardOrderRow = {
  id: string;
  total: number | string | null;
  qr_order_source: boolean | null;
  order_number: string | null;
  table_bill_key?: string | null;
  paid_at?: string | null;
};

/** บิลรวมโต๊ะในชุดออเดอร์ที่จ่ายแล้ว (นับอยู่ในยอด QR อยู่แล้ว — ใช้ระบุ ไม่ใช่แยกช่องทาง) */
function withTableBills(summary: SalesSummary, rows: DashboardOrderRow[]): SalesSummary {
  const bills = rows.filter((row) => Boolean(row.table_bill_key));
  return {
    ...summary,
    tableBillCount: bills.length,
    tableBillRevenue: round2(bills.reduce((sum, row) => sum + toNumber(row.total), 0)),
  };
}

type ReportOrderRow = DashboardOrderRow & {
  paid_at: string | null;
};

type PaymentRow = {
  method: string;
  amount: number | string | null;
};

type BranchStoreRow = {
  id: string;
  name: string;
  timezone: string | null;
  report_day_start_hour: number | null;
};

type BranchOrderRow = {
  store_id: string;
  paid_at: string;
  total: number | string | null;
  qr_order_source: boolean | null;
  order_number: string | null;
};

// PostgREST serialises .in() as a URL query param; keep batches small to stay
// well within the typical 8 KB URL limit.
const BATCH_SIZE = 200;
const QUERY_PAGE_SIZE = 1000;

type PageResult<T> = { data: T[] | null; error: unknown };

/**
 * ดึงให้ครบทุกหน้า — PostgREST ตัดที่ 1,000 แถวต่อคำขอแบบเงียบ ๆ
 * (ร้านที่มีบิลเกิน 1,000 ในช่วงรายงานเคยได้ยอดชำระ/สินค้าขายดีไม่ครบ)
 * query ต้อง order ด้วยคีย์ที่ไม่ซ้ำ เพื่อไม่ให้แถวข้าม/ซ้ำระหว่างหน้า
 */
async function fetchAllPages<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>): Promise<{ data: T[]; error: unknown }> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += QUERY_PAGE_SIZE) {
    const { data, error } = await page(offset, offset + QUERY_PAGE_SIZE - 1);
    if (error) return { data: rows, error };
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < QUERY_PAGE_SIZE) return { data: rows, error: null };
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toNumber(value: number | string | null | undefined): number {
  return Number(value ?? 0);
}

type SalesChannel = "qr" | "delivery" | "pos";

/** ช่องทางขายของออเดอร์: QR (qr_order_source) / เดลิเวอรี (เลขบิล JDC-) / POS */
function orderChannel(row: { qr_order_source: boolean | null; order_number: string | null }): SalesChannel {
  if (row.qr_order_source === true) return "qr";
  if (row.order_number?.startsWith("JDC-")) return "delivery";
  return "pos";
}

function summarizeSales(
  rows: DashboardOrderRow[],
  dateFrom: string,
  dateTo: string,
): SalesSummary {
  const revenue = round2(rows.reduce((sum, row) => sum + toNumber(row.total), 0));
  const orderCount = rows.length;

  const counts: Record<SalesChannel, number> = { qr: 0, delivery: 0, pos: 0 };
  const revenues: Record<SalesChannel, number> = { qr: 0, delivery: 0, pos: 0 };
  for (const row of rows) {
    const channel = orderChannel(row);
    counts[channel] += 1;
    revenues[channel] = round2(revenues[channel] + toNumber(row.total));
  }

  return {
    dateFrom,
    dateTo,
    orderCount,
    revenue,
    avgOrderValue: orderCount > 0 ? round2(revenue / orderCount) : 0,
    qrOrderCount: counts.qr,
    posOrderCount: counts.pos,
    deliveryOrderCount: counts.delivery,
    qrRevenue: revenues.qr,
    posRevenue: revenues.pos,
    deliveryRevenue: revenues.delivery,
    tableBillCount: 0,
    tableBillRevenue: 0,
  };
}

/** ยอดรายวันตามวันของร้าน — เทียบกับเวลาเริ่มวันที่คำนวณไว้ครั้งเดียว ไม่แปลงเขตเวลาทีละบิล */
function groupDailySales(
  rows: ReportOrderRow[],
  dateFrom: string,
  dateTo: string,
  timeZone: string,
  dayStartHour: number,
): DailySales[] {
  const paid = rows
    .map((row) => ({ at: Date.parse(row.paid_at ?? ""), total: toNumber(row.total) }))
    .filter((row) => !Number.isNaN(row.at))
    .sort((a, b) => a.at - b.at);
  if (paid.length === 0) return [];
  // เริ่มที่วันของบิลแรก — ช่วงวันที่ยาวมากไม่ต้องวนวันว่าง; วันที่ไม่มีบิลไม่อยู่ในผลลัพธ์
  const firstDate = storeBusinessDate(timeZone, new Date(paid[0].at), dayStartHour);
  const days: DailySales[] = [];
  let index = 0;
  for (let date = firstDate > dateFrom ? firstDate : dateFrom; date <= dateTo && index < paid.length; date = addCalendarDays(date, 1)) {
    const dayEnd = Date.parse(storeDayStartUtc(addCalendarDays(date, 1), timeZone, dayStartHour));
    let orderCount = 0;
    let revenue = 0;
    for (; index < paid.length && paid[index].at < dayEnd; index += 1) {
      orderCount += 1;
      revenue = round2(revenue + paid[index].total);
    }
    if (orderCount > 0) days.push({ date, orderCount, revenue });
  }
  return days;
}

function aggregateTopProducts(
  items: { product_id: string; product_name: string; quantity: number; total_price: number }[],
  limit: number,
): TopProduct[] {
  const map = new Map<string, TopProduct>();
  for (const item of items) {
    const existing = map.get(item.product_id);
    if (existing) {
      existing.quantitySold += item.quantity;
      existing.revenue = round2(existing.revenue + item.total_price);
    } else {
      map.set(item.product_id, {
        productId: item.product_id,
        productName: item.product_name,
        quantitySold: item.quantity,
        revenue: item.total_price,
      });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit);
}

function aggregatePaymentMethods(payments: PaymentRow[]): PaymentMethodSummary[] {
  const methodMap = new Map<string, PaymentMethodSummary>();
  for (const p of payments) {
    const amount = toNumber(p.amount);
    const existing = methodMap.get(p.method);
    if (existing) {
      existing.count += 1;
      existing.totalAmount = round2(existing.totalAmount + amount);
    } else {
      methodMap.set(p.method, { method: p.method, count: 1, totalAmount: round2(amount) });
    }
  }
  return Array.from(methodMap.values()).sort((a, b) => b.totalAmount - a.totalAmount);
}

async function fetchPaymentsInBatches(
  orderIds: string[],
  storeId: string,
): Promise<PaymentRow[]> {
  const supabase = await createSupabaseServerClient();
  const chunks: string[][] = [];
  for (let i = 0; i < orderIds.length; i += BATCH_SIZE) {
    chunks.push(orderIds.slice(i, i + BATCH_SIZE));
  }
  const batches = await Promise.all(
    chunks.map((chunk) =>
      supabase
        .from("payments")
        .select("method, amount, orders!inner(store_id)")
        .in("order_id", chunk)
        .eq("orders.store_id", storeId)
        .eq("status", "completed"),
    ),
  );
  if (batches.some((r) => r.error)) {
    throw new Error("Unable to load report payment methods");
  }
  return batches.flatMap((r) => r.data ?? []) as PaymentRow[];
}

async function fetchOrderItemsInBatches(
  orderIds: string[],
  storeId: string,
): Promise<{ product_id: string; product_name: string; quantity: number; total_price: number }[]> {
  const supabase = await createSupabaseServerClient();
  const chunks: string[][] = [];
  for (let i = 0; i < orderIds.length; i += BATCH_SIZE) {
    chunks.push(orderIds.slice(i, i + BATCH_SIZE));
  }
  const batches = await Promise.all(
    chunks.map((chunk) =>
      fetchAllPages((from, to) =>
        supabase
          .from("order_items")
          .select("product_id, product_name, quantity, total_price, orders!inner(store_id)")
          .in("order_id", chunk)
          .eq("orders.store_id", storeId)
          // รายการที่ยกเลิก (void) ไม่ใช่ยอดขาย — ห้ามนับเป็นสินค้าขายดี
          .eq("voided", false)
          .order("id")
          .range(from, to),
      ),
    ),
  );
  if (batches.some((r) => r.error)) {
    throw new Error("Unable to load report order items");
  }
  return batches.flatMap((r) => r.data ?? []);
}

async function fetchBranchStoresInPages(organizationId: string): Promise<BranchStoreRow[]> {
  const supabase = await createSupabaseServerClient();
  const stores: BranchStoreRow[] = [];
  for (let offset = 0; ; offset += QUERY_PAGE_SIZE) {
    const result = await supabase
      .from("stores")
      .select("id, name, timezone, report_day_start_hour")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .order("name")
      // คีย์ไม่ซ้ำต่อท้าย — ชื่อสาขาซ้ำกันได้ ทำให้แบ่งหน้าแล้วแถวข้าม/ซ้ำ
      .order("id")
      .range(offset, offset + QUERY_PAGE_SIZE - 1);
    if (result.error) {
      throw new Error("Unable to load branch stores");
    }
    const rows = (result.data ?? []) as BranchStoreRow[];
    stores.push(...rows);
    if (rows.length < QUERY_PAGE_SIZE) break;
  }
  return stores;
}

async function fetchBranchOrdersInBatches(
  storeIds: string[],
  organizationId: string,
  from: string,
  toExclusive: string,
): Promise<BranchOrderRow[]> {
  const supabase = await createSupabaseServerClient();
  const orders: BranchOrderRow[] = [];
  for (let index = 0; index < storeIds.length; index += BATCH_SIZE) {
    const batchStoreIds = storeIds.slice(index, index + BATCH_SIZE);
    for (let offset = 0; ; offset += QUERY_PAGE_SIZE) {
      const result = await supabase
        .from("orders")
        .select("store_id, paid_at, total, qr_order_source, order_number")
        .eq("organization_id", organizationId)
        .in("store_id", batchStoreIds)
        .eq("status", "paid")
        .gte("paid_at", from)
        .lt("paid_at", toExclusive)
        .order("id")
        .range(offset, offset + QUERY_PAGE_SIZE - 1);
      if (result.error) {
        throw new Error("Unable to load branch sales summary");
      }
      const rows = (result.data ?? []) as BranchOrderRow[];
      orders.push(...rows);
      if (rows.length < QUERY_PAGE_SIZE) break;
    }
  }
  return orders;
}

/**
 * รายงานช่วงวันที่ โดย "วัน" เริ่มตามเวลาที่ร้านเลือก — ทุกตัวเลขมาจากบิลชุดเดียวกัน
 * ไม่ใช้ RPC get_report_sales_summary/get_report_daily_sales เพราะตัดวันตาม UTC ตายตัว
 */
export async function getReportData(
  storeId: string,
  dateFrom: string,
  dateTo: string,
  timeZone: string,
  dayStartHour: number,
): Promise<ReportData> {
  const supabase = await createSupabaseServerClient();
  const rangeStart = storeDayStartUtc(dateFrom, timeZone, dayStartHour);
  const rangeEnd = storeDayStartUtc(addCalendarDays(dateTo, 1), timeZone, dayStartHour);

  const orderIdsResult = await fetchAllPages((from, to) =>
    supabase
      .from("orders")
      .select("id, total, qr_order_source, order_number, paid_at, table_bill_key")
      .eq("store_id", storeId)
      .eq("status", "paid")
      .gte("paid_at", rangeStart)
      .lt("paid_at", rangeEnd)
      .order("id")
      .range(from, to),
  );

  // ตรวจ error ก่อนใช้ข้อมูล — หน้ากลางพังแล้ว data จะมีแค่บางส่วน
  if (orderIdsResult.error) {
    throw new Error("Unable to load report order ids");
  }
  const reportOrders = (orderIdsResult.data ?? []) as ReportOrderRow[];
  const orderIds = reportOrders.map((o) => o.id);

  const salesSummary = withTableBills(summarizeSales(reportOrders, dateFrom, dateTo), reportOrders);
  const dailySales = groupDailySales(reportOrders, dateFrom, dateTo, timeZone, dayStartHour);

  if (orderIds.length === 0) {
    return { salesSummary, paymentMethods: [], topProducts: [], dailySales, deliveryGp: [] };
  }

  const [allPayments, allItems, deliveryGp] = await Promise.all([
    fetchPaymentsInBatches(orderIds, storeId),
    fetchOrderItemsInBatches(orderIds, storeId),
    getDeliveryGpReport(storeId, rangeStart, rangeEnd),
  ]);

  const paymentMethods = aggregatePaymentMethods(allPayments);
  const topProducts = aggregateTopProducts(allItems, 20);

  return { salesSummary, paymentMethods, topProducts, dailySales, deliveryGp };
}

export async function getBranchReportData(
  organizationId: string,
  dateFrom: string,
  dateTo: string,
): Promise<BranchSalesSummary[]> {
  const stores = await fetchBranchStoresInPages(organizationId);
  const storeIds = stores.map((store) => store.id);
  if (storeIds.length === 0) return [];

  // แต่ละสาขาเริ่มวันใหม่ไม่เท่ากันได้ — ดึงช่วงที่กว้างที่สุดครั้งเดียว แล้วตัดตามเวลาของสาขานั้น
  const windows = new Map(
    stores.map((store) => {
      const zone = store.timezone ?? "";
      const hour = normalizeDayStartHour(store.report_day_start_hour);
      return [
        store.id,
        {
          from: Date.parse(storeDayStartUtc(dateFrom, zone, hour)),
          to: Date.parse(storeDayStartUtc(addCalendarDays(dateTo, 1), zone, hour)),
        },
      ] as const;
    }),
  );
  const bounds = Array.from(windows.values());
  const branchOrders = await fetchBranchOrdersInBatches(
    storeIds,
    organizationId,
    new Date(Math.min(...bounds.map((bound) => bound.from))).toISOString(),
    new Date(Math.max(...bounds.map((bound) => bound.to))).toISOString(),
  );

  const summaries = new Map<string, BranchSalesSummary>();
  for (const store of stores) {
    summaries.set(store.id, {
      storeId: store.id,
      storeName: store.name,
      orderCount: 0,
      revenue: 0,
      avgOrderValue: 0,
      qrOrderCount: 0,
      posOrderCount: 0,
      deliveryOrderCount: 0,
      revenueSharePercent: 0,
    });
  }

  for (const order of branchOrders) {
    const summary = summaries.get(order.store_id);
    const window = windows.get(order.store_id);
    const paidAt = Date.parse(order.paid_at);
    if (!summary || !window || paidAt < window.from || paidAt >= window.to) continue;
    summary.orderCount += 1;
    summary.revenue = round2(summary.revenue + toNumber(order.total));
    const channel = orderChannel(order);
    if (channel === "qr") {
      summary.qrOrderCount += 1;
    } else if (channel === "delivery") {
      summary.deliveryOrderCount += 1;
    } else {
      summary.posOrderCount += 1;
    }
  }

  const totalRevenue = round2(Array.from(summaries.values()).reduce((sum, summary) => sum + summary.revenue, 0));
  return Array.from(summaries.values())
    .map((summary) => ({
      ...summary,
      avgOrderValue: summary.orderCount > 0 ? round2(summary.revenue / summary.orderCount) : 0,
      revenueSharePercent: totalRevenue > 0 ? round2((summary.revenue / totalRevenue) * 100) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue || a.storeName.localeCompare(b.storeName, "th"));
}

/**
 * ภาพรวม "วันนี้" ตามเวลาร้าน (เริ่มวันตามเวลาที่ร้านเลือก) — ทุกตัวเลขมาจากบิลชุดเดียวกันจึงตรงกับกราฟรายชั่วโมงเสมอ
 * ไม่ใช้ RPC get_report_sales_summary เพราะตัดวันตาม UTC: บิล 00:00–06:59 เวลาไทยจะไปตกอยู่เมื่อวาน
 */
export async function getDashboardData(
  storeId: string,
  timeZone: string,
  dayStartHour: number,
  now = new Date(),
): Promise<DashboardData> {
  const { date: today, from: dayStart, toExclusive: dayEnd } = storeDayRange(timeZone, now, dayStartHour);
  const supabase = await createSupabaseServerClient();

  const [orderIdsResult, countResult] = await Promise.all([
    fetchAllPages((from, to) =>
      supabase
        .from("orders")
        .select("id, total, qr_order_source, order_number, table_bill_key, paid_at")
        .eq("store_id", storeId)
        .eq("status", "paid")
        .gte("paid_at", dayStart)
        .lt("paid_at", dayEnd)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("store_id", storeId)
      .in("status", ["open", "pending_payment"]),
  ]);

  if (orderIdsResult.error) {
    throw new Error("Unable to load dashboard order ids");
  }
  const dashboardOrders = (orderIdsResult.data ?? []) as DashboardOrderRow[];
  const orderIds = dashboardOrders.map((o) => o.id);
  if (countResult.error) {
    throw new Error("Unable to load dashboard pending orders");
  }
  const todaySales = withTableBills(summarizeSales(dashboardOrders, today, today), dashboardOrders);

  const pendingOrderCount = countResult.count ?? 0;

  if (orderIds.length === 0) {
    return { todaySales, pendingOrderCount, paymentMethodsToday: [], topProductsToday: [], paidOrdersToday: [] };
  }

  const [allPayments, items] = await Promise.all([
    fetchPaymentsInBatches(orderIds, storeId),
    fetchOrderItemsInBatches(orderIds, storeId),
  ]);
  const paymentMethodsToday = aggregatePaymentMethods(allPayments);
  const topProductsToday = aggregateTopProducts(items, 5);

  return { todaySales, pendingOrderCount, paymentMethodsToday, topProductsToday, paidOrdersToday: dashboardOrders };
}
