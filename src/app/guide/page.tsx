import type { Metadata } from "next";
import Link from "next/link";
import { GUIDE_CHAPTERS, GUIDE_GROUPS } from "@/modules/guide";
import { GlassPanel, MarketingFooter, MarketingHeader } from "@/shared/components/marketing/MarketingShell";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "วิธีใช้ StoreOS",
  description: "คู่มือใช้งาน StoreOS ทีละขั้น ตั้งแต่เพิ่มเมนูจนปิดร้าน",
};

export default function GuideIndexPage() {
  return (
    <main className="marketing-page">
      <MarketingHeader />
      <section className="mx-auto grid w-full max-w-4xl gap-4 py-10 sm:py-14">
        <GlassPanel className="p-6 sm:p-8">
          <h1 className="text-3xl font-black text-[var(--ink)] sm:text-4xl">วิธีใช้ StoreOS</h1>
          <p className="mt-3 text-base text-[var(--ink-2)]">ทำบทที่ 1 ถึง 4 ให้ครบ ร้านก็พร้อมขาย บทที่เหลือเลือกอ่านตามที่ร้านใช้</p>
        </GlassPanel>
        {GUIDE_GROUPS.map((group) => (
          <section key={group.title} className="grid gap-4">
            <h2 className="mt-4 text-xl font-black text-[var(--ink)]">{group.title}</h2>
            <ol className="grid list-none gap-4 p-0">
              {GUIDE_CHAPTERS.filter(({ number }) => number >= group.from && number <= group.to).map((chapter) => (
                <li key={chapter.slug}>
                  <Link href={`/guide/${chapter.slug}`} className="block">
                    <GlassPanel className="p-5 sm:p-6">
                      <h3 className="text-lg font-black text-[var(--ink)]">
                        {chapter.number}. {chapter.title}
                      </h3>
                      <p className="mt-1 text-sm leading-7 text-[var(--ink-2)]">{chapter.summary}</p>
                    </GlassPanel>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </section>
      <MarketingFooter showSupportEmail />
    </main>
  );
}
