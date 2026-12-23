/** สินค้าขายบ่อยของร้าน = จำนวนชิ้นรวมในบิลล่าสุด (ข้อมูลขายจริง) */
export interface SoldLine {
  product_id: string | null;
  quantity: number | string;
  voided: boolean | null;
}

export const FREQUENT_RECENT_ORDERS = 100;
export const FREQUENT_LIMIT = 8;

export function rankFrequentProducts(orders: ReadonlyArray<{ order_items: readonly SoldLine[] | null }>, limit = FREQUENT_LIMIT): string[] {
  const sold = new Map<string, number>();
  for (const line of orders.flatMap((order) => order.order_items ?? [])) {
    if (!line.product_id || line.voided) continue;
    sold.set(line.product_id, (sold.get(line.product_id) ?? 0) + Number(line.quantity));
  }
  return [...sold].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
}

const normalize = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/g, "");

/** ค้นชื่อสินค้าบางส่วน ไม่สนช่องว่างและตัวพิมพ์ */
export function matchesProductName(name: string, query: string): boolean {
  return normalize(name).includes(normalize(query));
}
