import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { notifyOwnerNow } from "@/modules/notifications/dispatcher";
import { logSystemEvent } from "@/modules/system/event-log";

const CLOSED = ["CANCELLED", "EXPIRED", "FAILED"];

/**
 * เงินเข้า Beam หลัง QR ของบิล POS ถูกยกเลิก/หมดอายุ — แจ้งร้านให้คืนเงิน
 * เฉพาะรายการหน้าร้าน (ออเดอร์ออนไลน์/แพ็ก/ขอเพลง/โฆษณา มีทางจัดการของตัวเอง)
 * ผู้เรียกต้องเป็นคนที่เปลี่ยนสถานะเป็น LATE_PAID ได้จริง จึงแจ้งครั้งเดียว · ห้ามโยน error
 */
export async function notifyLateBeamPayment(gatewayPaymentId: string): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- column ใหม่ยังไม่อยู่ใน database.types
    const db: any = await createSupabaseServiceClient();
    const { data } = await db
      .from("gateway_payments")
      .select("id, status, amount, organization_id, store_id, music_request_id, online_order_id, prepaid_pass_purchase_id, ad_order_id, order_id, pos_payment_id")
      .eq("id", gatewayPaymentId)
      .maybeSingle();
    if (!data || data.status !== "LATE_PAID") return;
    if (data.music_request_id || data.online_order_id || data.prepaid_pass_purchase_id || data.ad_order_id) return;
    if (data.order_id || data.pos_payment_id) return; // เงินก้อนนี้ปิดบิลไปแล้ว ไม่ต้องคืน
    const amount = `฿${Number(data.amount).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    await notifyOwnerNow({
      type: "payment",
      organizationId: String(data.organization_id),
      storeId: String(data.store_id),
      title: `เงินเข้า Beam ทีหลัง ${amount}`,
      message: `ลูกค้าจ่าย QR เดิม ${amount} หลังบิลเปลี่ยนวิธีชำระหรือ QR หมดอายุแล้ว · ตรวจบิล ถ้ารับเงินทางอื่นไปแล้วให้คืนเงินลูกค้าในระบบ Beam · ดูรายการที่ ตั้งค่า > รับชำระเงิน`,
      metadata: { gatewayPaymentId: String(data.id), amount, latePaid: true },
    });
  } catch (e) {
    await logSystemEvent({
      level: "warn",
      source: "payments.late-paid",
      action: "notifyLateBeamPayment",
      message: `แจ้งร้านเรื่องเงินเข้าทีหลังไม่สำเร็จ: ${e instanceof Error ? e.message : String(e)}`,
      context: { gatewayPaymentId },
    }).catch(() => undefined);
  }
}

/** ถาม Beam เองแล้วพบว่ารายการที่ปิดไปแล้วมีเงินเข้า (ร้านที่ไม่ได้ตั้ง webhook) → LATE_PAID + แจ้งร้านครั้งเดียว */
export async function markLateBeamPayment(input: { storeId: string; gatewayPaymentId: string; actorUserId: string | null }): Promise<void> {
  const db = await createSupabaseServiceClient();
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("gateway_payments")
    .update({
      status: "LATE_PAID",
      verification_source: "PROVIDER_API",
      paid_at: now,
      failure_message: "เงินเข้าหลัง QR ถูกยกเลิก/หมดอายุ — ตรวจแล้วคืนเงินหรือผูกบิลเอง",
      updated_at: now,
    })
    .eq("id", input.gatewayPaymentId)
    .eq("store_id", input.storeId)
    .eq("provider_key", "beam")
    .is("order_id", null)
    .is("pos_payment_id", null)
    .in("status", CLOSED)
    .select("id, organization_id")
    .maybeSingle();
  if (error) throw new Error("บันทึกเงินที่เข้าทีหลังไม่สำเร็จ กรุณาลองใหม่");
  if (!data) return;
  await logSystemEvent({
    level: "warn",
    source: "payments.late-paid",
    action: "BEAM_LATE_PAID_VIA_LOOKUP",
    message: "เงินเข้า Beam หลังยกเลิก QR — ต้องตรวจสอบ",
    organizationId: (data as { organization_id: string }).organization_id,
    storeId: input.storeId,
    actorUserId: input.actorUserId,
    context: { gatewayPaymentId: input.gatewayPaymentId },
  });
  await notifyLateBeamPayment(input.gatewayPaymentId);
}

/** เงินเข้าทีหลังแต่ยอดไม่ตรงบิล — ใช้ปิดบิลไม่ได้ ต้องให้คนตรวจ */
export async function logLateAmountMismatch(input: { organizationId: string; storeId: string; gatewayPaymentId: string; actorUserId: string | null; expectedSatang: number; receivedSatang: number }): Promise<void> {
  await logSystemEvent({
    level: "warn",
    source: "payments.late-paid",
    action: "BEAM_LATE_AMOUNT_MISMATCH",
    message: "เงิน Beam ที่เข้าทีหลังไม่ตรงกับยอดบิล — ต้องตรวจสอบ",
    organizationId: input.organizationId,
    storeId: input.storeId,
    actorUserId: input.actorUserId,
    context: { gatewayPaymentId: input.gatewayPaymentId, expectedSatang: input.expectedSatang, receivedSatang: input.receivedSatang },
  }).catch(() => undefined);
}

/** QR ปิดไปแล้วแต่ Beam รับเงินจริง และบิลเดิมยังไม่ได้รับเงินทางอื่น → PAID เพื่อให้บิลนั้นปิดด้วยเงินก้อนนี้ */
export async function acceptClosedBeamPayment(input: { storeId: string; gatewayPaymentId: string; actorUserId: string | null }): Promise<void> {
  const db = await createSupabaseServiceClient();
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("gateway_payments")
    .update({ status: "PAID", verification_source: "PROVIDER_API", paid_at: now, failure_message: null, updated_at: now })
    .eq("id", input.gatewayPaymentId)
    .eq("store_id", input.storeId)
    .eq("provider_key", "beam")
    .is("order_id", null)
    .is("pos_payment_id", null)
    .in("status", [...CLOSED, "LATE_PAID"])
    .select("id, organization_id")
    .maybeSingle();
  if (error || !data) throw new Error("Beam รับเงินแล้ว แต่บันทึกไม่สำเร็จ กรุณากดอีกครั้ง ห้ามรับเงินทางอื่น");
  await logSystemEvent({
    level: "info",
    source: "payments.late-paid",
    action: "BEAM_CLOSED_QR_ACCEPTED",
    message: "Beam รับเงินของบิลที่ยังค้างอยู่ — ปิดบิลด้วยเงินก้อนนี้",
    organizationId: (data as { organization_id: string }).organization_id,
    storeId: input.storeId,
    actorUserId: input.actorUserId,
    context: { gatewayPaymentId: input.gatewayPaymentId },
  });
}
