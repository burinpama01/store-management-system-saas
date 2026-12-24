"use server";

import { createSupabaseServiceClient } from "@/server/integrations/supabase/server";
import { getOrganizationBillingState } from "@/modules/billing/billing-service";
import {
  DEFAULT_BILLING_STATE,
  getPlanFeatures,
} from "@/modules/billing/types";
import { generateOrderNumber } from "@/modules/pos/order-number";
import { notifyOwnerSafely } from "@/modules/notifications/dispatcher";
import { notifyLowStockAfterSaleSafely } from "@/modules/stock/notify";
import { loadVariantStockPools } from "@/modules/catalog/repository";
import { availablePoolUnits } from "@/modules/catalog/types";
import { findTableUnpaidContext } from "@/modules/pos/table-unpaid";
import { getCurrentUser } from "@/modules/auth/session";
import {
  computeRequestHash,
  createOperationKey,
  isValidOperationKey,
  type UnifiedPosCancelOrderOutcome,
  type UnifiedPosTableOrderRpcOutcome,
} from "@/modules/unified-pos/envelope";
import type { Json } from "@/server/integrations/supabase/database.types";
import type { SelectedModifier } from "@/modules/pos/types";
import {
  SERVICE_REQUEST_LABEL,
  SERVICE_REQUEST_TYPES,
  type QrOrderLine,
  type QrOrderView,
  type ServiceRequestType,
} from "@/modules/qr-ordering/types";
import { UNIFIED_POS_ERROR_CODES } from "@/modules/unified-pos/contracts";
import {
  composeStaleCancelMessage,
  customerOrderLabel,
  isCancelRejectionMessage,
  mapOrderToCustomerTimeline,
  type CustomerOrderView,
} from "@/modules/qr-ordering/timeline";
import { isVisitPaid, type VisitOrderRow } from "@/modules/qr-ordering/table-visit";
import { tableDisplayName } from "@/shared/utils/table-name";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUUID(s: string): boolean {
  return UUID_RE.test(s);
}

export interface QrOrderItem {
  productId: string;
  variantId?: string;
  modifierOptionIds: string[];
  quantity: number;
  note?: string;
}

/**
 * Server action สำหรับลูกค้าส่งออร์เดอร์ QR (U4):
 *   - operationKey: key ของ request (client สร้างต่อ 1 ครั้งการกดส่งและ reuse เมื่อ retry
 *     ของ request เดียวกัน — ถ้าไม่ส่งมา server จะสร้างให้ต่อ request lifecycle)
 *   - internalStaffContext: ใช้เฉพาะโดย addItemsToTableAction (POS) เพื่อสลับไปเส้นทาง
 *     staff add-items (qr_order_source=false) — actor ต้องเป็น session user คนเดียวกัน
 *     เสมอ (กันการปลอม actor จากการเรียก action ตรง ๆ) และสิทธิ์ pos.use ถูก enforce
 *     ซ้ำที่ชั้น RPC add_items_to_table_v2
 */
export async function submitQrOrderAction(
  storeId: string,
  tableId: string,
  items: QrOrderItem[],
  operationKey?: string,
  internalStaffContext?: { actorUserId: string },
): Promise<{ orderId: string | null; orderNumber: string | null; error: string | null }> {
  return submitTableOrder(storeId, tableId, items, {
    operationKey,
    staffActorUserId: internalStaffContext?.actorUserId ?? null,
  });
}

