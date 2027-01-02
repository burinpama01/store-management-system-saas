import { LONG_ALERT_TYPES } from "@/shared/notifications/long-alert-types";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ORDER_ALERT_ANDROID_CHANNEL,
  ORDER_ALERT_ANDROID_SOUND,
  ORDER_ALERT_IOS_SOUND,
  LONG_ALERT_ANDROID_CHANNEL,
  ANDROID_INSISTENT_ORDER_ALERT_MIN_VERSION,
  INSISTENT_ORDER_ALERT,
  buildFcmMessage,
} from "@/modules/notifications/push";
import { isOutdated } from "@/modules/mobile/android-version";
import { NOTIFICATION_TYPES } from "@/modules/notifications/types";
import { NOTIFICATION_TEMPLATE_VARS, renderNotificationTemplate } from "@/modules/notifications/templates";
import {
  ORDER_ALERT_SOUND_URL,
  alertPatternForTypes,
} from "@/shared/notifications/alert-sound";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("order alert push (Android channel + sound)", () => {
  it.each(["new_buffet_order", "new_delivery_order"] as const)(
    "%s uses the order channel with the AlertNewOrder sound",
    (type) => {
      const body = buildFcmMessage("tok", { type, message: "ออเดอร์ใหม่" });
      expect(body.message.android).toEqual({
        priority: "high",
        notification: {
          channel_id: ORDER_ALERT_ANDROID_CHANNEL,
          sound: ORDER_ALERT_ANDROID_SOUND,
          default_vibrate_timings: true,
        },
      });
    },
  );

  it("React Native POS app on Android (no StoreOSApp UA ⇒ appVersion null) gets a visible notification, not data-only", () => {
    const body = buildFcmMessage({ token: "tok", platform: "android", appVersion: null }, { type: "new_qr_order", message: "ออเดอร์ใหม่" });
    expect(body.message.notification).toEqual({ title: "StoreOS", body: "ออเดอร์ใหม่" });
    expect(body.message.data?.alert).toBeUndefined();
  });

  it("other notifications keep the default channel/sound", () => {
    const body = buildFcmMessage("tok", { type: "stock_alert", message: "ของใกล้หมด" });
    expect(body.message.android).toEqual({ priority: "high" });
  });

  it("the Android app ships the sound and creates the same channel id", () => {
    expect(existsSync(join(root, "mobile/android/app/src/main/res/raw/alert_new_order.mp3"))).toBe(true);
    const activity = read("mobile/android/app/src/main/java/com/storeos/app/MainActivity.java");
    expect(activity).toContain(`ORDER_CHANNEL_ID = "${ORDER_ALERT_ANDROID_CHANNEL}"`);
    expect(activity).toContain(`R.raw.${ORDER_ALERT_ANDROID_SOUND}`);
    expect(activity).toContain("IMPORTANCE_HIGH");
    const gradle = read("mobile/android/app/build.gradle");
    // ช่องเสียงออเดอร์เริ่มมีใน 1.0.2 (versionCode 3) — รุ่นถัดไปต้องไม่ต่ำกว่านี้
    expect(Number(gradle.match(/versionCode (\d+)/)?.[1])).toBeGreaterThanOrEqual(3);
  });

  it("the Android app rings data-only order pushes until opened (1.0.3+)", () => {
    const service = read("mobile/android/app/src/main/java/com/storeos/app/OrderAlertMessagingService.java");
    expect(service).toContain(`INSISTENT_ALERT = "${INSISTENT_ORDER_ALERT}"`);
    expect(service).toContain("Notification.FLAG_INSISTENT");
    expect(service).toContain("super.onMessageReceived(remoteMessage)");
    // service ของ plugin ต้องถูกถอด ไม่งั้น Firebase อาจส่งข้อความไปหาตัวนั้นแทน
    const manifest = read("mobile/android/app/src/main/AndroidManifest.xml");
    expect(manifest).toMatch(/firebase\.messaging\.MessagingService"\s+tools:node="remove"/);
    expect(manifest).toContain('android:name=".OrderAlertMessagingService"');
    const gradle = read("mobile/android/app/build.gradle");
    const versionName = gradle.match(/versionName "([^"]+)"/)?.[1] ?? "0";
    expect(isOutdated(versionName, ANDROID_INSISTENT_ORDER_ALERT_MIN_VERSION)).toBe(false);
  });
});

