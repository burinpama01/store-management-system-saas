// @vitest-environment jsdom
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import axe from "axe-core";
import type { ComponentProps, ReactElement } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CUSTOM_THEME_PRESET_ID,
  MIN_TEXT_CONTRAST,
  THEME_ALIASES,
  THEME_PRESETS,
  buildThemeStyle,
  contrastRatio,
  getThemeContrastWarnings,
} from "@/modules/theme/presets";
import { PAGE_TITLES, pageTitleFor } from "@/shared/navigation/page-titles";
import { TopbarTitle } from "@/app/(dashboard)/TopbarTitle";
import { KitchenStationsManager } from "@/app/(dashboard)/settings/kitchen/KitchenStationsManager";
import { TierProgramManager } from "@/app/(dashboard)/settings/member-tiers/TierProgramManager";

const nav = vi.hoisted(() => ({ path: "/accounting" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path, useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/(dashboard)/settings/kitchen/actions", () => ({}));
vi.mock("@/app/(dashboard)/settings/member-tiers/actions", () => ({}));

afterEach(cleanup);
const css = readFileSync("src/app/globals.css", "utf8");
const cssVar = (name: string) => {
  const value = css.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1];
  if (!value) throw new Error(`ไม่พบ --${name}`);
  return value;
};

describe("สีอ่านออก (UX-10)", () => {
  const surfaces = ["surface", "surface-muted", "canvas", "canvas-2"].map(cssVar);

  it.each(["ink", "ink-2", "muted", "quiet", "color-success", "color-warning", "color-danger"])("--%s ≥ 4.5:1 บนทุกพื้นหลัก", (name) => {
    for (const surface of surfaces.slice(0, name === "ink" || name === "ink-2" || name === "muted" ? 4 : 3)) {
      expect(contrastRatio(cssVar(name), surface)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it.each(["success", "warning", "danger"])("ป้าย %s อ่านออกบนพื้นของตัวเอง", (name) => {
    expect(contrastRatio(cssVar(`color-${name}`), cssVar(`color-${name}-soft`))).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it("ชุดสีสำเร็จรูปทุกชุดอ่านออก และไม่มีคำเตือน", () => {
    for (const { colors } of THEME_PRESETS) {
      expect(contrastRatio(colors.primary, "#ffffff")).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrastRatio(colors.primary, cssVar("canvas"))).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrastRatio(cssVar("muted"), colors.primarySoft)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(
        getThemeContrastWarnings({
          primaryColor: colors.primary,
          primaryStrongColor: colors.primaryStrong,
          primarySoftColor: colors.primarySoft,
          accentColor: colors.accent,
        }),
      ).toEqual([]);
    }
  });

  it("ร้านที่ใช้ชุดสำเร็จรูปได้เฉดใหม่ทันที แต่สีที่ร้านตั้งเองไม่ถูกเปลี่ยน", () => {
    const stored = { primaryColor: "#c2603a", primaryStrongColor: "#a8492a", primarySoftColor: "#fbede4", accentColor: "#3c8fb0" };
    expect(buildThemeStyle({ presetId: "caramel-cafe", ...stored })["--tenant-primary"]).toBe(THEME_PRESETS[0].colors.primary);
    expect(buildThemeStyle({ presetId: CUSTOM_THEME_PRESET_ID, ...stored })["--tenant-primary"]).toBe("#c2603a");
  });

  it("สีที่ตั้งเองจางเกินไป: เตือน และปุ่มหลักใช้ตัวหนังสือเข้ม", () => {
    const pale = { primaryColor: "#ffd400", primaryStrongColor: "#ffe680", primarySoftColor: "#fff8d6", accentColor: "#3c8fb0" };
    expect(getThemeContrastWarnings(pale)).toHaveLength(2);
    expect(getThemeContrastWarnings({ ...pale, primaryColor: "#ff" })).toHaveLength(1);
    expect(buildThemeStyle({ presetId: CUSTOM_THEME_PRESET_ID, ...pale })["--tenant-on-primary"]).not.toBe("#ffffff");
    // ปุ่มสีหลักจางแต่สีตอนชี้เข้ม: ตัวหนังสือตอนชี้ต้องกลับเป็นขาว
    const mixed = buildThemeStyle({ presetId: CUSTOM_THEME_PRESET_ID, ...pale, primaryStrongColor: "#8a6d00" });
    expect([mixed["--tenant-on-primary"], mixed["--tenant-on-primary-strong"]]).toEqual(["#2b2521", "#ffffff"]);
    expect(css).toMatch(/\.btn-primary:hover \{[^}]*--tenant-on-primary-strong/);
  });
});

/** axe ใน jsdom วัดสีไม่ได้ (สีตรวจด้านบน) — ชุดนี้จับช่องกรอกไม่มีชื่อ ส่วนทั้งหน้าอยู่ใน tests/e2e/accessibility.spec.ts */
async function criticalIssues(ui: ReactElement) {
  const { container } = render(ui);
  const result = await axe.run(container, { runOnly: ["wcag2a", "wcag2aa"], rules: { "color-contrast": { enabled: false } } });
  return result.violations.filter((v) => v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].html}`);
}

describe("ปุ่มหลักตามสีร้าน (UX-15)", () => {
  it("ทุกตัวแปรใน :root ที่อ้างสีร้านถูกประกาศซ้ำพร้อมธีม ไม่งั้นค้างเป็นสีเริ่มต้น", () => {
    const root = css.slice(css.indexOf(":root"), css.indexOf("\n}"));
    const aliases = Object.fromEntries([...root.matchAll(/(--[\w-]+): ([^;]*var\(--tenant-[^;]*);/g)].map((m) => [m[1], m[2]]));
    expect(THEME_ALIASES).toEqual(aliases);
  });
});

describe("ช่องกรอกมีชื่อ (UX-14)", () => {
  it("หน้าครัว: ช่องเลือกครัวของสินค้าแต่ละตัว", async () => {
    const props = {
      stations: [{ id: "k1", name: "ครัวร้อน", isActive: true, sortOrder: 0, description: null, printerId: null }],
      products: [{ id: "p1", name: "ข้าวผัด", kitchenStationId: "k1", availableForQr: true, isActive: true }],
      staffMembers: [],
      staffAssignments: [],
      printers: [],
    } as unknown as ComponentProps<typeof KitchenStationsManager>;
    expect(await criticalIssues(<KitchenStationsManager {...props} />)).toEqual([]);
    expect(screen.getByLabelText("ครัวที่ทำ ข้าวผัด")).toBeTruthy();
  });

  it("หน้าระดับสมาชิก: ชื่อระดับและเกณฑ์", async () => {
    const tiers = [
      { rank: 0, name: "Classic", color: "#888888", minSpend: 0, minOrders: 0 },
      { rank: 1, name: "Gold", color: "#ccaa00", minSpend: 1500, minOrders: 6 },
    ] as ComponentProps<typeof TierProgramManager>["defaultTiers"];
    expect(await criticalIssues(<TierProgramManager program={null} defaultTiers={tiers} />)).toEqual([]);
  });
});

describe("ชื่อหน้า (UX-17)", () => {
  it("แถบบนแสดงชื่อหน้าปัจจุบัน และไม่พังเมื่อไม่รู้จักหน้า", () => {
    render(<TopbarTitle />);
    expect(screen.getByText("บัญชี")).toBeTruthy();
    expect(pageTitleFor("/ops/templates/library")).toBe("แม่แบบเช็กลิสต์");
    expect(pageTitleFor("/ops/templates/abc")).toBe("แก้ไขเช็กลิสต์");
    expect(pageTitleFor("/nope")).toBeNull();
  });

  it("ทุกหน้าหลังร้านมีชื่อแท็บของตัวเอง", () => {
    const pages: string[] = [];
    const walk = (dir: string, route: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(join(dir, entry.name), entry.name.startsWith("(") ? route : `${route}/${entry.name}`);
        else if (entry.name === "page.tsx") pages.push(`${dir}|${route}`);
      }
    };
    walk("src/app/(dashboard)", "");
    walk("src/app/system", "/system");
    walk("src/app/pos", "/pos");
    expect(pages.length).toBeGreaterThan(70);
    for (const page of pages) {
      const [dir, route] = page.split("|");
      expect(Object.keys(PAGE_TITLES)).toContain(route);
      const source = ["page.tsx", "layout.tsx"].map((f) => join(dir, f)).filter((f) => existsSync(f)).map((f) => readFileSync(f, "utf8")).join("\n");
      expect(source, route).toContain(`pageMetadata("${route}")`);
    }
  });
});

describe("ปุ่มและฟอนต์ (UX-11, UX-15, UX-16)", () => {
  it("ไม่มีปุ่มหลักสีน้ำเงินตายตัวในหลังร้าน", () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));
    for (const file of [...walk("src/app/(dashboard)"), ...walk("src/shared")]) expect(readFileSync(file, "utf8"), file).not.toContain("bg-blue-600");
  });

  it("ปุ่มลบ/แก้ไขท้ายแถวกว้างสูงอย่างน้อย 44px และฟอนต์ไทยถูกโหลดจริง", () => {
    expect(readFileSync("src/app/(dashboard)/attendance/AttendanceManager.tsx", "utf8")).toContain("min-h-11 min-w-11");
    expect(readFileSync("src/app/(dashboard)/accounting/AccountingManager.tsx", "utf8")).toContain("min-h-11 min-w-11");
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain('variable: "--font-thai"');
    expect(css).toContain("font-family: var(--font-thai)");
  });
});
