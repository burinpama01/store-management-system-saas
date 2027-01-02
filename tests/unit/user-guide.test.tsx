import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { canUseFeature, DEFAULT_BILLING_STATE, type BillingPlan, type FeatureKey } from "@/modules/billing/types";
import { GUIDE_CHAPTERS, GUIDE_GROUPS, guideChapterBySlug, guideTextParts } from "@/modules/guide";
import { GUIDE_ROUTES, guideHrefFor, isGuidePath } from "@/modules/guide/routes";
import { GuideHelpLink } from "@/shared/components/GuideHelpLink";
import { pageTitleFor } from "@/shared/navigation/page-titles";

const { updateSession } = vi.hoisted(() => ({ updateSession: vi.fn() }));
vi.mock("@/server/integrations/supabase/middleware", () => ({ updateSession }));

import GuideChapterPage, { generateStaticParams } from "@/app/guide/[slug]/page";
import GuideIndexPage from "@/app/guide/page";
import { proxy } from "@/proxy";

const read = (path: string) => readFileSync(path, "utf8");
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" || entry.name === "guide" ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) ? [read(path)] : [];
  });
const strongLabels = (texts: string[]) =>
  texts.flatMap((text) => guideTextParts(text).filter((part) => part.strong).map((part) => part.text.replace(/:$/, "")));

describe("เนื้อหาคู่มือ", () => {
  it("เลขบทเรียงกัน slug ไม่ซ้ำ ทุกบทครบโครง และแต่ละหัวข้อไม่เกิน 7 ขั้น", () => {
    expect(GUIDE_CHAPTERS.map(({ number }) => number)).toEqual(GUIDE_CHAPTERS.map((_, index) => index + 1));
    expect(new Set(GUIDE_CHAPTERS.map(({ slug }) => slug)).size).toBe(GUIDE_CHAPTERS.length);
    for (const chapter of GUIDE_CHAPTERS) {
      expect(chapter.trouble.length, chapter.slug).toBeGreaterThanOrEqual(3);
      expect(chapter.expect.length, chapter.slug).toBeGreaterThan(0);
      expect(new Set(chapter.sections.map(({ id }) => id)).size, chapter.slug).toBe(chapter.sections.length);
      for (const section of chapter.sections) {
        expect(section.steps.length, `${chapter.slug}#${section.id}`).toBeGreaterThan(0);
        expect(section.steps.length, `${chapter.slug}#${section.id}`).toBeLessThanOrEqual(7);
      }
    }
  });

  it("ชื่อปุ่มและเมนูที่คู่มืออ้างถึง มีอยู่จริงในโค้ดหน้าจอ", () => {
    const screens = [...sources("src"), ...sources("mobile/pos-native/src"), read("mobile/pos-native/App.tsx")].join("\n");
    for (const chapter of GUIDE_CHAPTERS) {
      const texts = [
        ...chapter.before,
        ...chapter.expect,
        ...chapter.sections.flatMap((section) => [section.intro ?? "", ...section.steps, section.note ?? ""]),
      ];
      for (const text of texts) expect(text.split("**").length % 2, text).toBe(1);
      for (const label of strongLabels(texts)) expect(screens.includes(label), `${chapter.slug}: ${label}`).toBe(true);
    }
  });
});

describe("แพ็กเกจที่คู่มือบอก ตรงกับสิทธิ์จริงในระบบ", () => {
  const LADDER: BillingPlan[] = ["free", "starter", "standard", "premium", "enterprise"];
  const firstPlanWith = (feature: FeatureKey) =>
    LADDER.find((plan) => canUseFeature({ ...DEFAULT_BILLING_STATE, plan, status: "active", currentPeriodEnd: "2999-01-01T00:00:00Z" }, feature));
  const claims = (slug: string) => {
    const chapter = guideChapterBySlug(slug);
    if (!chapter) throw new Error(`ไม่มีบท ${slug}`);
    return [chapter.plan, ...chapter.sections.flatMap(({ title, intro }) => [title, intro ?? ""])].join("\n");
  };

  it.each<[string, string, FeatureKey, BillingPlan]>([
    ["team", "Premium", "advancedPermissions", "premium"],
    ["attendance", "Premium", "attendanceGps", "premium"],
    ["tables", "Premium", "qrOrdering", "premium"],
    ["reports", "Standard", "advancedReports", "standard"],
    ["reports", "Premium", "lineNotify", "premium"],
    ["payroll", "Enterprise", "advancedPayroll", "enterprise"],
    ["costing", "Standard", "advancedReports", "standard"],
    ["stock", "Standard", "stockManagement", "standard"],
    ["members", "Premium", "loyaltyPoints", "premium"],
    ["members", "Premium", "couponManagement", "premium"],
    ["display", "Enterprise", "customerDisplay", "enterprise"],
    ["display", "Enterprise", "musicRequest", "enterprise"],
    ["display", "Enterprise", "adSelfServe", "enterprise"],
    ["special", "ร้านของชำ (Starter", "groceryPos", "starter"],
    ["special", "บุฟเฟต์ (Standard", "buffetManagement", "standard"],
    ["special", "ฝากขาย (Enterprise", "consignment", "enterprise"],
    ["special", "หลายสาขา (Enterprise", "multiBranchReporting", "enterprise"],
    ["special", "สมุดหุ้นส่วน (Premium", "partnerLedger", "premium"],
    ["special", "เฉพาะ Enterprise", "aiAssistant", "enterprise"],
  ])("บท %s บอก %s สำหรับ %s", (slug, claim, feature, plan) => {
    expect(claims(slug)).toContain(claim);
    expect(firstPlanWith(feature)).toBe(plan);
  });
});

