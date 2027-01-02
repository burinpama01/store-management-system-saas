import { GUIDE_CHAPTERS } from "./chapters";
import type { GuideChapter } from "./types";

export { GUIDE_CHAPTERS, GUIDE_GROUPS } from "./chapters";
export type { GuideChapter, GuideClip, GuideSection, GuideSurface, GuideTrouble } from "./types";

export function guideChapterBySlug(slug: string): GuideChapter | null {
  return GUIDE_CHAPTERS.find((chapter) => chapter.slug === slug) ?? null;
}

export interface GuideTextPart {
  text: string;
  strong: boolean;
}

/** แยก **ชื่อปุ่ม** ออกจากข้อความปกติ */
export function guideTextParts(text: string): GuideTextPart[] {
  return text
    .split("**")
    .map((part, index) => ({ text: part, strong: index % 2 === 1 }))
    .filter((part) => part.text !== "");
}