/** Core ร่วมของ QR submit + staff add-items (ไม่ export — เรียกผ่าน server action ข้างบน) */
async function submitTableOrder(
  storeId: string,
  tableId: string,
  items: QrOrderItem[],
  opts: { operationKey?: string; staffActorUserId: string | null },
): Promise<{ orderId: string | null; orderNumber: string | null; error: string | null }> {
  // --- Input validation ---
  if (!isUUID(storeId) || !isUUID(tableId)) {
    return { orderId: null, orderNumber: null, error: "Invalid request" };
  }
  if (!items.length || items.length > 50) {
    return { orderId: null, orderNumber: null, error: items.length === 0 ? "Cart is empty" : "Too many items" };
  }
  for (const item of items) {
    if (!isUUID(item.productId)) return { orderId: null, orderNumber: null, error: "Invalid request" };
    if (item.variantId !== undefined && !isUUID(item.variantId)) {
      return { orderId: null, orderNumber: null, error: "Invalid request" };
    }
    if (item.modifierOptionIds.length > 20) {
      return { orderId: null, orderNumber: null, error: "Invalid request" };
    }
    for (const id of item.modifierOptionIds) {
      if (!isUUID(id)) return { orderId: null, orderNumber: null, error: "Invalid request" };
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
      return { orderId: null, orderNumber: null, error: "Invalid quantity" };
    }
    if (item.note && item.note.length > 200) {
      return { orderId: null, orderNumber: null, error: "Note is too long" };
    }
  }

  const supabase = await createSupabaseServiceClient();

  // staff path (add-items จาก POS): actor ต้องเป็น session user คนเดียวกันเสมอ —
  // ป้องกันการปลอม uuid ของพนักงานคนอื่นผ่านการเรียก server action ตรง ๆ
  // (สิทธิ์ pos.use ถูก enforce อีกชั้นที่ RPC add_items_to_table_v2)
  if (opts.staffActorUserId) {
    const sessionUser = await getCurrentUser();
    if (!sessionUser || sessionUser.id !== opts.staffActorUserId) {
      return { orderId: null, orderNumber: null, error: "Invalid request" };
    }
  }

  // Verify store
  const { data: store, error: storeErr } = await supabase
    .from("stores")
    .select("id, organization_id, qr_ordering_enabled, is_active, timezone, qr_ordering_mode, table_open_policy, unified_pos_enabled")
    .eq("id", storeId)
    .single();
  if (storeErr || !store) return { orderId: null, orderNumber: null, error: "Store not found" };
  if (!store.is_active) return { orderId: null, orderNumber: null, error: "Store is closed" };
  const billingState =
    (await getOrganizationBillingState(store.organization_id)) ??
    DEFAULT_BILLING_STATE;
  const features = getPlanFeatures(billingState);
  if (!features.qrOrdering) {
    return {
      orderId: null,
      orderNumber: null,
      error: "QR ordering is not available in the current package",
    };
  }
  if (!store.qr_ordering_enabled) {
    return { orderId: null, orderNumber: null, error: "QR ordering is disabled for this store" };
  }

  // Verify table — fetch number from DB, not from client
  const { data: table, error: tableErr } = await supabase
    .from("tables")
    .select("id, store_id, number, qr_enabled, is_active, session_started_at, session_expires_at, current_session_id")
    .eq("id", tableId)
    .single();
  if (tableErr || !table) return { orderId: null, orderNumber: null, error: "Table not found" };
  if (table.store_id !== storeId) return { orderId: null, orderNumber: null, error: "Invalid table" };
  if (!table.is_active || !table.qr_enabled) {
    return { orderId: null, orderNumber: null, error: "Table is not available for QR ordering" };
  }
  // Timed session gate: orders need an active table session. For stores that let
  // customers open the table themselves (table_bound + customer_self), the first
  // order opens the session automatically; otherwise reject (staff must open it).
  // "ไม่จับเวลา" = session_started_at ถูกเซ็ต แต่ session_expires_at เป็น null → เปิดตลอด
  const sessionExpiry = table.session_expires_at ? Date.parse(table.session_expires_at) : null;
  const sessionStarted = table.session_started_at ? Date.parse(table.session_started_at) : null;
  const sessionActive =
    (sessionExpiry !== null && sessionExpiry > Date.now()) ||
    (sessionStarted !== null && sessionExpiry === null);
  if (!sessionActive) {
    const canSelfOpen =
      store.qr_ordering_mode === "table_bound" && store.table_open_policy === "customer_self";
    if (!canSelfOpen) {
      return { orderId: null, orderNumber: null, error: "หมดเวลาสั่งอาหารของโต๊ะนี้แล้ว กรุณาแจ้งพนักงาน" };
    }
    // รอบโต๊ะใหม่ต้องไม่ติดบิลของลูกค้ารอบก่อน — มีบิลค้าง/อ่านไม่ได้ = ให้พนักงานเช็คบิลก่อน
    const unpaid = await findTableUnpaidContext(supabase, storeId, tableId);
    if (!unpaid.ok || unpaid.hasUnpaid) {
      return { orderId: null, orderNumber: null, error: "โต๊ะนี้ยังมีบิลค้างจากรอบก่อน กรุณาแจ้งพนักงาน" };
    }
    if (!store.unified_pos_enabled) {
      // เส้นทางเดิม (v1): เปิด session แยกก่อนสร้าง order — เส้นทาง v2 จะ auto-open
      // ใน RPC เองแบบ atomic (lock table row + เปิด session + สร้าง order ใน transaction เดียว)
      const { error: openErr } = await supabase.rpc("open_table_session_self", {
        p_store_id: storeId,
        p_table_id: tableId,
      });
      if (openErr) {
        return { orderId: null, orderNumber: null, error: "ไม่สามารถเปิดโต๊ะได้ กรุณาแจ้งพนักงาน" };
      }
    }
  }

  // Batch-fetch products
  const productIds = [...new Set(items.map((i) => i.productId))];
  const { data: productRows, error: productsErr } = await supabase
    .from("products")
    .select("id, store_id, name, base_price, is_active, available_for_qr, out_of_stock, kitchen_station_id")
    .in("id", productIds);
  if (productsErr) return { orderId: null, orderNumber: null, error: "Failed to verify menu items" };

  const productMap = new Map((productRows ?? []).map((p) => [p.id, p]));
  const kitchenStationIds = [
    ...new Set((productRows ?? []).map((p) => p.kitchen_station_id).filter((id): id is string => Boolean(id))),
  ];
  const { data: activeStationRows, error: stationsErr } = kitchenStationIds.length > 0
    ? await supabase
        .from("kitchen_stations")
        .select("id")
        .eq("store_id", storeId)
        .eq("is_active", true)
        .in("id", kitchenStationIds)
    : { data: [], error: null };
  if (stationsErr) {
    return { orderId: null, orderNumber: null, error: "Failed to verify menu items" };
  }
  const activeKitchenStationIds = new Set((activeStationRows ?? []).map((station) => station.id));
  for (const id of productIds) {
    const p = productMap.get(id);
    if (!p || p.store_id !== storeId) return { orderId: null, orderNumber: null, error: "Menu item not found" };
    if (!p.is_active || !p.available_for_qr) {
      return { orderId: null, orderNumber: null, error: "Menu item is not available" };
    }
    if (p.out_of_stock) {
      return { orderId: null, orderNumber: null, error: `${p.name} ของหมดแล้ว` };
    }
    if (!p.kitchen_station_id || !activeKitchenStationIds.has(p.kitchen_station_id)) {
      return {
        orderId: null,
        orderNumber: null,
        error: "QR menu item must be assigned to a kitchen station",
      };
    }
  }

  // Batch-fetch all active variants for selected products so server can enforce required size choices.
  const variantMap = new Map<string, {
    id: string;
    product_id: string;
    name: string;
    price_adjustment: number;
    stock_quantity: number | null;
    reserved_quantity: number | null;
    track_stock: boolean;
    is_active: boolean;
  }>();
  const variantsByProduct = new Map<string, Array<{
    id: string;
    product_id: string;
    name: string;
    price_adjustment: number;
    stock_quantity: number | null;
    reserved_quantity: number | null;
    track_stock: boolean;
    is_active: boolean;
  }>>();
  {
    const { data: variantRows, error: varErr } = await supabase
      .from("product_variants")
      .select("id, product_id, name, price_adjustment, stock_quantity, reserved_quantity, track_stock, is_active")
      .in("product_id", productIds)
      .eq("is_active", true);
    if (varErr) return { orderId: null, orderNumber: null, error: "Failed to verify variants" };
    for (const v of (variantRows ?? [])) {
      variantMap.set(v.id, v);
      const next = variantsByProduct.get(v.product_id) ?? [];
      next.push(v);
      variantsByProduct.set(v.product_id, next);
    }
  }

  // Stock Pool ของ variant เหล่านี้ — variant ที่ผูก Pool ใช้ยอด Pool เป็นเกณฑ์
  // (RPC ไม่ตัด stock_quantity ให้รายการที่ผูก Pool ค่านั้นจึงค้างและใช้ตัดสินไม่ได้)
  const poolByVariant = await loadVariantStockPools(supabase, [...variantMap.keys()]);

  // Batch-fetch modifier groups/options for selected products so required/min/max rules are server-enforced.
  const { data: groupRows, error: groupErr } = await supabase
    .from("modifier_groups")
    .select("id, product_id, name, selection_type, is_required, min_selections, max_selections")
    .in("product_id", productIds);
  if (groupErr) return { orderId: null, orderNumber: null, error: "Failed to verify modifiers" };
  const groupMap = new Map<string, { id: string; product_id: string; name: string; selection_type: string; is_required: boolean; min_selections: number; max_selections: number }>();
  const groupsByProduct = new Map<string, { id: string; product_id: string; name: string; selection_type: string; is_required: boolean; min_selections: number; max_selections: number }[]>();
  for (const g of (groupRows ?? [])) {
    groupMap.set(g.id, g);
    const next = groupsByProduct.get(g.product_id) ?? [];
    next.push(g);
    groupsByProduct.set(g.product_id, next);
  }

  const groupIds = (groupRows ?? []).map((g) => g.id);
  const optionIds = [...new Set(items.flatMap((i) => i.modifierOptionIds))];
  const optionMap = new Map<string, { id: string; modifier_group_id: string; name: string; price_adjustment: number; is_active: boolean }>();
  const optionsByGroup = new Map<string, { id: string; modifier_group_id: string; name: string; price_adjustment: number; is_active: boolean }[]>();
  if (groupIds.length > 0) {
    const { data: optionRows, error: optErr } = await supabase
      .from("modifier_options")
      .select("id, modifier_group_id, name, price_adjustment, is_active")
      .in("modifier_group_id", groupIds)
      .eq("is_active", true);
    if (optErr) return { orderId: null, orderNumber: null, error: "Failed to verify modifiers" };
    for (const o of (optionRows ?? [])) {
      optionMap.set(o.id, o);
      const next = optionsByGroup.get(o.modifier_group_id) ?? [];
      next.push(o);
      optionsByGroup.set(o.modifier_group_id, next);
    }
  }
  for (const id of optionIds) {
    if (!optionMap.has(id)) {
      return { orderId: null, orderNumber: null, error: "Invalid modifier selection" };
    }
  }

  // Compute order lines with server-side prices
  let subtotal = 0;
  type OrderLine = {
    productId: string;
    productName: string;
    variantId: string | null;
    variantName: string | null;
    modifiersJson: Json;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    note: string | null;
  };
  const orderLines: OrderLine[] = [];
  const requestedStockByVariant = new Map<string, { requested: number; available: number }>();

  for (const item of items) {
    const product = productMap.get(item.productId)!;
    let unitPrice = product.base_price;
    let variantId: string | null = null;
    let variantName: string | null = null;

    if (item.variantId) {
      const variant = variantMap.get(item.variantId);
      if (!variant || variant.product_id !== item.productId || !variant.is_active) {
        return { orderId: null, orderNumber: null, error: "Invalid variant selection" };
      }
      unitPrice += variant.price_adjustment;
      variantId = variant.id;
      variantName = variant.name;
      const pool = poolByVariant.get(variant.id);
      if (pool) {
        // หลาย variant แชร์ Pool เดียวกันได้ → รวมยอดที่ระดับ Pool
        const current = requestedStockByVariant.get(`pool:${pool.poolId}`) ?? {
          requested: 0,
          available: availablePoolUnits(pool),
        };
        current.requested += item.quantity * pool.consumptionQuantity;
        requestedStockByVariant.set(`pool:${pool.poolId}`, current);
        if (current.requested > current.available) {
          return { orderId: null, orderNumber: null, error: `สต๊อก ${pool.poolName} เหลือไม่พอ` };
        }
      } else if (variant.track_stock && typeof variant.stock_quantity === "number") {
        // ยอดพร้อมขาย = สต๊อกจริง − ยอดจองของออเดอร์ QR ที่ครัวยังไม่รับ (RPC ตรวจซ้ำอีกชั้น)
        const current = requestedStockByVariant.get(variant.id) ?? {
          requested: 0,
          available: variant.stock_quantity - (variant.reserved_quantity ?? 0),
        };
        current.requested += item.quantity;
        requestedStockByVariant.set(variant.id, current);
        if (current.requested > current.available) {
          return { orderId: null, orderNumber: null, error: "สินค้าเหลือไม่พอ" };
        }
      }
    } else if ((variantsByProduct.get(item.productId) ?? []).length > 0) {
      return { orderId: null, orderNumber: null, error: "Variant selection is required" };
    }

    const modifiersJson: {
      modifierGroupId: string;
      modifierGroupName: string;
      option: { id: string; name: string; priceAdjustment: number };
    }[] = [];
    const seenOptions = new Set<string>();
    const selectedByGroup = new Map<string, string[]>();

    for (const optId of item.modifierOptionIds) {
      if (seenOptions.has(optId)) return { orderId: null, orderNumber: null, error: "Duplicate modifier selection" };
      seenOptions.add(optId);
      const opt = optionMap.get(optId);
      if (!opt || !opt.is_active) {
        return { orderId: null, orderNumber: null, error: "Invalid modifier selection" };
      }
      const group = groupMap.get(opt.modifier_group_id);
      if (!group || group.product_id !== item.productId) {
        return { orderId: null, orderNumber: null, error: "Modifier does not belong to the product" };
      }
      const next = selectedByGroup.get(group.id) ?? [];
      next.push(opt.id);
      selectedByGroup.set(group.id, next);
      unitPrice += opt.price_adjustment;
      modifiersJson.push({
        modifierGroupId: group.id,
        modifierGroupName: group.name,
        option: { id: opt.id, name: opt.name, priceAdjustment: opt.price_adjustment },
      });
    }
    for (const group of groupsByProduct.get(item.productId) ?? []) {
      const selectedCount = (selectedByGroup.get(group.id) ?? []).length;
      const minSelections = group.is_required ? Math.max(1, group.min_selections) : group.min_selections;
      if (selectedCount < minSelections) {
        return { orderId: null, orderNumber: null, error: "Required modifier selection is missing" };
      }
      if (selectedCount > group.max_selections) {
        return { orderId: null, orderNumber: null, error: "Too many modifier selections" };
      }
      if (group.selection_type === "single" && selectedCount > 1) {
        return { orderId: null, orderNumber: null, error: "Invalid single-choice modifier selection" };
      }
      for (const optId of selectedByGroup.get(group.id) ?? []) {
        if (!(optionsByGroup.get(group.id) ?? []).some((opt) => opt.id === optId)) {
          return { orderId: null, orderNumber: null, error: "Invalid modifier selection" };
        }
      }
    }

    const totalPrice = unitPrice * item.quantity;
    subtotal += totalPrice;

    orderLines.push({
      productId: item.productId,
      productName: product.name,
      variantId,
      variantName,
      modifiersJson: modifiersJson as unknown as Json,
      quantity: item.quantity,
      unitPrice,
      totalPrice,
      note: item.note?.trim() ?? null,
    });
  }

  const orderNumber = generateOrderNumber({ timeZone: store.timezone });
  const rpcItems = orderLines.map((line) => ({
    product_id: line.productId,
    product_name: line.productName,
    variant_id: line.variantId,
    variant_name: line.variantName,
    modifiers: line.modifiersJson,
    quantity: line.quantity,
    unit_price: line.unitPrice,
    total_price: line.totalPrice,
    note: line.note,
  })) as unknown as Json;

  const notifyNewOrder = (createdOrderId: string, createdOrderNumber: string) => {
    if (table.current_session_id) {
      notifyOwnerSafely({
        type: "new_buffet_order",
        organizationId: store.organization_id,
        storeId,
        title: "มีออเดอร์บุฟเฟต์ใหม่",
        message: `โต๊ะ ${tableDisplayName(table)} ส่งออเดอร์ ${createdOrderNumber} ยอด ${subtotal.toFixed(2)}`,
        metadata: {
          orderId: createdOrderId,
          orderNumber: createdOrderNumber,
          tableId,
          tableNumber: tableDisplayName(table),
          total: subtotal,
          source: "qr",
        },
      });
    } else {
      notifyOwnerSafely({
        type: "new_qr_order",
        organizationId: store.organization_id,
        storeId,
        title: "มีออเดอร์ QR ใหม่",
        message: `โต๊ะ ${tableDisplayName(table)} ส่งออเดอร์ ${createdOrderNumber} ยอด ${subtotal.toFixed(2)}`,
        metadata: {
          orderId: createdOrderId,
          orderNumber: createdOrderNumber,
          tableId,
          tableNumber: tableDisplayName(table),
          total: subtotal,
          source: "qr",
        },
      });
    }
  };

  // --- เส้นทาง v2 (U4): atomic + idempotent — เปิดใช้เมื่อร้านเปิด flag unified_pos_enabled ---
  if (store.unified_pos_enabled) {
    const isStaff = opts.staffActorUserId !== null;
    // key ต่อ 1 ครั้งการส่ง — client ส่งมา (reuse ตอน retry ของ request เดียวกัน) จะใช้ค่านั้น
    const key =
      opts.operationKey && isValidOperationKey(opts.operationKey)
        ? opts.operationKey
        : createOperationKey();
    // hash เฉพาะ semantic ของคำขอ — ห้ามรวม orderNumber (ที่ regenerate ตอน retry)
    // มิฉะนั้น retry ที่ถือ key เดิมจะโดน hash_conflict ทั้งที่เป็นคำขอเดียวกัน
    const requestHash = computeRequestHash({ storeId, tableId, subtotal, items });
    const rpcArgs = {
      p_organization_id: store.organization_id,
      p_store_id: storeId,
      p_table_id: tableId,
      p_order_number: orderNumber,
      p_operation_key: key,
      p_request_hash: requestHash,
      p_subtotal: subtotal,
      p_items: rpcItems,
    };

    // เรียก RPC ด้วยชื่อ literal ต่อเส้นทาง (typed client ตรวจชื่อ/args ระดับ type)
    const { data: outcome, error: rpcErr } = opts.staffActorUserId
      ? await supabase.rpc("add_items_to_table_v2", {
          ...rpcArgs,
          p_actor_user_id: opts.staffActorUserId,
        })
      : await supabase.rpc("create_qr_order_with_items_v2", rpcArgs);
    if (rpcErr) {
      return { orderId: null, orderNumber: null, error: rpcErr.message ?? "Failed to create order" };
    }
    const parsed = outcome as UnifiedPosTableOrderRpcOutcome | null;
    if (!parsed) {
      return { orderId: null, orderNumber: null, error: "Failed to create order" };
    }
    if (parsed.status === "error") {
      return { orderId: null, orderNumber: null, error: parsed.message };
    }
    if (parsed.status === "hash_conflict") {
      return {
        orderId: null,
        orderNumber: null,
        error: "คำขอนี้เคยใช้ไปกับรายการที่ต่างกัน กรุณาตรวจรถเข็นและสั่งใหม่อีกครั้ง",
      };
    }
    if (!parsed.result) {
      // replayed แต่ result หมดอายุถูก purge (retention 30 วัน) — tombstone ยังกัน execute ซ้ำ
      return {
        orderId: null,
        orderNumber: null,
        error: "ไม่พบผลลัพธ์เดิมของคำขอนี้ กรุณาสั่งใหม่อีกครั้ง",
      };
    }

    if (parsed.status === "executed") {
      // แจ้งเตือนเฉพาะ executed — replay ต้องไม่แจ้งซ้ำ
      notifyNewOrder(parsed.result.order_id, parsed.result.order_number);
      // low-stock alert ผูกกับ "การหักสต๊อกจริง": QR หักตอนสร้าง (convention 20260607000006)
      // ส่วน staff (qr_order_source=false) หักตอนชำระ จึงไม่เรียกที่นี่
      if (!isStaff) {
        notifyLowStockAfterSaleSafely(
          store.organization_id,
          storeId,
          parsed.result.order_id,
        );
      }
    }
    return { orderId: parsed.result.order_id, orderNumber: parsed.result.order_number, error: null };
  }

  // --- เส้นทางเดิม (unified_pos_enabled=false): RPC v1 ตามพฤติกรรมเดิมทุกอย่าง ---
  const { data: orderId, error: orderErr } = await supabase.rpc("create_qr_order_with_items", {
    p_organization_id: store.organization_id,
    p_store_id: storeId,
    p_table_id: tableId,
    p_order_number: orderNumber,
    p_subtotal: subtotal,
    p_items: rpcItems,
  });

  if (orderErr || !orderId) {
    return { orderId: null, orderNumber: null, error: orderErr?.message ?? "Failed to create order" };
  }

  notifyNewOrder(orderId, orderNumber);

  notifyLowStockAfterSaleSafely(
    store.organization_id,
    storeId,
    orderId,
  );

  return { orderId, orderNumber, error: null };
}