describe("StoreOS POS app (React Native) order alert sound", () => {
  const app = "mobile/pos-native";
  // เจ้าของกำหนด: เสียงยาว 30 วิของ JDC ใช้เฉพาะออเดอร์ออนไลน์ (หน้าเว็บสั่งออนไลน์) + ออเดอร์ QR
  it("the long-sound types are exactly online + QR orders", () => {
    expect([...LONG_ALERT_TYPES].sort()).toEqual(["new_online_order", "new_qr_order"]);
  });
  it.each(["new_online_order", "new_qr_order"] as const)(
    "%s plays the 30-second AlertNewOrder.caf on iOS and uses the long-alert Android channel",
    (type) => {
      const body = buildFcmMessage("tok", { type, message: "x" });
      expect(body.message.apns.payload.aps.sound).toBe(ORDER_ALERT_IOS_SOUND);
      expect(body.message.android.notification).toEqual({ channel_id: LONG_ALERT_ANDROID_CHANNEL, sound: ORDER_ALERT_ANDROID_SOUND, default_vibrate_timings: true });
    },
  );
  it.each(["new_buffet_order", "new_delivery_order", "stock_alert"] as const)(
    "%s keeps the default iOS sound and does not use the long-alert channel",
    (type) => {
      const body = buildFcmMessage("tok", { type, message: "x" });
      expect(body.message.apns.payload.aps.sound).toBe("default");
      expect(body.message.android.notification?.channel_id).not.toBe(LONG_ALERT_ANDROID_CHANNEL);
    },
  );
  it("the data-only Android shell app keeps its own alert; iOS sound follows the type", () => {
    const shell = { token: "t", platform: "android" as const, appVersion: "9.9.9" };
    expect(buildFcmMessage(shell, { type: "new_qr_order", message: "x" }).message.apns.payload.aps.sound).toBe(ORDER_ALERT_IOS_SOUND);
    expect(buildFcmMessage(shell, { type: "new_buffet_order", message: "x" }).message.apns.payload.aps.sound).toBe("default");
  });
  it("ships the same sound files and channel id the web sends", () => {
    expect(ORDER_ALERT_IOS_SOUND).toBe("AlertNewOrder.caf");
    expect(existsSync(join(root, `${app}/assets/sounds/${ORDER_ALERT_IOS_SOUND}`))).toBe(true);
    // ไฟล์ Android = ไฟล์เดียวกับหน้าเว็บและแอปเปลือกเว็บ (และแอป JDC)
    expect(readFileSync(join(root, `${app}/assets/sounds/${ORDER_ALERT_ANDROID_SOUND}.mp3`)).equals(readFileSync(join(root, "public/sounds/alert-new-order.mp3")))).toBe(true);
    const kotlin = read(`${app}/modules/order-alert/android/src/main/java/expo/modules/orderalert/OrderAlertModule.kt`);
    expect(kotlin).toContain(`LONG_CHANNEL_ID = "${LONG_ALERT_ANDROID_CHANNEL}"`);
    // ช่องเสียงยาวใช้ไฟล์ ≈29 วิ ตัวเดียวกับ .caf ของ iOS (Android 8+ ใช้เสียงของช่อง ไม่ใช่ฟิลด์ sound ใน push)
    expect(kotlin).toContain('LONG_SOUND = "alert_long_order"');
    expect(readFileSync(join(root, `${app}/assets/sounds/alert_long_order.mp3`)).length).toBeGreaterThan(320_000);
    // ออเดอร์อื่นในแอป POS กลับไปใช้เสียงปกติของเครื่อง
    expect(kotlin).toContain(`ORDER_CHANNEL_ID = "${ORDER_ALERT_ANDROID_CHANNEL}"`);
    expect(kotlin).toContain("RingtoneManager.TYPE_NOTIFICATION");
    expect(kotlin).toContain("IMPORTANCE_HIGH");
    const plugin = read(`${app}/plugins/with-order-alert-sound.js`);
    expect(plugin).toContain("path.basename(file)");
    const config = JSON.parse(read(`${app}/app.json`)) as { expo: { plugins: unknown[] } };
    expect(config.expo.plugins).toContainEqual(["./plugins/with-order-alert-sound", { android: ["./assets/sounds/alert_long_order.mp3", `./assets/sounds/${ORDER_ALERT_ANDROID_SOUND}.mp3`], ios: `./assets/sounds/${ORDER_ALERT_IOS_SOUND}` }]);
  });
});

