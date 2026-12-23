import { notFound } from "next/navigation";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import {
  DEFAULT_BILLING_STATE,
  getPlanFeatures,
} from "@/modules/billing/types";
import {
  getStoreBySlug,
  getTableById,
  listPublicMenu,
} from "@/modules/stores/public-repository";
import { nowMs } from "@/shared/utils/time";
import { resolveQrMusicEligibility } from "@/modules/music-requests/gates";
import { ReloadButton } from "@/shared/components/ReloadButton";
import { tableDisplayName } from "@/shared/utils/table-name";
import QrOrderingApp from "./QrOrderingApp";
import { TableClosedNotice } from "./TableServicePanel";

export const dynamic = "force-dynamic";

interface QrOrderPageProps {
  params: Promise<{ storeSlug: string; tableId: string }>;
  searchParams: Promise<{ s?: string | string[] }>;
}

export default async function QrOrderPage({ params, searchParams }: QrOrderPageProps) {
  const { storeSlug, tableId } = await params;
  const sp = await searchParams;
  const querySessionId = typeof sp.s === "string" ? sp.s : null;

  if (storeSlug.length > 100 || tableId.length > 100) notFound();

  const [storeRes, tableRes] = await Promise.all([
    getStoreBySlug(storeSlug),
    getTableById(tableId),
  ]);

  if (storeRes.error || !storeRes.data) notFound();
  if (tableRes.error || !tableRes.data) notFound();

  const store = storeRes.data;
  const table = tableRes.data;

  if (!store.isActive) {
    return (
      <main className="min-h-screen bg-white flex flex-col items-center justify-center p-8 max-w-sm mx-auto text-center">
        <p className="text-lg font-semibold text-gray-700">ร้านปิดอยู่ในขณะนี้</p>
        <p className="text-base text-gray-600 mt-2">กรุณาลองใหม่อีกครั้งภายหลัง</p>
        <div className="mt-4 w-full"><ReloadButton /></div>
      </main>
    );
  }

  const billingState =
    (await getOrganizationBillingState(store.organizationId)) ??
    DEFAULT_BILLING_STATE;
  const features = getPlanFeatures(billingState);

  if (!features.qrOrdering) {
    return (
      <main className="min-h-screen bg-white flex flex-col items-center justify-center p-8 max-w-sm mx-auto text-center">
        <p className="text-lg font-semibold text-gray-700">
          ร้านนี้ยังไม่รับออร์เดอร์ผ่าน QR
        </p>
        <p className="text-base text-gray-600 mt-2">
          กรุณาแจ้งพนักงานเพื่อรับออร์เดอร์ที่โต๊ะ
        </p>
        <div className="mt-4 w-full"><ReloadButton /></div>
      </main>
    );
  }

  if (!store.qrOrderingEnabled) {
    return (
      <main className="min-h-screen bg-white flex flex-col items-center justify-center p-8 max-w-sm mx-auto text-center">
        <p className="text-lg font-semibold text-gray-700">ยังไม่เปิดรับออร์เดอร์ผ่าน QR</p>
        <p className="text-base text-gray-600 mt-2">กรุณาแจ้งพนักงานเพื่อรับออร์เดอร์ที่โต๊ะ</p>
        <div className="mt-4 w-full"><ReloadButton /></div>
      </main>
    );
  }

  if (table.storeId !== store.id || !table.isActive || !table.qrEnabled) {
    return (
      <main className="min-h-screen bg-white flex flex-col items-center justify-center p-8 max-w-sm mx-auto text-center">
        <p className="text-lg font-semibold text-gray-700">โต๊ะนี้ยังไม่พร้อมรับออร์เดอร์</p>
        <p className="text-base text-gray-600 mt-2">กรุณาแจ้งพนักงานเพื่อช่วยตรวจสอบ</p>
        <div className="mt-4 w-full"><ReloadButton /></div>
      </main>
    );
  }

  // Timed session gate: ordering is only allowed while the table session is active.
  // "ไม่จับเวลา" = session_started_at ถูกเซ็ต แต่ session_expires_at เป็น null → เปิดตลอด
  const now = nowMs();
  const expiresAt = table.sessionExpiresAt ? Date.parse(table.sessionExpiresAt) : null;
  const startedAt = table.sessionStartedAt ? Date.parse(table.sessionStartedAt) : null;
  const sessionActive =
    (expiresAt !== null && expiresAt > now) || (startedAt !== null && expiresAt === null);
  // customer_self (table_bound): the customer may browse the menu and open the
  // table themselves by placing the first order, even without an active session.
  const canSelfOpen =
    store.qrOrderingMode === "table_bound" && store.tableOpenPolicy === "customer_self";

  const musicEligibility = resolveQrMusicEligibility({
    qrMode: store.qrOrderingMode,
    querySessionId,
    currentSessionId: table.currentSessionId ?? null,
    sessionActive,
    isEnterprise: features.musicRequest,
    musicLicenseStatus: store.musicLicenseStatus,
    musicRequestEnabled: store.musicRequestEnabled,
  });

  // session_printed: a printed QR is only valid for its own active session.
  // Once the bill is settled (session cleared) or replaced, the whole QR expires.
  if (store.qrOrderingMode === "session_printed" && musicEligibility.expiredWholeQr) {
    return (
      <main className="min-h-screen bg-white flex flex-col items-center justify-center p-8 max-w-sm mx-auto text-center">
        <TableClosedNotice
          storeId={store.id}
          tableId={table.id}
          tableLabel={tableDisplayName(table)}
          icon="⏰"
          title="QR หมดอายุแล้ว"
          message="กดเรียกพนักงานเพื่อขอ QR ใหม่ แล้วสแกนเพื่อสั่งอาหารหรือขอเพลง"
          serviceButtons={store.serviceButtons}
        />
      </main>
    );
  }

  // Food ordering needs an active session. When food is unavailable but the
  // customer can still use the music tab (table_bound) or open the table
  // themselves (customer_self), fall through to the app.
  if (!sessionActive && !musicEligibility.canViewQueue && !canSelfOpen) {
    const expired = expiresAt !== null && expiresAt <= now;
    return (
      <main className="min-h-screen bg-white flex flex-col items-center justify-center p-8 max-w-sm mx-auto text-center">
        <TableClosedNotice
          storeId={store.id}
          tableId={table.id}
          tableLabel={tableDisplayName(table)}
          icon={expired ? "⏰" : "🍽️"}
          title={expired ? "หมดเวลาสั่งอาหารแล้ว" : "ยังไม่ได้เปิดโต๊ะ"}
          message={
            expired
              ? "เวลาใช้งาน QR ของโต๊ะนี้หมดแล้ว กดเรียกพนักงานหากต้องการสั่งเพิ่ม"
              : "กดเรียกพนักงานให้เปิดโต๊ะ เพื่อเริ่มสั่งอาหาร"
          }
          serviceButtons={store.serviceButtons}
        />
      </main>
    );
  }

  const menuRes = sessionActive || canSelfOpen
    ? await listPublicMenu(store.id)
    : { data: { categories: [], products: [] }, error: null };
  if (menuRes.error || !menuRes.data) {
    return (
      <main className="min-h-screen bg-white flex flex-col items-center justify-center p-8 max-w-sm mx-auto text-center">
        <p className="text-lg font-semibold text-gray-700">ยังไม่สามารถโหลดเมนูได้</p>
        <p className="text-base text-gray-600 mt-2">กรุณาลองใหม่หรือแจ้งพนักงาน</p>
        <div className="mt-4 w-full"><ReloadButton /></div>
      </main>
    );
  }

  const { categories, products } = menuRes.data;

  return (
    <QrOrderingApp
      store={store}
      table={table}
      categories={categories}
      products={products}
      foodOrderingEnabled={sessionActive}
      canSelfOpen={canSelfOpen}
      musicEligibility={musicEligibility}
      querySessionId={querySessionId}
    />
  );
}
