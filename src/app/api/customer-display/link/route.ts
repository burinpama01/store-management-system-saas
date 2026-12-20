// GET /api/customer-display/link — จอที่จับคู่แล้ว (Bearer token ของจอ) ขอชื่อช่อง Realtime + โฆษณาล่าสุด
// จอเรียกตอนเปิดและทุก 5 นาที (รอบเดียวกับ /pos/display) · token ถูกยกเลิก = 401 จอกลับไปหน้าขอรหัส
// บิลไม่ผ่าน endpoint นี้ — เครื่องขายส่งตรงทาง Supabase Realtime (ไม่กินโควตา Vercel ต่อการแตะ)
import { NextResponse } from "next/server";
import { resolveDisplayToken } from "@/modules/customer-display-link/service";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { canUseFeature, DEFAULT_BILLING_STATE } from "@/modules/billing/types";
import { getCustomerDisplaySettings } from "@/modules/settings/repository";
import { serviceDb, withLiveStoreAds } from "@/modules/ad-self-serve/server";
import { logSystemEvent } from "@/modules/system/event-log";
import { nativeDisplayAds } from "@/modules/customer-display-link/native-ads";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  try {
    const link = await resolveDisplayToken(token);
    if (!link) return NextResponse.json({ error: "unpaired" }, { status: 401, headers: NO_STORE });
    const billing = (await getOrganizationBillingState(link.organizationId)) ?? DEFAULT_BILLING_STATE;
    if (!canUseFeature(billing, "customerDisplay")) {
      return NextResponse.json({ error: "feature_locked" }, { status: 403, headers: NO_STORE });
    }
    // จอไม่มี session ผู้ใช้ → อ่านผ่าน service client (เหมือนหน้าลงโฆษณาสาธารณะ) ไม่งั้น RLS ตัดจนไม่มีโฆษณา
    const res = await getCustomerDisplaySettings(link.storeId, link.organizationId, await serviceDb());
    // อ่านโฆษณาไม่ได้ = ส่ง settings: undefined → จอใช้โฆษณาเดิมต่อ (ไม่ทำให้จอว่าง)
    const settings = res.error ? undefined : await withLiveStoreAds(res.data, link.storeId, link.organizationId);
    return NextResponse.json(
      {
        topic: link.topic,
        storeName: link.storeName,
        supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
        publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        settings,
        // แอป POS โหมด "ใช้เครื่องนี้เป็นจอลูกค้า" ใช้โฆษณาแบบเดียวกับจอที่สองในแอป (https เท่านั้น)
        ...(settings === undefined ? {} : { ads: nativeDisplayAds(settings, new URL(request.url).origin) }),
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    void logSystemEvent({
      level: "error",
      source: "customer-display.link",
      action: "link.get",
      message: error instanceof Error ? error.message : "link failed",
    });
    return NextResponse.json({ error: "load_failed" }, { status: 500, headers: NO_STORE });
  }
}