describe("in-app order alert sound", () => {
  it("serves the AlertNewOrder file publicly (middleware must not redirect .mp3)", () => {
    expect(existsSync(join(root, "public", ORDER_ALERT_SOUND_URL))).toBe(true);
    expect(read("src/proxy.ts")).toContain("webp|zip|mp3)$");
  });

  it("uses the order sound only for new-order notifications", () => {
    expect(alertPatternForTypes(["new_qr_order"])).toBe("order");
    expect(alertPatternForTypes(["stock_alert", "new_delivery_order"])).toBe("order");
    expect(alertPatternForTypes(["stock_alert"])).toBe("connect");
    expect(alertPatternForTypes([])).toBe("connect");
  });

  it("QR and delivery dialogs ring with the order sound", () => {
    expect(read("src/app/(dashboard)/QrOrderGlobalNotifier.tsx")).toContain(
      'useRepeatingAlert(Boolean(currentOrder) && (!hasQrOrder || longAlertMode === "web"), "order", {',
    );
    expect(read("src/app/(dashboard)/DeliveryGlobalNotifier.tsx")).toContain(
      'useRepeatingAlert(Boolean(current), "order", {',
    );
    const toasts = read("src/app/(dashboard)/NotificationGlobalNotifier.tsx");
    expect(toasts).toContain('"new_delivery_order"]);');
    expect(toasts).toContain("alertPatternForTypes(fresh.map((item) => item.type))");
  });
});

describe("new_delivery_order notification type", () => {
  it("is registered in the notification matrix and has a template", () => {
    expect(NOTIFICATION_TYPES).toContain("new_delivery_order");
    expect(NOTIFICATION_TEMPLATE_VARS.new_delivery_order).toEqual(["store", "platform", "orderNumber", "total"]);
  });

  it("migration allows the new type on settings and templates", () => {
    const sql = read("supabase/migrations/20260919010000_new_delivery_order_notification.sql");
    expect(sql.match(/^\s+'new_delivery_order',$/gm)).toHaveLength(2);
    expect(sql).toContain("notification_settings_notification_type_check");
    expect(sql).toContain("notification_templates_notification_type_check");
    // ต้องไม่ทำชนิดเดิมหาย (ชนิดที่เพิ่มหลัง migration นี้ตรวจใน migration ของตัวเอง)
    const addedLater = new Set(["ops_checklist", "new_online_order", "salary_advance_request", "pass_purchase", "ad_order", "cod_collected", "ingredient_stock"]);
    for (const type of NOTIFICATION_TYPES.filter((entry) => !addedLater.has(entry))) expect(sql).toContain(`'${type}'`);
  });

  it("delivery ingestion notifies once per new booking (after the duplicate check)", () => {
    const ingestion = read("src/modules/connect/order-ingestion.ts");
    const duplicateCheck = ingestion.indexOf("return { ok: true, duplicate: true");
    const notify = ingestion.indexOf('type: "new_delivery_order"');
    expect(duplicateCheck).toBeGreaterThan(-1);
    expect(notify).toBeGreaterThan(duplicateCheck);
    expect(ingestion).toContain("notifyOwnerSafely({");
  });

  it("renders the delivery template", () => {
    expect(
      renderNotificationTemplate("{platform} ออเดอร์ {orderNumber} ยอด {total}", {
        platform: "JDC",
        orderNumber: "JDC-ABC",
        total: 120,
      }),
    ).toBe("JDC ออเดอร์ JDC-ABC ยอด 120");
  });
});
