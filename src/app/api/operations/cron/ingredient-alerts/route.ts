// เรียกโดย Supabase pg_cron (ทุก 1 นาที แต่ยิงมาเฉพาะเมื่อมีร้านที่ต้องตรวจหรือมีข้อความค้างส่ง)
// ฐานข้อมูลตัดสินและจองกันซ้ำ (ingredient_notice_take) · ที่นี่แต่งข้อความ ส่ง แล้วรายงานผล
// ใช้กุญแจ Vault ตัวเดียวกับสรุปปิดร้าน (closing_summary_cron_key) — ไม่มี env ใหม่ที่ Vercel
import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { stockNoticeText } from "@/modules/inventory/restock-message";
import { finishStockNotice, takeStockNotices } from "@/modules/inventory/restock-repository";
import type { StockNotice } from "@/modules/inventory/restock-types";
import { notifyOwnerNow } from "@/modules/notifications/dispatcher";
import { logActionError, logSystemEvent } from "@/modules/system/event-log";

export const dynamic = "force-dynamic";

const SOURCE = "cron.ingredient-alerts";

async function send(notice: StockNotice): Promise<boolean> {
  const text = stockNoticeText(notice);
  const ok = await notifyOwnerNow({
    type: "ingredient_stock",
    organizationId: notice.organizationId,
    storeId: notice.storeId,
    title: text.title,
    message: text.message,
    isRetry: notice.attempt > 1,
    metadata: { event: notice.kind, items: text.items, count: notice.payload.items.length, summaryDate: notice.summaryDate },
  });
  const finished = await finishStockNotice(notice.id, ok);
  await logSystemEvent({
    level: ok && !finished.error ? "info" : "warn",
    source: SOURCE,
    action: notice.kind === "summary" ? "sendSummary" : "sendAlert",
    message: finished.error
      ? `บันทึกผลส่งไม่สำเร็จ อาจส่งซ้ำ: ${finished.error}`
      : ok
        ? `แจ้งเจ้าของ/แอดมิน: ${text.title}`
        : `ส่งไม่สำเร็จ ครั้งที่ ${notice.attempt}`,
    organizationId: notice.organizationId,
    storeId: notice.storeId,
    context: { noticeId: notice.id, items: notice.payload.items.length, attempt: notice.attempt },
  });
  return ok;
}

export async function POST(req: Request): Promise<Response> {
  const key = req.headers.get("x-closing-summary-key") ?? "";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- RPC ยังไม่อยู่ใน database.types
  const db: any = await createSupabaseServiceClient();
  const { data: valid, error } = key ? await db.rpc("verify_closing_summary_cron_key", { p_key: key }) : { data: false, error: null };
  if (error || valid !== true) {
    void logSystemEvent({
      level: "warn",
      source: SOURCE,
      action: "authorize",
      message: error ? "ตรวจกุญแจ cron ไม่สำเร็จ" : "ปฏิเสธการเรียก cron เตือนวัตถุดิบ: กุญแจไม่ถูกต้อง",
    });
    return Response.json({ ok: false }, { status: 401 });
  }

  try {
    const taken = await takeStockNotices();
    if (taken.error !== null) {
      await logSystemEvent({ level: "error", source: SOURCE, action: "take", message: taken.error });
      return Response.json({ ok: false }, { status: 500 });
    }
    for (const failure of taken.data.errors) {
      await logSystemEvent({ level: "error", source: SOURCE, action: failure.job, message: failure.error, storeId: failure.storeId });
    }
    // ข้อความหนึ่งพังไม่ลากข้อความอื่น: ที่ไม่ได้รายงานผลจะถูกหยิบใหม่เองหลัง 2 นาที
    const results = await Promise.allSettled(taken.data.notices.map(send));
    const sent = results.filter((result) => result.status === "fulfilled" && result.value).length;
    for (const result of results) if (result.status === "rejected") logActionError({ source: SOURCE, action: "send", error: result.reason });
    return Response.json({ ok: true, taken: results.length, sent, failed: results.length - sent });
  } catch (err) {
    logActionError({ source: SOURCE, action: "run", error: err });
    return Response.json({ ok: false }, { status: 500 });
  }
}