// --- Customer order tracking + service requests ---

const ORDER_SELECT =
  "id, order_number, status, prep_status, table_id, table_number, total, note, created_at, paid_at, merged_into_order_id";
/** U12: เพิ่ม fulfillment_status (รูปแบบใหม่) — แถวก่อน migration จะได้ default 'new' */
const ITEM_SELECT =
  "id, order_id, product_name, variant_name, kitchen_station_id, kitchen_station_name, modifiers, quantity, unit_price, total_price, note, voided, voided_reason, fulfillment_status";

/** คำขอพนักงานที่ร้านยังไม่ปิด (เฉพาะข้อมูลที่ลูกค้าควรเห็น) */
export interface CustomerServiceRequest {
  type: ServiceRequestType;
  label: string;
  createdAt: string;
}

export interface TableOrdersResult {
  orders: CustomerOrderView[];
  requests: CustomerServiceRequest[];
  /** ออเดอร์ของลูกค้าจ่ายครบแล้ว (รวมที่ถูกย้ายไปบิลโต๊ะ) */
  paid: boolean;
  error: string | null;
}

const NO_TABLE_ORDERS: TableOrdersResult = Object.freeze({ orders: [], requests: [], paid: false, error: null });

/** แถว orders ที่ action อ่าน (โครงตรงกับ ORDER_SELECT) */
interface QrOrderRow {
  id: string;
  order_number: string;
  status: QrOrderView["status"];
  prep_status: string | null;
  table_id: string | null;
  table_number: string | null;
  total: number;
  note: string | null;
  created_at: string;
  paid_at: string | null;
  merged_into_order_id: string | null;
}

