export const CUSTOM_THEME_PRESET_ID = "custom";

export interface ThemeTokens {
  presetId: string;
  primaryColor: string;
  primaryStrongColor: string;
  primarySoftColor: string;
  accentColor: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  colors: {
    primary: string;
    primaryStrong: string;
    primarySoft: string;
    accent: string;
  };
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "caramel-cafe",
    name: "Caramel Cafe",
    description: "อบอุ่น เหมาะกับคาเฟ่และร้านอาหาร",
    colors: {
      primary: "#b15735",
      primaryStrong: "#a8492a",
      primarySoft: "#fbede4",
      accent: "#3c8fb0",
    },
  },
  {
    id: "matcha-garden",
    name: "Matcha Garden",
    description: "เขียวสะอาดสำหรับร้านสุขภาพหรือชา",
    colors: {
      primary: "#507b47",
      primaryStrong: "#416d39",
      primarySoft: "#ecf3e8",
      accent: "#c2851f",
    },
  },
  {
    id: "berry-bloom",
    name: "Berry Bloom",
    description: "สดใสสำหรับของหวานและร้าน lifestyle",
    colors: {
      primary: "#a7557f",
      primaryStrong: "#8f3f69",
      primarySoft: "#fbeaf2",
      accent: "#7a6bc4",
    },
  },
  {
    id: "ocean-retail",
    name: "Ocean Retail",
    description: "คม ชัด สำหรับร้านค้าปลีกและบริการ",
    colors: {
      primary: "#2563eb",
      primaryStrong: "#1d4ed8",
      primarySoft: "#dbeafe",
      accent: "#0891b2",
    },
  },
  {
    id: CUSTOM_THEME_PRESET_ID,
    name: "Custom",
    description: "กำหนดสีแบรนด์เอง",
    colors: {
      primary: "#b15735",
      primaryStrong: "#a8492a",
      primarySoft: "#fbede4",
      accent: "#3c8fb0",
    },
  },
];

export const DEFAULT_THEME = toThemeTokens(THEME_PRESETS[0]);

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function toThemeTokens(preset: ThemePreset): ThemeTokens {
  return {
    presetId: preset.id,
    primaryColor: preset.colors.primary,
    primaryStrongColor: preset.colors.primaryStrong,
    primarySoftColor: preset.colors.primarySoft,
    accentColor: preset.colors.accent,
  };
}

function normalizeHex(value: string | null | undefined): string | null {
  const color = value?.trim();
  if (!color || !HEX_COLOR_PATTERN.test(color)) return null;
  return color.toLowerCase();
}

export function getThemePreset(presetId: string | null | undefined): ThemePreset {
  return THEME_PRESETS.find((preset) => preset.id === presetId) ?? THEME_PRESETS[0];
}

export function resolveThemeSelection(input: {
  presetId?: string | null;
  primaryColor?: string | null;
  primaryStrongColor?: string | null;
  primarySoftColor?: string | null;
  accentColor?: string | null;
}): { ok: true; theme: ThemeTokens } | { ok: false; error: string } {
  const preset = THEME_PRESETS.find((item) => item.id === input.presetId);
  if (!preset) return { ok: false, error: "Theme preset ไม่ถูกต้อง" };

  if (preset.id !== CUSTOM_THEME_PRESET_ID) {
    return { ok: true, theme: toThemeTokens(preset) };
  }

  const primaryColor = normalizeHex(input.primaryColor);
  const primaryStrongColor = normalizeHex(input.primaryStrongColor);
  const primarySoftColor = normalizeHex(input.primarySoftColor);
  const accentColor = normalizeHex(input.accentColor);
  if (!primaryColor || !primaryStrongColor || !primarySoftColor || !accentColor) {
    return { ok: false, error: "สี Theme ต้องเป็นรหัส HEX เช่น #b15735" };
  }

  return {
    ok: true,
    theme: {
      presetId: CUSTOM_THEME_PRESET_ID,
      primaryColor,
      primaryStrongColor,
      primarySoftColor,
      accentColor,
    },
  };
}

/** ข้อความปกติต้องต่างจากพื้นอย่างน้อยเท่านี้ (WCAG AA) */
export const MIN_TEXT_CONTRAST = 4.5;
/** ต่ำกว่านี้ตัวขาวบนปุ่มอ่านแทบไม่ออก → ปุ่มหลักใช้ตัวหนังสือเข้มแทน */
const MIN_WHITE_ON_BUTTON = 3;
const DARK_TEXT = "#2b2521";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function textOnFill(fill: string): string {
  const hex = normalizeHex(fill);
  return hex && contrastRatio(hex, "#ffffff") < MIN_WHITE_ON_BUTTON ? DARK_TEXT : "#ffffff";
}

/** เตือนเจ้าของร้านที่ตั้งสีเองก่อนบันทึก (สีที่พิมพ์ยังไม่ครบ = ยังไม่เตือน) */
export function getThemeContrastWarnings(theme: Omit<ThemeTokens, "presetId">): string[] {
  const primary = normalizeHex(theme.primaryColor);
  const strong = normalizeHex(theme.primaryStrongColor);
  const soft = normalizeHex(theme.primarySoftColor);
  const warnings: string[] = [];
  if (primary && contrastRatio(primary, "#ffffff") < MIN_TEXT_CONTRAST) {
    warnings.push("สีหลักจางเกินไป ตัวหนังสือบนปุ่มและลิงก์จะอ่านยาก ลองเลือกเฉดที่เข้มขึ้น");
  }
  if (strong && soft && contrastRatio(strong, soft) < MIN_TEXT_CONTRAST) {
    warnings.push("สีเข้มกับสีพื้นอ่อนใกล้กันเกินไป ป้ายและเมนูที่เลือกอยู่จะอ่านยาก");
  }
  return warnings;
}

/** ชื่อสีที่ globals.css ผูกกับ --tenant-* (ต้องตรงกับ :root) */
export const THEME_ALIASES: Record<string, string> = {
  "--color-brand": "var(--tenant-primary)",
  "--color-brand-hover": "var(--tenant-primary-strong)",
  "--color-brand-soft": "var(--tenant-primary-soft)",
  "--color-accent": "var(--tenant-accent)",
  "--tenant-ring": "color-mix(in srgb, var(--tenant-primary) 35%, transparent)",
  "--shadow-focus": "0 0 0 3px var(--tenant-ring)",
};

export function buildThemeStyle(input: ThemeTokens): Record<string, string> {
  // ร้านที่ใช้ชุดสีสำเร็จรูปได้ค่าล่าสุดของชุดนั้นเสมอ (แถวเก่าในฐานข้อมูลยังเก็บเฉดที่จางกว่า)
  const preset = THEME_PRESETS.find((item) => item.id === input.presetId && item.id !== CUSTOM_THEME_PRESET_ID);
  const theme = preset ? toThemeTokens(preset) : input;
  return {
    // ตัวแปรชุดนี้ใน :root คำนวณจากสีเริ่มต้นไปแล้ว ต้องประกาศซ้ำที่นี่ ปุ่มหลักจึงได้สีของร้าน
    ...THEME_ALIASES,
    "--tenant-on-primary": textOnFill(theme.primaryColor),
    // สีตอนชี้/กดปุ่มมักเข้มกว่าสีหลักมาก จึงเลือกสีตัวหนังสือแยกกัน
    "--tenant-on-primary-strong": textOnFill(theme.primaryStrongColor),
    "--tenant-primary": theme.primaryColor,
    "--tenant-primary-strong": theme.primaryStrongColor,
    "--tenant-primary-soft": theme.primarySoftColor,
    "--tenant-accent": theme.accentColor,
  };
}
