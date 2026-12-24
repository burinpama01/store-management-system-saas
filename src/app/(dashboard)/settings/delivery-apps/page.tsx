import { redirect } from "next/navigation";
import { getResolvedCurrentPermissions } from "@/modules/auth/guards";
import { listDeliveryApps } from "@/modules/delivery-apps/repository";
import { pageMetadata } from "@/shared/navigation/page-titles";
import { DeliveryAppsManager } from "./DeliveryAppsManager";

export const metadata = pageMetadata("/settings/delivery-apps");

export const dynamic = "force-dynamic";

export default async function DeliveryAppsSettingsPage() {
  const { ctx, resolved } = await getResolvedCurrentPermissions();
  if (!resolved.can("settings.manage_store")) redirect("/dashboard");
  const { data: apps, error } = await listDeliveryApps(ctx.storeId);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-gray-900">แอปเดลิเวอรี (หักค่า GP)</h2>
        <p className="text-sm text-gray-600">
          ใส่ชื่อแอปและค่า GP ที่ถูกหัก แล้วหน้าขายจะมีปุ่มของแอปนั้น แตะครั้งเดียวบิลเหลือยอดที่ร้านได้รับจริง
          ถ้าแอปคิดภาษีเพิ่มจากค่า GP ให้ใส่เปอร์เซ็นต์ที่รวมภาษีแล้ว ตั้งค่านี้แยกตามสาขา
        </p>
      </div>
      {error ? <p className="alert-danger" role="alert">{error}</p> : <DeliveryAppsManager apps={apps} />}
    </div>
  );
}
