import Link from "next/link";
import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { DEFAULT_BILLING_STATE, getPlanFeatures } from "@/modules/billing/types";
import { canUseMemberPrivileges } from "@/modules/members/access";
import { isOnlineOrderingEnabled } from "@/modules/online-orders/repository";
import { isOpsManagerRole } from "@/modules/operations/access";
import { RiderApp } from "./RiderApp";

export const dynamic = "force-dynamic";
export const metadata = { title: "หน้าคนส่ง" };

/** หน้าคนส่ง (R4) — มือถือของพนักงาน: รับงานออนไลน์ส่งถึงบ้าน + โหมดขับนำทาง */
export default async function RiderPage() {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("pos.use")) redirect("/dashboard");
  const billing = (await getOrganizationBillingState(ctx.organizationId)) ?? DEFAULT_BILLING_STATE;
  const entitled = canUseMemberPrivileges(billing) && getPlanFeatures(billing).byoPaymentGateway;
  const enabled = entitled && (await isOnlineOrderingEnabled(ctx.storeId));
  // เงื่อนไขเดียวกับหน้าปลายทาง — ปุ่มต้องไม่พาไปหน้าที่ตั้งค่าไม่ได้
  const canManage =
    isOpsManagerRole(resolved.role) && resolved.can(entitled ? "orders.manage_qr" : "settings.view");
  const homeHref = resolved.can("dashboard.view") ? "/dashboard" : "/pos";
  if (!enabled) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-4xl" aria-hidden="true">🛵</p>
        <h1 className="text-lg font-semibold text-gray-900">ร้านยังไม่เปิดส่งถึงบ้าน</h1>
        <p className="text-base text-gray-600">
          {canManage
            ? entitled
              ? "เปิด “สั่งออนไลน์” ก่อน แล้วงานส่งจะเข้ามาที่หน้านี้"
              : "หน้าคนส่งอยู่ในแพ็กเกจ Enterprise"
            : "แจ้งเจ้าของร้านให้เปิดสั่งออนไลน์ก่อน แล้วงานส่งจะเข้ามาที่หน้านี้"}
        </p>
        {canManage && (
          <Link href={entitled ? "/website/orders" : "/settings/billing"} className="btn-primary min-h-12 w-full max-w-xs">
            {entitled ? "ไปตั้งค่าสั่งออนไลน์" : "ดูแพ็กเกจ"}
          </Link>
        )}
        <Link href={homeHref} className="btn-secondary min-h-12 w-full max-w-xs">
          {homeHref === "/pos" ? "กลับหน้าขาย" : "กลับหน้าหลัก"}
        </Link>
      </main>
    );
  }
  return (
    <RiderApp
      storeName={ctx.storeName ?? ""}
      // แผนที่ในหน้าเว็บใช้ key ฝั่งเบราว์เซอร์แยก (จำกัดโดเมน) — ไม่ตั้ง = นำทางด้วยแอป Google Maps อย่างเดียว
      browserMapsKey={process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY?.trim() || null}
      // Map ID แบบ vector ทำให้แผนที่หมุนตามทิศได้ — ไม่ตั้ง = แผนที่หันทิศเหนือ ลูกศรหมุนแทน
      mapId={process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID?.trim() || null}
    />
  );
}
