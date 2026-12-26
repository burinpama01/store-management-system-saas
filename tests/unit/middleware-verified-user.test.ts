import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { readVerifiedUser, signVerifiedUser, VERIFIED_USER_HEADER } from "@/modules/auth/verified-user-header";

const state = vi.hoisted(() => ({ user: null as { id: string; email?: string } | null, token: "tok", refresh: false }));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (_u: string, _k: string, opts: { cookies: { setAll: (c: unknown[], h?: unknown) => void } }) => ({
    auth: {
      getUser: async () => {
        if (state.refresh) opts.cookies.setAll([{ name: "sb-x-auth-token", value: "refreshed", options: { path: "/", httpOnly: true, maxAge: 100 } }], {});
        return { data: { user: state.user } };
      },
      getSession: async () => ({ data: { session: { access_token: state.token } } }),
    },
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: null }) };
      return q;
    },
  }),
}));

import { updateSession } from "@/server/integrations/supabase/middleware";

const forwarded = `x-middleware-request-${VERIFIED_USER_HEADER}`;
const call = (headers: Record<string, string> = {}) =>
  updateSession(new NextRequest("http://localhost/api/connect/pending", { headers: { cookie: "sb-x-auth-token=a", ...headers } }));

describe("middleware ส่งต่อตัวตนที่ยืนยันแล้ว", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://localhost";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "anon";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-secret";
    state.user = { id: "u1", email: "a@demo.local" };
    state.refresh = false;
  });

  it("ทับค่าที่คนนอกส่งมาด้วยค่าที่ Supabase Auth ยืนยัน และไม่ส่งกลับไปเบราว์เซอร์", async () => {
    const forged = signVerifiedUser({ id: "boss" }, "tok", "guess")!;
    const res = await call({ [VERIFIED_USER_HEADER]: forged });
    expect(readVerifiedUser(res.headers.get(forwarded), "tok", "test-secret")).toEqual({ id: "u1", email: "a@demo.local" });
    expect(res.headers.get(VERIFIED_USER_HEADER)).toBeNull();
  });

  it("ไม่ล็อกอิน = ตัด header ปลอมทิ้ง", async () => {
    state.user = null;
    const res = await call({ [VERIFIED_USER_HEADER]: "forged" });
    expect(res.headers.get(forwarded)).toBeNull();
    expect(res.headers.get("x-middleware-override-headers") ?? "").not.toContain(VERIFIED_USER_HEADER);
  });

  it("ต่ออายุล็อกอินกลางคำขอ = คุกกี้ใหม่ยังถูกส่งกลับครบ", async () => {
    state.refresh = true;
    const cookie = (await call()).headers.get("set-cookie");
    expect(cookie).toContain("sb-x-auth-token=refreshed");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Max-Age=100");
  });
});
