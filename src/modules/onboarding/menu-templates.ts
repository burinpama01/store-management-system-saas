import { z } from "zod";
import rawTemplates from "./menu-templates.json";
import type { BusinessMode } from "./setup-profile";

export type StarterOption = { name: string; adjustment: number; default?: boolean };
export type StarterGroup = { name: string; type: string; required: boolean; min: number; max: number; options: StarterOption[] };
export type StarterItem = { category: string; name: string; price: number; variants?: StarterOption[]; groups?: StarterGroup[] };
export type StarterTemplate = { id: string; mode: BusinessMode; title: string; description: string; items: StarterItem[] };
export const TEMPLATE_VERSION = 1;
export const MENU_TEMPLATES = rawTemplates as StarterTemplate[];

export function templatesForMode(mode: BusinessMode | null) {
  return MENU_TEMPLATES.filter((template) => template.mode === mode);
}

const price = z.number().finite().min(0).max(999999).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001);
export const templateImportSchema = z.object({
  storeId: z.string().uuid(),
  templateId: z.string().min(1).max(30),
  version: z.literal(TEMPLATE_VERSION),
  items: z.array(z.object({
    index: z.number().int().nonnegative(),
    name: z.string().trim().min(1).max(120),
    price,
  }).strict()).min(1).max(100),
}).strict();

export function resolveTemplateImport(input: unknown, mode: BusinessMode | null) {
  const parsed = templateImportSchema.safeParse(input);
  if (!parsed.success) return null;
  const template = templatesForMode(mode).find((candidate) => candidate.id === parsed.data.templateId);
  if (!template) return null;
  const keys = new Set<number>();
  const names = new Set<string>();
  const items = [];
  for (const selected of parsed.data.items) {
    const source = template.items[selected.index];
    if (!source || keys.has(selected.index)) return null;
    const duplicate = `${source.category.trim().toLowerCase()}\u0000${selected.name.toLowerCase()}`;
    if (names.has(duplicate)) return null;
    keys.add(selected.index);
    names.add(duplicate);
    // All category and option data originate from a versioned system template, not the client.
    items.push({ ...source, key: JSON.stringify([source.category, source.name]), name: selected.name, price: selected.price });
  }
  return { storeId: parsed.data.storeId, templateId: template.id, version: TEMPLATE_VERSION, items };
}


export type MarkupMode = "percent" | "baht";
/** คำนวณจากราคาแนะนำเสมอ ไม่บวกทบกับราคาที่เคยปรับ */
export function applySuggestedMarkup(basePrice: number, mode: MarkupMode, amount: number): number | null {
  if (!Number.isFinite(basePrice) || basePrice < 0 || !Number.isFinite(amount) || amount < 0 ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.00001 ||
      (mode !== "percent" && mode !== "baht")) return null;
  const total = mode === "percent" ? basePrice * (1 + amount / 100) : basePrice + amount;
  const rounded = Math.round((total + Number.EPSILON) * 100) / 100;
  return price.safeParse(rounded).success ? rounded : null;
}
