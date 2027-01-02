import { getInventoryAccess } from "@/modules/inventory/access";
import { listRestockConfigs, loadRestockSheet } from "@/modules/inventory/restock-repository";
import { CostingHeader, CostingLocked } from "../CostingChrome";
import { RestockManager } from "./RestockManager";
import { pageMetadata } from "@/shared/navigation/page-titles";

export const metadata = pageMetadata("/costing/restock");

export const dynamic = "force-dynamic";

export default async function CostingRestockPage() {
  const { ctx, decision } = await getInventoryAccess();
  if (!decision.allowed) return <CostingLocked message={decision.message} />;
  const [sheetRes, configRes] = await Promise.all([loadRestockSheet(ctx.storeId), listRestockConfigs(ctx.storeId)]);
  const error = sheetRes.error ?? configRes.error;
  if (error || !sheetRes.data || !configRes.data) return <CostingLocked message={error ?? "โหลดข้อมูลไม่สำเร็จ"} />;

  return (
    <section className="page-shell max-w-5xl space-y-5">
      <CostingHeader
        active="/costing/restock"
        title="ต้องสั่ง"
        description="ของที่ต้องสั่งหรือซื้อวันนี้ และของที่สั่งแล้วรอเข้า · คิดจากยอดที่นับล่าสุด"
      />
      <RestockManager sheet={sheetRes.data} configs={configRes.data} canEdit={decision.canManageSuppliers} />
    </section>
  );
}
