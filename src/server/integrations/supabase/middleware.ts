import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "./database.types";
import { signVerifiedUser, VERIFIED_USER_HEADER } from "@/modules/auth/verified-user-header";
import { RETURN_TO_PARAM, returnToForLoginRedirect } from "@/modules/auth/return-to";

export async function updateSession(request: NextRequest) {
  // Expose the current path to Server Components (for subscription-expiry gating).
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);
  // ห้ามเชื่อค่าที่ติดมาจากภายนอก — ใส่ใหม่ด้านล่างหลัง Supabase Auth ยืนยันแล้วเท่านั้น
  requestHeaders.delete(VERIFIED_USER_HEADER);

  let supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refresh session token — must not write any logic between createServerClient and getUser()
  const { data: { user } } = await supabase.auth.getUser();

  const isAuthRoute =
    request.nextUrl.pathname.startsWith("/login") ||
    request.nextUrl.pathname.startsWith("/reset-password") ||
    request.nextUrl.pathname.startsWith("/update-password") ||
    request.nextUrl.pathname.startsWith("/auth");
  const isPublicRoute =
    request.nextUrl.pathname === "/" ||
    request.nextUrl.pathname === "/qr" ||
    request.nextUrl.pathname.startsWith("/qr/") ||
    // QR ขอเพลงของร้าน (ลูกค้าไม่ได้ล็อกอิน) — ระวัง: "/music-requests" ของพนักงานไม่ขึ้นต้น "/music/"
    request.nextUrl.pathname.startsWith("/music/") ||
    request.nextUrl.pathname === "/member" ||
    request.nextUrl.pathname.startsWith("/member/") ||
    // ลิงก์สั้นใน SMS ภารกิจ (/m/<slug> → หน้าสมาชิกของร้าน)
    request.nextUrl.pathname.startsWith("/m/") ||
    // เว็บไซต์ของร้าน (สาธารณะ แคช ISR) — "/s/<slug>" เท่านั้น ไม่ชนกับเส้นทางอื่นที่ขึ้นต้นด้วย s
    request.nextUrl.pathname.startsWith("/s/") ||
    // ลงโฆษณาบนจอร้านผ่าน QR (ผู้ลงโฆษณาไม่ได้ล็อกอิน) — "/ads/<slug>" เท่านั้น
    request.nextUrl.pathname.startsWith("/ads/") ||
    // จอลูกค้าผ่านเครือข่าย (E3): จอไม่มีใครล็อกอิน — auth ด้วยรหัสลับจอ/token ใน handler
    // ระวัง: "/pos/display" ของแคชเชียร์ยังต้องล็อกอิน (ไม่ขึ้นต้น "/display")
    request.nextUrl.pathname === "/display" ||
    request.nextUrl.pathname === "/api/customer-display/pair/start" ||
    request.nextUrl.pathname === "/api/customer-display/pair/poll" ||
    request.nextUrl.pathname === "/api/customer-display/link" ||
    request.nextUrl.pathname === "/pricing" ||
    // หน้าอธิบายแพ็กเกจ Enterprise อ่านได้ก่อนล็อกอิน (ส่งคำขอยังต้องล็อกอิน — ตรวจใน action)
    request.nextUrl.pathname === "/enterprise" ||
    request.nextUrl.pathname === "/register" ||
    request.nextUrl.pathname === "/privacy-policy" ||
    request.nextUrl.pathname === "/terms-of-service" ||
    request.nextUrl.pathname === "/account-deletion" ||
    request.nextUrl.pathname.startsWith("/download/") ||
    request.nextUrl.pathname.startsWith("/api/mobile/pos/") || // Handler verifies Bearer independently.
    request.nextUrl.pathname === "/api/line/webhook" ||
    // ล็อกอินเครื่องร้านด้วย QR (D2b): หน้าแสดง QR + start/poll/complete ยังไม่มี session
    // (auth ด้วยรหัสลับเครื่อง/ตั๋วครั้งเดียวใน handler) — หน้า /device-login/approve บนมือถือ "ไม่" public
    request.nextUrl.pathname === "/device-login" ||
    request.nextUrl.pathname === "/api/device-login/start" ||
    request.nextUrl.pathname === "/api/device-login/poll" ||
    request.nextUrl.pathname === "/api/device-login/complete" ||
    request.nextUrl.pathname === "/api/print/hub/poll" ||
    request.nextUrl.pathname === "/api/print/hub/ack" ||
    // StoreOS Launcher บนเครื่องแคชเชียร์ส่ง log กลับมา (auth ด้วย Hub token ใน handler
    // ไม่มี session ผู้ใช้ เพราะโปรแกรมทำงานตั้งแต่ก่อนใครล็อกอินเข้าเว็บ)
    request.nextUrl.pathname === "/api/launcher/logs" ||
    // Launcher 0.5.0+ ตรวจรุ่นใหม่ตั้งแต่ก่อนมีใครล็อกอิน (ข้อมูลเดียวกับลิงก์ดาวน์โหลดที่ public อยู่แล้ว)
    request.nextUrl.pathname === "/api/launcher/latest" ||
    // Launcher อ่านรุ่นล่าสุดของ Print Hub เพื่ออัปเดต agent ให้ — เหตุผลเดียวกับด้านบน
    request.nextUrl.pathname === "/api/print/hub/agent-latest" ||
    // แอปมือถืออ่านรุ่นล่าสุดของตัวเอง (ไม่ได้อยู่บน Play Store จึงไม่มี auto-update)
    // — ข้อมูลเดียวกับลิงก์ /download/android ที่ public อยู่แล้ว
    request.nextUrl.pathname === "/api/app/android/latest" ||
    // StoreOS Connect: webhook ขาเข้าจาก JDC (auth ด้วย HMAC ใน handler ไม่ใช้ session)
    request.nextUrl.pathname.startsWith("/api/connect/v1/webhooks/") ||
    // BYO payment gateways (Beam / TrueMoney): webhook ขาเข้า — auth ด้วย HMAC/JWT
    // ต่อร้านใน handler ไม่มี session ผู้ใช้
    request.nextUrl.pathname.startsWith("/api/payments/webhooks/") ||
    // Beam webhook สำหรับ "ค่าแพ็กเกจ" ของแพลตฟอร์ม — auth ด้วย HMAC key ใน handler
    // (ไม่มี session ผู้ใช้; ต้อง public ไม่งั้น Beam โดนเด้งไป /login เหมือน PR #58)
    request.nextUrl.pathname === "/api/billing/beam/webhook" ||
    // StoreOS Connect: cron reconcile (auth ด้วย CRON_SECRET ใน handler)
    request.nextUrl.pathname.startsWith("/api/connect/cron/") ||
    // แจ้งเตือนบุฟเฟต์ใกล้หมดเวลา: cron (auth ด้วย CRON_SECRET ใน handler)
    request.nextUrl.pathname.startsWith("/api/notifications/cron/") ||
    // สรุปยอดจากเวลาปิดร้าน: Supabase pg_cron เรียก (auth ด้วยกุญแจใน Vault ตรวจใน handler)
    request.nextUrl.pathname === "/api/attendance/cron/closing-summary" ||
    request.nextUrl.pathname === "/api/operations/cron/checklist-due" ||
    request.nextUrl.pathname === "/api/operations/cron/ingredient-alerts" ||
    // เงินเดือนขั้นสูง: Supabase pg_cron เรียก (auth ด้วยกุญแจใน Vault ตรวจใน handler)
    request.nextUrl.pathname === "/api/hr/cron/payroll" ||
    // SMS ภารกิจสะสม: Supabase pg_cron เรียก (auth ด้วยกุญแจใน Vault ตรวจใน handler)
    request.nextUrl.pathname === "/api/missions/cron/sms" ||
    // ลบไฟล์โฆษณาที่หมดอายุ: Supabase pg_cron เรียก (auth ด้วยกุญแจใน Vault ตรวจใน handler)
    request.nextUrl.pathname === "/api/ads/cron/cleanup" ||
    // Public REST API (Enterprise) — auth ด้วย API key ใน handler เอง ไม่ใช้ session
    request.nextUrl.pathname.startsWith("/api/v1/") ||
    // Same-origin proxy for receipt logo/footer images. Serves only public
    // Supabase storage objects (SSRF-guarded), so it needs no session — and
    // staying public avoids any auth-redirect breaking the raster image load.
    request.nextUrl.pathname === "/api/receipt-image";

  if (!user && !isAuthRoute && !isPublicRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // จำหน้าที่ตั้งใจจะเปิด (เช่น /player/<slug> บนเครื่องใหม่) ให้ล็อกอินแล้วกลับมาที่เดิม
    url.search = "";
    const returnTo = returnToForLoginRedirect(request.nextUrl.pathname, request.nextUrl.search);
    if (returnTo) url.searchParams.set(RETURN_TO_PARAM, returnTo);
    return NextResponse.redirect(url);
  }

  // แอปมือถือ (Capacitor ตั้ง appendUserAgent) เปิดมาที่ / เสมอ — ข้ามหน้า landing:
  // ล็อกอินแล้วเข้าแอปทันที ยังไม่ล็อกอินไปหน้า login เลย (เว็บปกติยังเห็น landing เหมือนเดิม)
  const isNativeApp = (request.headers.get("user-agent") ?? "").includes("StoreOSApp");
  if (isNativeApp && request.nextUrl.pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = user ? "/app-entry" : "/login";
    return NextResponse.redirect(url);
  }

  // ส่งผลยืนยันตัวตนต่อให้โค้ดในคำขอเดียวกัน ไม่ต้องถาม Supabase Auth ซ้ำรอบสอง
  if (user) {
    const { data } = await supabase.auth.getSession();
    const signed = signVerifiedUser(user, data.session?.access_token ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY);
    if (signed) {
      requestHeaders.set(VERIFIED_USER_HEADER, signed);
      const response = NextResponse.next({ request: { headers: requestHeaders } });
      supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie));
      return response;
    }
  }

  return supabaseResponse;
}
