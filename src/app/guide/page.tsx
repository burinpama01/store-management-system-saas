import type { Metadata } from "next";
import Link from "next/link";
import { GUIDE_CHAPTERS } from "@/modules/guide";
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
          <p className="mt-3 text-base text-[var(--ink-2)]">เริ่มจากบทแรกแล้วไล่ตามลำดับ ร้านจะพร้อมขายเมื่อจบบทที่ 4</p>
        </GlassPanel>
        <ol className="grid list-none gap-4 p-0">
          {GUIDE_CHAPTERS.map((chapter) => (
            <li key={chapter.slug}>
              <Link href={`/guide/${chapter.slug}`} className="block">
                <GlassPanel className="p-5 sm:p-6">
                  <h2 className="text-lg font-black text-[var(--ink)]">
                    {chapter.number}. {chapter.title}
                  </h2>
                  <p className="mt-1 text-sm leading-7 text-[var(--ink-2)]">{chapter.summary}</p>
                </GlassPanel>
              </Link>
            </li>
          ))}
        </ol>
      </section>
      <MarketingFooter showSupportEmail />
    </main>
  );
}
