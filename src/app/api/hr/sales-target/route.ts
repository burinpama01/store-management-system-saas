// แถบเป้ายอดขายวันนี้ (R7, R32, R33) — logic อยู่ที่ loadSalesTarget (ใช้ร่วมกับแอป POS)
import { getCurrentUser, getUserStores, resolveCurrentStore } from "@/modules/auth/session";
import { loadSalesTarget } from "@/modules/hr/advanced/sales-target";
import { logActionError } from "@/modules/system/event-log";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) return Response.json({ enabled: false }, { status: 401 });
  const { organizations, stores, memberships } = await getUserStores();
  const ctx = await resolveCurrentStore(stores, organizations, memberships, user.id);
  if (!ctx) return Response.json({ enabled: false }, { status: 403 });

  try {
    const payload = await loadSalesTarget(ctx.organizationId, ctx.storeId, ctx.storeTimezone);
    return Response.json(payload, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    logActionError({ source: "hr.sales-target", action: "GET", error, storeId: ctx.storeId, organizationId: ctx.organizationId });
    return Response.json({ enabled: false }, { status: 500 });
  }
}
