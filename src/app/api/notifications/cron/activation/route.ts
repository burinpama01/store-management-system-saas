// Cron: งานประจำวันของผู้เช่า — วันละครั้ง (Asia/Bangkok)
//   1) activation nudges (F5/Task 12) — ต่อ store/step
//   2) เฝ้าดูวันหมดอายุแพ็กเกจ แล้วเตือนร้าน
//   3) ล้าง log เก่า
//   4) อีเมลสรุปยอดรายวันถึงเจ้าของ — เฉพาะองค์กรที่มีออเดอร์เมื่อวาน
//   5) รายงานสรุปรายวันถึงผู้ดูแลแพลตฟอร์ม (ผู้ใช้ใหม่ / ล่าสุด / ที่ยังแอคทีฟ + แพ็กเกจที่ต้องตาม)
// รวมทุกงานไว้ในรูทเดียวเพราะบัญชี Vercel เป็น Hobby ซึ่งมี cron ได้แค่ 2 ตัว
// (อีกตัวคือ /api/connect/cron/reconcile) — เพิ่มตัวที่สามจะทำให้ deploy ล้ม
// เรียกโดย Vercel Cron (Authorization: Bearer $CRON_SECRET เมื่อมี env CRON_SECRET)
// กติกาตามแผน: opt-out/respect notification settings, query readiness ซ้ำก่อนส่ง,
// หยุดเมื่อมี first paid order, idempotency store+step+date (atomic claim)
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { parseSetupProfileOrNull } from "@/modules/onboarding/setup-profile";
import { bangkokDateIso, pickActivationNudge } from "@/modules/onboarding/nudges";
import { hasQrPayment } from "@/modules/onboarding/repository";
import { getStepCopy } from "@/modules/onboarding/step-copy";
import type { Database } from "@/server/integrations/supabase/database.types";
import { notifyOwnerNow } from "@/modules/notifications/dispatcher";
import { runSubscriptionWatch } from "@/modules/billing/subscription-watch-runner";
import { runDailySummaryEmails } from "@/modules/reports/daily-summary-runner";
import { runPlatformDailyReport } from "@/modules/system/platform-daily-report-runner";
import { logActionError, logSystemEvent, purgeOldSystemEventLogs } from "@/modules/system/event-log";
import { loadAllRows } from "@/modules/reports/pagination";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    void logSystemEvent({
      level: "warn",
      source: "cron.daily",
      action: "auth",
      message: secret ? "ปฏิเสธการเรียก cron: ไม่มีสิทธิ์" : "ปฏิเสธการเรียก cron: ยังไม่ได้ตั้ง CRON_SECRET",
    });
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  }

  const supabase = await createSupabaseServiceClient();
  const now = new Date();
  const today = bangkokDateIso(now);

  let stores: Array<{ id: string; organization_id: string; name: string; address: string | null; phone: string | null; setup_profile: unknown }>;
  try {
    stores = await loadAllRows((from, to) =>
      supabase
        .from("stores")
        .select("id, organization_id, name, address, phone, setup_profile")
        .eq("is_active", true)
        .order("id", { ascending: true })
        .range(from, to),
    );
  } catch (error) {
    logActionError({ source: "cron.daily", action: "listStores", error });
    return new Response(JSON.stringify({ error: "โหลดรายการร้านไม่สำเร็จ" }), { status: 500, headers: { "content-type": "application/json" } });
  }

  // opt-out: ร้านที่ปิดแจ้งเตือน activation_nudge ครบทุกช่องทาง (Notification Matrix)
  // โหลดครั้งเดียวทั้งระบบแทนการยิงรายร้าน — ไม่มีแถว = ยังไม่เคยตั้งค่า = เปิดอยู่ (DB default true)
  const optedOutStoreIds = new Set<string>();
  try {
    const settingRows = await loadAllRows((from, to) =>
      supabase
        .from("notification_settings")
        .select("store_id, enabled")
        .eq(
          "notification_type",
          "activation_nudge" as Database["public"]["Tables"]["notification_settings"]["Row"]["notification_type"],
        )
        .order("store_id", { ascending: true })
        .range(from, to),
    );
    const byStore = new Map<string, boolean>();
    for (const row of settingRows) {
      byStore.set(row.store_id, (byStore.get(row.store_id) ?? false) || row.enabled);
    }
    for (const [storeId, anyEnabled] of byStore) if (!anyEnabled) optedOutStoreIds.add(storeId);
  } catch (error) {
    // โหลดการตั้งค่าไม่ได้ = ถือว่าไม่มีใคร opt-out ไม่ได้แปลว่าห้ามส่ง
    logActionError({ source: "cron.daily", action: "loadNudgeOptOut", error });
  }

  const claimed: Array<{ storeId: string; step: string; sent: boolean }> = [];
  const skipped: Array<{ storeId: string; reason: string }> = [];

  for (const store of stores) {
    const countRows = async (table: "products" | "tables" | "printers" | "customers" | "orders", extra?: Record<string, string>) => {
      let q = supabase.from(table).select("id", { count: "exact", head: true }).eq("store_id", store.id).eq("organization_id", store.organization_id);
      if (extra) for (const [k, v] of Object.entries(extra)) q = q.eq(k, v);
      const res = await q;
      return res.error ? 0 : res.count ?? 0;
    };
    const [products, tables, printers, members, paidOrders] = await Promise.all([
      countRows("products"),
      countRows("tables"),
      countRows("printers"),
      countRows("customers"),
      countRows("orders", { status: "paid" }),
    ]);

    // ถามเฉพาะร้านที่ยังไม่เคยขาย (ร้านอื่นไม่ถูกเตือนอยู่แล้ว) · อ่านไม่ได้ = ไม่เตือนเรื่องพร้อมเพย์ผิด ๆ
    const qrPaymentReady =
      paidOrders > 0 || (await hasQrPayment(supabase, store.id, store.organization_id).catch(() => true));

    // activation_nudge_log is intentionally NOT typed in database.types — including it
    // collapses supabase-js generics repo-wide (TS instantiation budget, see log 2026-08-28).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nudgeLogTable = supabase.from("activation_nudge_log") as any;
    const nudgedTodayRes = await nudgeLogTable
      .select("step")
      .eq("store_id", store.id)
      .eq("nudged_on", today);
    const nudgedStepsToday = ((nudgedTodayRes.data ?? []) as Array<{ step: string }>).map((row) => row.step);

    const setupProfile = parseSetupProfileOrNull(store.setup_profile);
    const nudge = pickActivationNudge({
      storeId: store.id,
      readiness: {
        profileComplete: Boolean(store.name?.trim() && store.address?.trim() && store.phone?.trim()),
        products,
        tables,
        printers,
        members,
        paidOrders,
        qrPaymentReady,
      },
      profile: setupProfile,
      nudgedStepsToday,
      optedOut: optedOutStoreIds.has(store.id),
      now,
    });
    if (!nudge) {
      skipped.push({ storeId: store.id, reason: "not_needed_or_already_nudged" });
      continue;
    }

    const claim = await nudgeLogTable
      .insert({ store_id: store.id, step: nudge.step, nudged_on: today })
      .select("id");
    if (claim.error || !claim.data || (claim.data as Array<{ id: string }>).length === 0) {
      // 23505 = ชน unique (store_id, step, nudged_on) — แปลว่ามีรอบอื่นเคลมไปแล้ว ไม่ใช่ความผิดพลาด
      const duplicate = (claim.error as { code?: string } | null)?.code === "23505";
      skipped.push({
        storeId: store.id,
        reason: claim.error && !duplicate ? `claim_error:${claim.error.message}` : "already_claimed",
      });
      continue;
    }

    const copy = getStepCopy(nudge.step, setupProfile?.businessMode ?? null);
    notifyOwnerNow({
      type: "activation_nudge",
      destination: "owner",
      title: copy.title,
      message: `${copy.nudge} (ร้าน: ${store.name})`,
      organizationId: store.organization_id,
      storeId: store.id,
      metadata: { step: nudge.step, requestId: nudge.idempotencyKey },
    });
    claimed.push({ storeId: store.id, step: nudge.step, sent: true });
  }

  // งานที่ 2: เฝ้าดูวันหมดอายุแพ็กเกจ — แยกเป็นอิสระ ถ้าพังต้องไม่ทำให้ nudge ที่ส่งไปแล้วเสียเปล่า
  let subscriptionWatch: Awaited<ReturnType<typeof runSubscriptionWatch>> | null = null;
  try {
    subscriptionWatch = await runSubscriptionWatch(now);
  } catch (error) {
    logActionError({ source: "cron.daily", action: "runSubscriptionWatch", error });
  }

  // งานที่ 3: ล้างบันทึกระบบที่เก่ากว่า 30 วัน ไม่ให้ตารางโตไม่หยุด
  const purgedLogs = await purgeOldSystemEventLogs(30);

  // งานที่ 4: อีเมลสรุปยอดรายวันถึงเจ้าของ — ส่งเฉพาะองค์กรที่มีออเดอร์เมื่อวาน
  let dailySummary: Awaited<ReturnType<typeof runDailySummaryEmails>> | null = null;
  try {
    dailySummary = await runDailySummaryEmails(now);
  } catch (error) {
    logActionError({ source: "cron.daily", action: "runDailySummaryEmails", error });
  }

  // งานที่ 5: รายงานรวมถึงผู้ดูแลแพลตฟอร์ม — ต่อท้ายด้วยส่วนแพ็กเกจจากงานที่ 2
  let platformReport: Awaited<ReturnType<typeof runPlatformDailyReport>> | null = null;
  try {
    platformReport = await runPlatformDailyReport(now, subscriptionWatch?.adminDigest ?? null);
  } catch (error) {
    logActionError({ source: "cron.daily", action: "runPlatformDailyReport", error });
  }

  void logSystemEvent({
    level: "info",
    source: "cron.daily",
    action: "GET",
    message: `งานประจำวันเสร็จ · nudge ${claimed.length} ร้าน · เตือนแพ็กเกจ ${subscriptionWatch?.alerted ?? 0} ร้าน · อีเมลสรุป ${dailySummary?.sent ?? 0} องค์กร`,
    context: { day: today, subscriptionWatch, purgedLogs, dailySummary, platformReport },
  });

  return new Response(
    JSON.stringify({
      ok: true,
      day: today,
      claimedCount: claimed.length,
      skippedCount: skipped.length,
      claimed,
      skipped,
      subscriptionWatch,
      purgedLogs,
      dailySummary,
      platformReport,
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}