/** แถว order_items ที่ action อ่าน (โครงตรงกับ ITEM_SELECT) */
interface QrOrderItemRow {
  id: string;
  order_id: string;
  product_name: string;
  variant_name: string | null;
  kitchen_station_id: string | null;
  kitchen_station_name: string | null;
  modifiers: unknown;
  quantity: number;
  unit_price: number;
  total_price: number;
  note: string | null;
  voided: boolean;
  voided_reason: string | null;
  fulfillment_status: string | null;
}

function toLine(it: QrOrderItemRow): QrOrderLine {
  return {
    id: it.id,
    productName: it.product_name,
    variantName: it.variant_name ?? undefined,
    kitchenStationId: it.kitchen_station_id ?? undefined,
    kitchenStationName: it.kitchen_station_name ?? undefined,
    modifiers: (it.modifiers as unknown as SelectedModifier[]) ?? [],
    quantity: it.quantity,
    unitPrice: it.unit_price,
    totalPrice: it.total_price,
    note: it.note ?? undefined,
    voided: it.voided,
    voidedReason: it.voided_reason ?? undefined,
  };
}

/**
 * U12: ออเดอร์ 1 แถว → มุมมองลูกค้า (timeline) — stage/canCancel มาจาก
 * mapOrderToCustomerTimeline (mapping ตัวเดียวของระบบ) ไม่มี version/key/actor หลุดออกไป
 * (items ส่งเข้า mapping และ lines เรนเดอร์ ใช้อาร์เรย์เดียวกันตามลำดับ index)
 */
