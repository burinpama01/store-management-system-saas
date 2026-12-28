import type { NativeLine, NativeProduct } from '../../../../src/modules/native-pos/contracts';

export function quickSaleLine(product: NativeProduct): NativeLine | null {
  if (!product.available || product.variants.length || product.groups.length) return null;
  return { key: JSON.stringify([product.id, null, [], '']), productId: product.id, name: product.name,
    quantity: 1, unitSatang: product.priceSatang, variantId: null, optionIds: [], note: '', choiceLabel: '' };
}

export type TileSize = 'small' | 'medium' | 'large';
export const TILE_SIZES: readonly TileSize[] = ['small', 'medium', 'large'];
export const TILE_SIZE_LABEL: Record<TileSize, string> = { small: 'เล็ก', medium: 'กลาง', large: 'ใหญ่' };
export const TILE_SIZE_KEY = 'storeos.pos.tileSize';
/** Smallest card width per size on tablets; the grid fills the row with as many as fit. */
const TILE_MIN: Record<TileSize, number> = { small: 120, medium: 148, large: 170 };
const GAP = 12;
export const parseTileSize = (raw: string | null): TileSize => TILE_SIZES.includes(raw as TileSize) ? raw as TileSize : 'medium';
export const nextTileSize = (size: TileSize): TileSize => TILE_SIZES[(TILE_SIZES.indexOf(size) + 1) % TILE_SIZES.length];

/**
 * Same breakpoints as the web POS (L1–L5):
 * - rail: side navigation from 820 wide (iPad portrait) — bottom tabs below that.
 * - wide: order panel on the right only from 1024 (iPad landscape); narrower screens keep the
 *   full-width menu and open the order from the bottom bar.
 * - inlineFilters: search and categories share one row on short screens and tablets in landscape.
 * - phones get 3 menu columns (2 for "large") so more items show without scrolling.
 */
export function saleLayout(width: number, fontScale = 1, measuredCatalogWidth?: number, height = 1000, tileSize: TileSize = 'medium') {
  // แท็บเล็ต 7 นิ้วแนวนอน (~1024×600) เตี้ยเท่ามือถือแนวนอน: ใช้เลย์เอาต์ประหยัดแนวตั้งเหมือนกัน
  const compact = height < 500 || (height < 640 && width > height);
  const readable = fontScale < 1.5;
  const rail = (width >= 820 || (compact && width >= 600)) && readable;
  const wide = rail && (width >= 1024 || compact);
  const sidebarWidth = compact ? 72 : 88;
  // เครื่อง POS จอกว้าง (SUNMI T2) บิลได้พื้นที่ราวหนึ่งในสาม · จอแคบกว่านั้นคงที่ให้เมนู
  const cartWidth = width < 820 ? 260 : compact ? 280 : width < 1180 ? 320 : Math.round(Math.min(460, Math.max(380, width * 0.33)));
  // Measured width is capped at the room actually left: on iPad a too-wide first measurement made the
  // fixed-width cards hold the catalog open and squeeze the order panel (iPad Air 4, build 30).
  const available = width - (rail ? sidebarWidth : 0) - (wide ? cartWidth : 0) - 32;
  const catalogWidth = Math.max(100, Math.min(measuredCatalogWidth ?? available, available));
  const inlineFilters = width >= 820 && width > height && (compact || rail);
  // Phone grid: fixed columns with a readable floor; large text falls back to fewer columns.
  const phoneColumns = tileSize === 'large' ? 2 : 3;
  const floor = 100 * Math.min(fontScale, 2);
  const fixed = Math.max(1, Math.min(phoneColumns, Math.floor((catalogWidth + GAP) / (floor + GAP))));
  const auto = Math.max(1, Math.floor((catalogWidth + GAP) / (TILE_MIN[tileSize] * Math.max(1, fontScale) + GAP)));
  const columns = catalogWidth >= 600 ? auto : compact ? Math.max(fixed, auto) : fixed;
  return { rail, wide, compact, inlineFilters, sidebarWidth, cartWidth, catalogWidth, columns, cardWidth: Math.floor((catalogWidth - (columns - 1) * GAP) / columns) };
}

/** Quantity of a product already in the bill, for the badge on its menu card. */
export function cartCounts(lines: readonly { productId: string; quantity: number }[]) {
  const counts: Record<string, number> = {};
  for (const line of lines) counts[line.productId] = (counts[line.productId] ?? 0) + line.quantity;
  return counts;
}
