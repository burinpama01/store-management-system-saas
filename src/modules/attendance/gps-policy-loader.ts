import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import { DEFAULT_BILLING_STATE, getPlanFeatures } from "@/modules/billing/types";
import { getAttendanceSettings } from "./repository";
import type { AttendanceGpsPolicy } from "./policy";

/**
 * นโยบาย GPS ของการลงเวลาในสาขา (ใช้ร่วมกันระหว่างหน้า /attendance และแอปมือถือ)
 * GPS บังคับเฉพาะร้านที่เปิด geofence (และแพ็กเกจมี attendanceGps) — เปิดแล้วต้องมีพิกัดจริง
 * ถ้าตั้งจุดศูนย์กลาง/รัศมีไว้ด้วย พิกัดต้องอยู่ในรัศมี
 */
export async function loadAttendanceGpsPolicy(
  storeId: string,
  organizationId: string,
): Promise<AttendanceGpsPolicy> {
  const billingState =
    (await getOrganizationBillingState(organizationId)) ??
    DEFAULT_BILLING_STATE;
  const features = getPlanFeatures(billingState);
  if (!features.attendanceGps) return { gpsEnabled: false };

  const settingsResult = await getAttendanceSettings(storeId, organizationId);
  if (settingsResult.error) throw new Error(settingsResult.error.userMessage);

  const settings = settingsResult.data;
  if (!settings?.geofenceEnabled) return { gpsEnabled: false };

  if (
    settings.geofenceCenterLat === undefined ||
    settings.geofenceCenterLng === undefined ||
    settings.geofenceRadiusMeters === undefined
  ) {
    return { gpsEnabled: true };
  }

  return {
    gpsEnabled: true,
    center: {
      lat: settings.geofenceCenterLat,
      lng: settings.geofenceCenterLng,
    },
    radiusMeters: settings.geofenceRadiusMeters,
  };
}
