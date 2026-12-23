import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// UX-14 — กันช่องกรอกไม่มีชื่อและปัญหาระดับ critical กลับมา (ใช้ local stack เท่านั้น ตาม playwright.config.ts)
const axeSource = readFileSync(createRequire(__filename).resolve("axe-core/axe.min.js"), "utf8");
const PAGES = [
  "/accounting",
  "/reports",
  "/attendance",
  "/settings/store",
  "/settings/team",
  "/settings/kitchen",
  "/buffet",
  "/settings/member-tiers",
  "/ops/history",
  "/pos/grocery",
];

test("axe ไม่พบปัญหาระดับ critical ใน 10 หน้าหลังร้าน", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/login");
  await page.locator("#email").fill("owner@demo.local"); // seed.sql
  await page.locator("#password").fill("demo1234");
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  for (const path of PAGES) {
    await page.goto(path);
    await page.evaluate(axeSource);
    const critical = await page.evaluate(async () => {
      const { axe } = window as unknown as { axe: typeof import("axe-core") };
      const result = await axe.run(document, { runOnly: ["wcag2a", "wcag2aa"] });
      return result.violations.filter((v) => v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].html}`);
    });
    expect.soft(critical, path).toEqual([]);
  }
});
