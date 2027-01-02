import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GUIDE_CHAPTERS, guideChapterBySlug, type GuideSurface } from "@/modules/guide";
import { GlassPanel, MarketingFooter, MarketingHeader } from "@/shared/components/marketing/MarketingShell";
import { GuideText } from "../GuideText";

export const dynamic = "force-static";
// ห้ามตั้ง dynamicParams = false: revalidatePath("/", "layout") (เช่น ตอนร้านเปิดเช็กลิสต์) ล้างหน้าที่สร้างไว้
// แล้ว Next สร้างใหม่ไม่ได้ ทุกบทจะกลายเป็น 404 จนกว่าจะ deploy ใหม่ · บทที่ไม่มีจริงใช้ notFound() ด้านล่าง

type GuideChapterPageProps = { params: Promise<{ slug: string }> };

const SURFACE_LABEL: Record<GuideSurface, string> = {
  web: "เว็บและโปรแกรม Windows",
  app: "แอป StoreOS POS บนแท็บเล็ต",
};

export function generateStaticParams() {
  return GUIDE_CHAPTERS.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: GuideChapterPageProps): Promise<Metadata> {
  const chapter = guideChapterBySlug((await params).slug);
  return chapter ? { title: `${chapter.title} | วิธีใช้ StoreOS`, description: chapter.summary } : {};
}

export default async function GuideChapterPage({ params }: GuideChapterPageProps) {
  const chapter = guideChapterBySlug((await params).slug);
  if (!chapter) notFound();
  const next = GUIDE_CHAPTERS.find((item) => item.number === chapter.number + 1);

  return (
    <main className="marketing-page">
      <MarketingHeader />
      <article className="mx-auto grid w-full max-w-3xl gap-4 py-8 sm:py-12">
        <GlassPanel className="p-5 sm:p-7">
          <Link href="/guide" className="inline-flex min-h-11 items-center text-sm font-bold text-[var(--tenant-primary-strong)]">
            ← วิธีใช้ทั้งหมด
          </Link>
          <h1 className="mt-1 text-2xl font-black text-[var(--ink)] sm:text-3xl">
            {chapter.number}. {chapter.title}
          </h1>
          <p className="mt-2 text-base leading-7 text-[var(--ink-2)]">{chapter.summary}</p>
          <dl className="mt-4 grid gap-2 text-sm leading-7 text-[var(--ink-2)]">
            <div>
              <dt className="inline font-black text-[var(--ink)]">ใครทำได้: </dt>
              <dd className="inline">{chapter.who}</dd>
            </div>
            <div>
              <dt className="inline font-black text-[var(--ink)]">แพ็กเกจ: </dt>
              <dd className="inline">{chapter.plan}</dd>
            </div>
          </dl>
          <h2 className="mt-4 text-base font-black text-[var(--ink)]">ก่อนเริ่ม</h2>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-7 text-[var(--ink-2)]">
            {chapter.before.map((item) => (
              <li key={item}>
                <GuideText text={item} />
              </li>
            ))}
          </ul>
        </GlassPanel>

        {chapter.clip ? (
          <GlassPanel className="p-5 sm:p-7">
            <h2 className="text-lg font-black text-[var(--ink)]">ดูเป็นคลิป ({chapter.clip.seconds} วินาที)</h2>
            <p className="mt-1 text-sm leading-7 text-[var(--ink-2)]">หน้าจอบน{chapter.clip.scope} ไม่มีเสียงพูด อ่านคำบรรยายตามได้</p>
            <video
              className="mt-3 aspect-square w-full max-w-md rounded-xl"
              src={chapter.clip.src}
              poster={chapter.clip.poster}
              controls
              playsInline
              preload="none"
            />
          </GlassPanel>
        ) : null}

        {chapter.sections.map((section) => (
          <GlassPanel key={section.id} className="p-5 sm:p-7">
            <h2 id={section.id} className="scroll-mt-24 text-lg font-black text-[var(--ink)]">
              {section.title}
            </h2>
            {section.surface ? (
              <p className="mt-1 text-sm font-bold text-[var(--tenant-primary-strong)]">{SURFACE_LABEL[section.surface]}</p>
            ) : null}
            {section.intro ? (
              <p className="mt-2 text-sm leading-7 text-[var(--ink-2)]">
                <GuideText text={section.intro} />
              </p>
            ) : null}
            <ol className="mt-3 list-decimal space-y-2 pl-6 text-base leading-7 text-[var(--ink-2)]">
              {section.steps.map((step) => (
                <li key={step}>
                  <GuideText text={step} />
                </li>
              ))}
            </ol>
            {section.note ? (
              <p className="mt-3 rounded-xl border border-[var(--border)] p-3 text-sm leading-7 text-[var(--ink-2)]">
                <GuideText text={section.note} />
              </p>
            ) : null}
          </GlassPanel>
        ))}

        <GlassPanel className="p-5 sm:p-7">
          <h2 className="text-lg font-black text-[var(--ink)]">ทำถูกแล้วจะเห็น</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-7 text-[var(--ink-2)]">
            {chapter.expect.map((item) => (
              <li key={item}>
                <GuideText text={item} />
              </li>
            ))}
          </ul>
        </GlassPanel>

        <GlassPanel className="p-5 sm:p-7">
          <h2 className="text-lg font-black text-[var(--ink)]">ถ้าติด</h2>
          <dl className="mt-2 grid gap-3 text-sm leading-7 text-[var(--ink-2)]">
            {chapter.trouble.map(({ problem, fix }) => (
              <div key={problem}>
                <dt className="font-black text-[var(--ink)]">{problem}</dt>
                <dd>{fix}</dd>
              </div>
            ))}
          </dl>
        </GlassPanel>

        {next ? (
          <Link href={`/guide/${next.slug}`} className="btn-primary min-h-11 text-center">
            บทต่อไป: {next.title}
          </Link>
        ) : null}
      </article>
      <MarketingFooter showSupportEmail />
    </main>
  );
}
