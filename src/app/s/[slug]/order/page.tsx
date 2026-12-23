import type { Metadata } from "next";
import { loadOnlineMenu } from "@/modules/online-orders/menu";
import { resolveOrderingStore } from "@/modules/online-orders/public";
import { OrderApp } from "./OrderApp";
import { OrderingClosedActions } from "./OrderingClosedActions";
import { orderAppStoreProps } from "./order-props";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const resolved = await resolveOrderingStore(slug);
  return {
    title: resolved.ok ? `สั่งออนไลน์ · ${resolved.store.storeName}` : "สั่งออนไลน์",
    robots: { index: false },
  };
}

export default async function OnlineOrderPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const resolved = await resolveOrderingStore(slug);
  if (!resolved.ok) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-lg font-semibold">{resolved.reason}</p>
        <OrderingClosedActions
          phone={resolved.phone}
          backHref={resolved.siteOpen ? `/s/${encodeURIComponent(slug)}` : null}
          backLabel="ดูเมนูและข้อมูลร้าน"
        />
      </main>
    );
  }
  const { store } = resolved;
  const menu = await loadOnlineMenu(store.storeId);
  return (
    <OrderApp {...orderAppStoreProps(store)} menu={menu} />
  );
}