describe("คลิปประกอบ", () => {
  it("ไฟล์คลิปและภาพหน้าปกมีจริง และไม่ใหญ่เกิน 2 MB (ลูกค้าเปิดบนเน็ตมือถือ)", () => {
    for (const { slug, clip } of GUIDE_CHAPTERS) {
      if (!clip) continue;
      expect(statSync(`public${clip.src}`).size, slug).toBeLessThan(2_000_000);
      expect(statSync(`public${clip.poster}`).size, slug).toBeGreaterThan(0);
    }
  });
});

describe("ปุ่มวิธีใช้", () => {
  it("ทุกหน้าที่มีปุ่มเป็นหน้าจริง และพาไปบทที่มีอยู่จริง", () => {
    for (const [path, slug] of Object.entries(GUIDE_ROUTES)) {
      expect(pageTitleFor(path), path).not.toBeNull();
      if (slug) expect(guideChapterBySlug(slug), path).not.toBeNull();
    }
    expect(guideHrefFor("/catalog/")).toBe("/guide/menu");
    expect(guideHrefFor("/dashboard")).toBe("/guide");
  });

  it("เปิดแท็บใหม่ (บิลที่ค้างไม่หาย) และไม่แสดงในหน้าที่ยังไม่มีบท", () => {
    const html = renderToStaticMarkup(<GuideHelpLink pathname="/pos" />);
    expect(html).toContain('href="/guide/sell"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("min-h-11");
    for (const path of ["/payroll", "/constructor", "/", "", null]) {
      expect(renderToStaticMarkup(<GuideHelpLink pathname={path} />), String(path)).toBe("");
    }
  });

  it("ติดตั้งแล้วทั้งแถบบนหลังร้านและหน้าขาย", () => {
    expect(read("src/app/(dashboard)/layout.tsx")).toContain("<TopbarGuideLink />");
    expect(read("src/app/pos/PosTerminal.tsx")).toContain('<GuideHelpLink pathname="/pos"');
  });
});

describe("หน้าคู่มือ", () => {
  it("สารบัญลิงก์ครบทุกบท และสร้างหน้าให้ทุกบท", () => {
    const html = renderToStaticMarkup(<GuideIndexPage />);
    for (const { slug } of GUIDE_CHAPTERS) expect(html).toContain(`href="/guide/${slug}"`);
    for (const { title } of GUIDE_GROUPS) expect(html).toContain(title);
    const grouped = GUIDE_GROUPS.flatMap(({ from, to }) => GUIDE_CHAPTERS.filter(({ number }) => number >= from && number <= to));
    expect(grouped).toEqual(GUIDE_CHAPTERS);
    expect(generateStaticParams()).toEqual(GUIDE_CHAPTERS.map(({ slug }) => ({ slug })));
  });

  it("แสดงขั้นตอนครบ ไม่มีเครื่องหมาย ** หลุด และไม่โชว์ช่องคลิปถ้ายังไม่มีคลิป", async () => {
    for (const chapter of GUIDE_CHAPTERS) {
      const html = renderToStaticMarkup(await GuideChapterPage({ params: Promise.resolve({ slug: chapter.slug }) }));
      expect(html).not.toContain("**");
      for (const section of chapter.sections) expect(html).toContain(`id="${section.id}"`);
      expect(html.includes("<video")).toBe(Boolean(chapter.clip));
    }
  });
});

describe("หน้าบทหลังล้างแคชทั้งเว็บ", () => {
  it("สร้างใหม่ได้หลัง revalidatePath('/', 'layout') และบทที่ไม่มีจริงยังเป็น 404", async () => {
    // dynamicParams = false ทำให้ทุกบทเป็น 404 หลังมีร้านเปิดเช็กลิสต์ (ลองเจอในเบราว์เซอร์จริง 2 ม.ค. 2027)
    const page = await import("@/app/guide/[slug]/page");
    expect(page).not.toHaveProperty("dynamicParams", false);
    await expect(GuideChapterPage({ params: Promise.resolve({ slug: "nope" }) })).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });
});

describe("proxy กับหน้าคู่มือ", () => {
  beforeEach(() => updateSession.mockReset().mockResolvedValue(new Response("session")));
  const open = (url: string) => proxy(new NextRequest(url, { headers: { host: new URL(url).host } }));

  it("เปิดคู่มือได้โดยไม่ล็อกอิน และไม่เรียก Supabase", async () => {
    for (const path of ["/guide", "/guide/menu"]) {
      const response = await open(`http://localhost:3000${path}`);
      expect(response.headers.get("x-middleware-next"), path).toBe("1");
    }
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("หน้าอื่นยังตรวจ session เหมือนเดิม รวมถึง path ที่ขึ้นต้นคล้ายกัน", async () => {
    for (const path of ["/dashboard", "/pos", "/guidebook"]) await open(`http://localhost:3000${path}`);
    expect(updateSession).toHaveBeenCalledTimes(3);
    expect(isGuidePath("/guidebook")).toBe(false);
  });
});