function buildCustomerOrderView(row: QrOrderRow, itemRows: QrOrderItemRow[]): CustomerOrderView {
  const timeline = mapOrderToCustomerTimeline({
    status: row.status,
    paidAt: row.paid_at,
    prepStatus: row.prep_status,
    mergedIntoTableBill: Boolean(row.merged_into_order_id),
    items: itemRows.map((it) => ({
      voided: it.voided,
      voidedReason: it.voided_reason,
      fulfillmentStatus: it.fulfillment_status,
    })),
  });
  const items = itemRows.map((it, index) => {
    const line = toLine(it);
    const stageItem = timeline.items[index];
    return stageItem && !stageItem.voided && !line.voided ? { ...line, stage: stageItem.stage } : line;
  });
  return {
    id: row.id,
    orderNumber: row.order_number,
    status: row.status,
    prepStatus: row.prep_status as QrOrderView["prepStatus"],
    tableId: row.table_id ?? undefined,
    tableNumber: row.table_number ?? undefined,
    total: row.total,
    note: row.note ?? undefined,
    createdAt: row.created_at,
    paidAt: row.paid_at ?? undefined,
    stage: timeline.stage,
    outcome: timeline.outcome,
    canCancel: timeline.canCancel,
    items,
  };
}

function groupItemsByOrder(itemRows: QrOrderItemRow[]): Map<string, QrOrderItemRow[]> {
  const byOrder = new Map<string, QrOrderItemRow[]>();
  for (const it of itemRows) {
    const next = byOrder.get(it.order_id) ?? [];
    next.push(it);
    byOrder.set(it.order_id, next);
  }
  return byOrder;
}

