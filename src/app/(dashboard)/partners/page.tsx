import { listAccountingCategories } from "@/modules/accounting/repository";
import { getStoreLocalDate } from "@/modules/attendance/date";
import { getPartnerAccess } from "@/modules/partners/access";
import { shareSetForMonth, summarizePartners } from "@/modules/partners/ledger";
import { ENTRIES_PAGE_SIZE, listTagCandidates, loadPartnerBook } from "@/modules/partners/repository";
import { listStoreMemberships } from "@/modules/settings/repository";
import { pageMetadata } from "@/shared/navigation/page-titles";
import { PartnerBookView } from "./PartnerBookView";

export const metadata = pageMetadata("/partners");

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Notice({ title, message }: { title: string; message: string }) {
  return (
    <section className="page-shell max-w-3xl">
      <div className="rounded-md border border-amber-200 bg-amber-50 p-5">
        <p className="text-sm font-bold text-amber-900">{title}</p>
        <p className="mt-2 text-sm text-amber-800">{message}</p>
      </div>
    </section>
  );
}

export default async function PartnersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ctx, decision } = await getPartnerAccess();
  if (!decision.allowed) return <Notice title="สมุดหุ้นส่วนยังใช้ไม่ได้" message={decision.message} />;

  const params = await searchParams;
  const page = Math.max(1, Number.parseInt(String(params.page ?? "1"), 10) || 1);
  const tagId = typeof params.tag === "string" && UUID_RE.test(params.tag) ? params.tag : null;
  const today = getStoreLocalDate(ctx.storeTimezone);
  const canEdit = decision.canEdit;

  const [book, categories, candidates, members] = await Promise.all([
    loadPartnerBook(ctx.storeId, page),
    canEdit ? listAccountingCategories(ctx.storeId) : null,
    canEdit ? listTagCandidates(ctx.storeId, tagId) : [],
    canEdit ? listStoreMemberships(ctx.organizationId, ctx.storeId) : null,
  ]);
  if (!book.data) return <Notice title="สมุดหุ้นส่วน" message={book.error} />;

  const month = today.slice(0, 7);
  const shares = shareSetForMonth(book.data.shareSets, month);
  return (
    <PartnerBookView
      canEdit={canEdit}
      today={today}
      partners={book.data.partners}
      summaries={summarizePartners(book.data.partners, book.data.totals, shares)}
      shareSets={book.data.shareSets}
      entries={book.data.entries}
      events={book.data.events}
      page={page}
      totalPages={Math.max(1, Math.ceil(book.data.entryCount / ENTRIES_PAGE_SIZE))}
      categories={(categories?.data ?? []).filter((c) => c.type === "expense").map((c) => ({ id: c.id, name: c.name }))}
      candidates={candidates}
      initialTagId={candidates.some((c) => c.id === tagId) ? tagId : null}
      members={(members?.data ?? []).map((m) => ({ userId: m.userId, label: m.email }))}
    />
  );
}
