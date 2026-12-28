import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function source(relativePath: string) {
  return readFileSync(path.join(process.cwd(), relativePath), "utf8");
}

describe("mobile store submission readiness", () => {
  it("reserves native system-bar space even on Android before API 35", () => {
    // อ่านเป็นข้อความ ห้าม import: tsconfig ของเว็บจะลาก @capacitor/cli เข้ามา
    // แต่ Vercel ไม่ได้ติดตั้ง mobile/node_modules → next build ล้มทั้ง deploy
    // auto only activates on Android 15+: older WebViews may expose zero CSS insets.
    expect(source("mobile/capacitor.config.ts")).toContain('adjustMarginsForEdgeToEdge: "force"');
  });
  it("targets Android 16 with a compatible Android Gradle plugin", () => {
    const variables = source("mobile/android/variables.gradle");
    const gradle = source("mobile/android/build.gradle");

    expect(variables).toMatch(/compileSdkVersion\s*=\s*36/);
    expect(variables).toMatch(/targetSdkVersion\s*=\s*36/);
    expect(gradle).toContain("com.android.tools.build:gradle:8.9.1");
  });

  it("keeps Android candidate metadata consistent while iOS stays at its released version", () => {
    const android = source("mobile/android/app/build.gradle");
    const ios = source("mobile/ios/App/App.xcodeproj/project.pbxproj");
    const mobilePackage = JSON.parse(source("mobile/package.json")) as { version: string };

    expect(android).toMatch(/versionCode\s+7/);
    expect(android).toMatch(/versionName\s+["']1\.0\.6["']/);
    expect(ios.match(/CURRENT_PROJECT_VERSION = 3;/g)).toHaveLength(2);
    expect(ios.match(/MARKETING_VERSION = 1\.0\.2;/g)).toHaveLength(2);
    expect(mobilePackage.version).toBe("1.0.6");
  });

  it("declares iOS camera and remote-notification capabilities", () => {
    const info = source("mobile/ios/App/App/Info.plist");
    const project = source("mobile/ios/App/App.xcodeproj/project.pbxproj");
    const entitlements = source("mobile/ios/App/App/App.entitlements");

    expect(info).toContain("<key>NSCameraUsageDescription</key>");
    expect(info).toContain("<key>NSPhotoLibraryUsageDescription</key>");
    expect(info).toMatch(/<key>UIBackgroundModes<\/key>[\s\S]*<string>remote-notification<\/string>/);
    expect(project.match(/CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/g)).toHaveLength(2);
    expect(project).toContain("com.apple.Push");
    expect(entitlements).toContain("<key>aps-environment</key>");
  });

  it("ships an app privacy manifest in the iOS resources phase", () => {
    const project = source("mobile/ios/App/App.xcodeproj/project.pbxproj");
    const privacy = source("mobile/ios/App/App/PrivacyInfo.xcprivacy");

    expect(project).toContain("PrivacyInfo.xcprivacy in Resources");
    expect(privacy).toContain("<key>NSPrivacyTracking</key>");
    expect(privacy).toContain("<key>NSPrivacyCollectedDataTypes</key>");
  });

  it("discloses mobile data use and exposes deletion guidance inside settings", () => {
    const privacy = source("src/app/(legal)/privacy-policy/page.tsx");
    const settingsNav = source("src/app/(dashboard)/settings/SettingsNav.tsx");

    expect(privacy).toContain("Firebase");
    expect(privacy).toContain("ตำแหน่ง");
    expect(privacy).toContain("Bluetooth");
    expect(privacy).toContain("รูปเมนู");
    expect(privacy).toContain("โทเคนอุปกรณ์");
    expect(privacy).toContain("พิกัดตำแหน่งแบบละเอียด");
    expect(privacy).toContain("ลงเวลาเข้าและออกงาน");
    expect(privacy).toContain("OpenRouteService");
    expect(privacy).toContain("Apple Maps");
    expect(privacy).toContain("แอปจะส่งคำขอยกเลิกโทเคนเมื่อออกจากระบบ");
    expect(privacy).toContain("แอปไม่ขอสิทธิ์ติดตามตำแหน่งเบื้องหลัง");
    expect(privacy).toContain("ใบรับรองแพทย์");
    expect(privacy).toContain("ข้อมูลสุขภาพ");
    expect(privacy).toContain("รหัสอุปกรณ์แบบสุ่ม");
    expect(privacy).toContain("รูปแบบการชำระเงิน");
    expect(privacy).toContain("บันทึกเหตุการณ์การดำเนินงาน");
    expect(privacy).not.toContain("บันทึกพิกัดพร้อมรายการลงเวลาเท่านั้น");
    expect(privacy).not.toContain("จะถูกลบเมื่อออกจากระบบ ถอนการติดตั้งแอป");
    expect(settingsNav).toContain('href="/account-deletion"');
  });
});