/**
 * U12: อ่านออเดอร์ล่าสุดของลูกค้า 1 ออเดอร์ (ใช้ตอน cancel แพ้ race — คืนสถานะ
 * ปัจจุบันให้ UI converge แทน error ทั่วไป)
 */
async function fetchCurrentCustomerOrder(
  supabase: Awaited<ReturnType<typeof createSupabaseServiceClient>>,
  storeId: string,
  orderId: string,
): Promise<CustomerOrderView | null> {
  const { data: row } = await supabase
    .from("orders")
    .select(ORDER_SELECT)
    .eq("store_id", storeId)
    .eq("id", orderId)
    .maybeSingle();
  if (!row) return null;
  const { data: itemRows } = await supabase
    .from("order_items")
    .select(ITEM_SELECT)
    .eq("order_id", row.id);
  return buildCustomerOrderView(row as QrOrderRow, (itemRows ?? []) as QrOrderItemRow[]);
}

/**
 * ออร์เดอร์ของโต๊ะสำหรับหน้าลูกค้า: ทุกออเดอร์ที่ยังเปิดอยู่ของโต๊ะ (รวมที่พนักงาน
 * เพิ่มจาก POS — ลูกค้าต้องเห็นบิลรวมของโต๊ะ) + ออเดอร์ที่เครื่องนี้เคยสั่งตาม id
 * (เก็บใน localStorage เพื่อให้เห็นประวัติที่จ่ายแล้วของตัวเอง)
 *
 * ทุกอย่างถูกจำกัดอยู่ใน "รอบเปิดโต๊ะปัจจุบัน" (created_at >= session_started_at):
 * เปิดโต๊ะรอบใหม่แล้ว ลูกค้าต้องไม่เห็นรายการรอบก่อนที่ชำระ/ค้างไว้
 *
 * U12: คืน CustomerOrderView — stage/canCancel derive ฝั่ง server แล้ว
 * (ลูกค้าไม่เห็น version/operation key/actor id ตาม contract ของ timeline)
 */
