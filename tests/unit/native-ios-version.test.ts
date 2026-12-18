import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { IOS_LATEST_BUILD, IOS_MIN_BUILD, IOS_UPDATE_URL, IOS_VERSION_NAME } from "@/modules/native-pos/ios-version";

const app = JSON.parse(readFileSync("mobile/pos-native/app.json", "utf8")) as { expo: { version: string; ios: { buildNumber: string } } };
const eas = JSON.parse(readFileSync("mobile/pos-native/eas.json", "utf8")) as { submit: { production: { ios: { ascAppId: string } } } };

describe("รุ่นแอป iOS ที่เว็บประกาศ", () => {
  it("ไม่ประกาศ build ที่ใหม่กว่าในโปรเจค (ไม่งั้นทุกเครื่องถูกชวนไปหา build ที่ยังไม่มี)", () => {
    expect(IOS_LATEST_BUILD).toBeLessThanOrEqual(Number(app.expo.ios.buildNumber));
    expect(IOS_MIN_BUILD).toBeLessThanOrEqual(IOS_LATEST_BUILD);
    expect(IOS_VERSION_NAME).toBe(app.expo.version);
  });
  it("ลิงก์ไปหน้าแอปนี้บน App Store", () => {
    expect(IOS_UPDATE_URL).toBe(`https://apps.apple.com/app/id${eas.submit.production.ios.ascAppId}`);
  });
});
