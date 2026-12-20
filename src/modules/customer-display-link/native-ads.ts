import { DEFAULT_CUSTOMER_DISPLAY_SETTINGS, type CustomerDisplaySettings } from "@/modules/settings/customer-display";
import type { NativeCustomerDisplayConfig } from "@/modules/native-pos/parity-contracts";

/** สไลด์โฆษณาสำหรับแอป: path ในเว็บ → URL เต็ม, ส่งเฉพาะ https (กัน javascript:/data:/http: หลุดออก API) */
export function nativeDisplaySlides(
  slides: ReadonlyArray<{ id: string; mediaType: "image" | "video"; url: string; fit: "cover" | "contain" }>,
  origin: string,
) {
  return slides.flatMap((slide) => {
    let resolved: URL;
    try {
      resolved = new URL(slide.url, origin);
    } catch {
      return [];
    }
    return resolved.protocol === "https:" ? [{ id: slide.id, mediaType: slide.mediaType, url: resolved.toString(), fit: slide.fit }] : [];
  });
}

/** โฆษณาชุดเดียวกับ /pos/display ในรูปแบบที่จอในแอป (จอที่สอง/โหมดจอลูกค้า) แสดงได้ */
export function nativeDisplayAds(settings: CustomerDisplaySettings | null | undefined, origin: string): NativeCustomerDisplayConfig["ads"] {
  const value = settings ?? DEFAULT_CUSTOMER_DISPLAY_SETTINGS;
  if (!value.adEnabled) return null;
  const slides = [
    ...(value.topSlotEnabled ? value.topSlides : []),
    ...(value.adLayout === "split" && value.bottomSlotEnabled ? value.bottomSlides : []),
  ];
  return { intervalSeconds: value.slideIntervalSeconds, slides: nativeDisplaySlides(slides, origin) };
}