export async function getTableOrdersAction(
  storeId: string,
  tableId: string,
  orderIds: string[],
): Promise<TableOrdersResult> {
  if (!isUUID(storeId) || !isUUID(tableId)) return { ...NO_TABLE_ORDERS, error: "Invalid request" };
  const ids = [...new Set(orderIds)].filter(isUUID).slice(0, 50);

  const supabase = await createSupabaseServiceClient();

  // ขอบเขตรอบปัจจุบันของโต๊ะ — ไม่มีรอบเปิดอยู่ = ไม่โชว์ออเดอร์เปิดของโต๊ะ
  // (กันลูกค้ารอบใหม่เห็นบิลค้างของรอบก่อนที่ร้านปิดโต๊ะโดยยังไม่เก็บเงิน)
  const { data: tableRow } = await supabase
    .from("tables")
    .select("session_started_at")
    .eq("id", tableId)
    .eq("store_id", storeId)
    .maybeSingle();
  const sessionStartedAt = tableRow?.session_started_at ?? null;

  const buildMineQuery = () => {
    let q = supabase
      .from("orders")
      .select(ORDER_SELECT)
      .eq("store_id", storeId)
      .eq("table_id", tableId)
      .in("id", ids)
      .order("created_at", { ascending: false });
    // จำกัดประวัติของเครื่องนี้ให้อยู่ในรอบปัจจุบัน — รอบใหม่ไม่เห็นรายการเก่า
    if (sessionStartedAt) q = q.gte("created_at", sessionStartedAt);
    return q;
  };
  // คำขอที่ร้านยังไม่ปิดของรอบนี้ — โชว์ให้ลูกค้ารู้ว่ากดไปแล้ว แม้รีเฟรชหน้า
  const requestsSince = sessionStartedAt ?? new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const [openRes, mineRes, requestsRes] = await Promise.all([
    sessionStartedAt
      ? supabase
          .from("orders")
          .select(ORDER_SELECT)
          .eq("store_id", storeId)
          .eq("table_id", tableId)
          .eq("qr_order_source", true)
          .in("status", ["open", "pending_payment"])
          .gte("created_at", sessionStartedAt)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    ids.length > 0 ? buildMineQuery() : Promise.resolve({ data: [], error: null }),
    supabase
      .from("service_requests")
      .select("type, note, created_at")
      .eq("store_id", storeId)
      .eq("table_id", tableId)
      .eq("status", "pending")
      .gte("created_at", requestsSince)
      .order("created_at", { ascending: true }),
  ]);
  const requests: CustomerServiceRequest[] = (requestsRes.data ?? []).map((row) => ({
    type: row.type as ServiceRequestType,
    label: row.note?.trim() || SERVICE_REQUEST_LABEL[row.type as ServiceRequestType] || "เรียกพนักงาน",
    createdAt: row.created_at,
  }));

  if (openRes.error && mineRes.error) return { ...NO_TABLE_ORDERS, requests, error: "ไม่สามารถโหลดออร์เดอร์ได้" };
  const byId = new Map<string, QrOrderRow>();
  for (const row of [...(openRes.data ?? []), ...(mineRes.data ?? [])]) {
    byId.set(row.id, row as QrOrderRow);
  }
  const rows = [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (rows.length === 0) return { ...NO_TABLE_ORDERS, requests };
  // อ่านชุดใดชุดหนึ่งไม่ได้ = ยังไม่รู้ว่ามีบิลค้างไหม ห้ามบอกว่าจ่ายครบ
  const paid = openRes.error || mineRes.error ? false : isVisitPaid(rows, await loadMergedBills(supabase, storeId, rows), Date.now());

  const { data: itemRows } = await supabase
    .from("order_items")
    .select(ITEM_SELECT)
    .in("order_id", rows.map((r) => r.id));

  const itemsByOrder = groupItemsByOrder((itemRows ?? []) as QrOrderItemRow[]);
  const orders = rows.map((row) => buildCustomerOrderView(row, itemsByOrder.get(row.id) ?? []));

  return { orders, requests, paid, error: null };
}

/** บิลปลายทางของออเดอร์ที่ถูกรวม (ถอยแล้วเช็คบิลซ้ำได้ จึงอาจต่อกันหลายชั้น) */
async function loadMergedBills(
  supabase: Awaited<ReturnType<typeof createSupabaseServiceClient>>,
  storeId: string,
  rows: readonly VisitOrderRow[],
): Promise<VisitOrderRow[]> {
  const known = new Set(rows.map((row) => row.id));
  const bills: VisitOrderRow[] = [];
  let frontier: readonly VisitOrderRow[] = rows;
  for (let depth = 0; depth < 10; depth += 1) {
    const next = [...new Set(frontier.flatMap((row) => row.merged_into_order_id ?? []))].filter((id) => !known.has(id));
    if (next.length === 0) break;
    const { data, error } = await supabase
      .from("orders")
      .select("id, status, paid_at, merged_into_order_id")
      .eq("store_id", storeId)
      .in("id", next);
    // ตามไม่ครบ = isVisitPaid ตอบว่ายังไม่จ่าย (ปลอดภัย) แล้วรอบ poll ถัดไปลองใหม่
    if (error) console.warn("[qr-order] merged bill lookup failed", { storeId, depth, error: error.message });
    if (!data || data.length === 0) break;
    for (const row of data) known.add(row.id);
    bills.push(...data);
    frontier = data;
  }
  return bills;
}

export async function requestServiceAction(
  storeId: string,
  tableId: string,
  type: ServiceRequestType,
  reason?: string,
): Promise<{ ok: boolean; error: string | null }> {
  if (!isUUID(storeId) || !isUUID(tableId)) return { ok: false, error: "Invalid request" };
  if (!SERVICE_REQUEST_TYPES.includes(type)) {
    return { ok: false, error: "Invalid request" };
  }
  const note = reason?.trim().slice(0, 100) || null;

  const supabase = await createSupabaseServiceClient();

  // Verify store is active + QR enabled + plan allows QR ordering.
  const { data: store, error: storeErr } = await supabase
    .from("stores")
    .select("id, organization_id, qr_ordering_enabled, is_active")
    .eq("id", storeId)
    .single();
  if (storeErr || !store) return { ok: false, error: "Store not found" };
  if (!store.is_active || !store.qr_ordering_enabled) {
    return { ok: false, error: "QR ordering is disabled for this store" };
  }
  const { data: table, error: tableErr } = await supabase
    .from("tables")
    .select("id, store_id, number, qr_enabled, is_active")
    .eq("id", tableId)
    .single();
  if (tableErr || !table || table.store_id !== storeId) {
    return { ok: false, error: "Table not found" };
  }
  if (!table.is_active || !table.qr_enabled) {
    return { ok: false, error: "Table is not available for QR ordering" };
  }
  const billingState =
    (await getOrganizationBillingState(store.organization_id)) ?? DEFAULT_BILLING_STATE;
  if (!getPlanFeatures(billingState).qrOrdering) {
    return { ok: false, error: "QR ordering is not available in the current package" };
  }

  const { error } = await supabase.rpc("create_service_request", {
    p_store_id: storeId,
    p_table_id: tableId,
    p_type: type,
    p_note: note,
  });
  if (error) return { ok: false, error: error.message };
  const requestLabel = note ?? SERVICE_REQUEST_LABEL[type];
  notifyOwnerSafely({
    type: "service_request",
    organizationId: store.organization_id,
    storeId,
    title: type === "request_bill" ? "ลูกค้าขอเช็คบิล" : "ลูกค้าเรียกพนักงาน",
    message: `โต๊ะ ${tableDisplayName(table)}: ${requestLabel}`,
    metadata: {
      tableId,
      tableNumber: tableDisplayName(table),
      requestType: type,
      note,
      source: "qr",
    },
  });
  return { ok: true, error: null };
}

/**
 * Lets a customer cancel their own QR order — but only while the kitchen has not
 * accepted it yet (ทุก active item ยัง 'new' ตาม canCustomerCancelOrder). Restores
 * the stock deducted at creation.
 *
 * U5: ร้านที่เปิด flag unified_pos_enabled → governed RPC unified_pos_cancel_table_order
 * (receipt idempotency + audit + prep derive → 'done'); ร้านปิด flag → legacy RPC เดิม
 *
 * U12: cancel ที่แพ้ race (ครัวรับ/ปิดออเดอร์ก่อนหน้า — snapshot ของลูกค้า stale)
 * ต้องไม่ตอบ error ทั่วไป: คืนสถานะปัจจุบันล่าสุดของออเดอร์ (currentOrder) พร้อม
 * ข้อความไทยที่ระบุสถานะที่ลูกค้าเห็น เพื่อให้หน้าติดตาม converge กับ server ทันที
 */
export interface CancelQrOrderResult {
  ok: boolean;
  error: string | null;
  /** U12: คืนคู่กับ error เมื่อ cancel ถูกปฏิเสธตามกฎ — สถานะล่าสุดของออเดอร์จาก server */
  currentOrder?: CustomerOrderView;
}

/** ประกอบผลลัพธ์ stale cancel — ถ้าอ่านสถานะปัจจุบันไม่ได้ ยังคงตอบข้อความจาก server */
function staleCancelResult(
  rpcMessage: string,
  currentOrder: CustomerOrderView | null,
): CancelQrOrderResult {
  if (!currentOrder) return { ok: false, error: rpcMessage };
  return {
    ok: false,
    error: composeStaleCancelMessage(rpcMessage, customerOrderLabel(currentOrder)),
    currentOrder,
  };
}

export async function cancelQrOrderAction(
  storeId: string,
  tableId: string,
  orderId: string,
): Promise<CancelQrOrderResult> {
  if (!isUUID(storeId) || !isUUID(tableId) || !isUUID(orderId)) {
    return { ok: false, error: "คำขอไม่ถูกต้อง" };
  }

  const supabase = await createSupabaseServiceClient();

  const { data: store, error: storeErr } = await supabase
    .from("stores")
    .select("id, organization_id, is_active, qr_ordering_enabled, unified_pos_enabled")
    .eq("id", storeId)
    .single();
  if (storeErr || !store) return { ok: false, error: "ไม่พบร้าน" };
  if (!store.is_active || !store.qr_ordering_enabled) {
    return { ok: false, error: "ร้านไม่พร้อมรับ QR order" };
  }

  // --- เส้นทาง v2 (U5): governed cancel — idempotent + audit + prep derive ---
  if (store.unified_pos_enabled) {
    const { data: outcome, error: rpcErr } = await supabase.rpc("unified_pos_cancel_table_order", {
      p_organization_id: store.organization_id,
      p_store_id: storeId,
      p_table_id: tableId,
      p_order_id: orderId,
      p_operation_key: createOperationKey(),
      p_request_hash: computeRequestHash({ storeId, tableId, orderId }),
    });
    if (rpcErr) return { ok: false, error: rpcErr.message };
    const parsed = outcome as UnifiedPosCancelOrderOutcome | null;
    if (!parsed) return { ok: false, error: "ยกเลิกออเดอร์ไม่สำเร็จ กรุณาลองใหม่" };
    if (parsed.status === "error") {
      // U12: แพ้ race / ถูกปฏิเสธตามกฎ → คืนสถานะปัจจุบัน + ข้อความที่ระบุสถานะชัดเจน
      if (parsed.code === UNIFIED_POS_ERROR_CODES.cancel_not_allowed) {
        return staleCancelResult(
          parsed.message,
          await fetchCurrentCustomerOrder(supabase, storeId, orderId),
        );
      }
      return { ok: false, error: parsed.message };
    }
    if (parsed.status === "hash_conflict") {
      return { ok: false, error: "คำขอยกเลิกนี้ไม่ตรงกับที่ส่งไปก่อนหน้า กรุณาลองใหม่" };
    }
    if (!parsed.result) {
      return { ok: false, error: "ไม่พบผลลัพธ์เดิมของคำขอนี้ กรุณาลองใหม่" };
    }
    return { ok: true, error: null };
  }

  // --- เส้นทางเดิม (unified_pos_enabled=false): legacy cancel RPC ---
  const { error } = await supabase.rpc("cancel_qr_order_by_customer", {
    p_store_id: storeId,
    p_table_id: tableId,
    p_order_id: orderId,
  });
  if (error) {
    // U12: legacy RPC ปฏิเสธตามกฎ (ครัวรับแล้ว/ออเดอร์ปิดแล้ว) → เหมือน governed:
    // คืนสถานะปัจจุบัน + ข้อความที่ระบุสถานะ ไม่ใช่ error ทั่วไป
    if (isCancelRejectionMessage(error.message)) {
      return staleCancelResult(
        error.message,
        await fetchCurrentCustomerOrder(supabase, storeId, orderId),
      );
    }
    return { ok: false, error: error.message };
  }
  return { ok: true, error: null };
}
