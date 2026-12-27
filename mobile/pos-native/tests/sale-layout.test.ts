import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { cartCounts, nextTileSize, parseTileSize, quickSaleLine, saleLayout, TILE_SIZES, type TileSize } from '../src/domain/sale-layout';
import { demo } from '../src/demo';

it('adds only available simple products with no choices in one tap', () => {
  const simple = { ...demo.products[0], variants: [], groups: [], available: true };
  const line = quickSaleLine(simple);
  expect(line).toMatchObject({ productId: simple.id, quantity: 1, unitSatang: simple.priceSatang, variantId: null, optionIds: [] });
  expect(line?.key).toBe(JSON.stringify([simple.id, null, [], '']));
  expect(quickSaleLine({ ...simple, available: false })).toBeNull();
  expect(quickSaleLine({ ...simple, variants: [{ id: 'large', name: 'Large', priceSatang: 100 }] })).toBeNull();
  expect(quickSaleLine({ ...simple, groups: [{ id: 'g', name: 'Choice', min: 0, max: 1, options: [] }] })).toBeNull();
});

it('fits menu cards and cart in phone, tablet and enlarged text layouts', () => {
  for (const width of [320, 375, 390, 430, 768, 834, 1024, 1366]) {
    for (const scale of [1, 1.6, 2]) {
      for (const size of TILE_SIZES) {
        const layout = saleLayout(width, scale, undefined, 1000, size);
        // Never narrower than the readable floor for this text size (or the whole row).
        expect(layout.cardWidth).toBeGreaterThanOrEqual(Math.min(100 * Math.min(scale, 2), layout.catalogWidth));
        expect(layout.cardWidth * layout.columns + (layout.columns - 1) * 12).toBeLessThanOrEqual(layout.catalogWidth);
      }
    }
  }
  expect(saleLayout(1024, 1, 280).cardWidth).toBeLessThanOrEqual(280);
});

it('uses the web POS breakpoints: nav rail from 820, order panel only from 1024', () => {
  expect(saleLayout(390)).toMatchObject({ rail: false, wide: false });
  expect(saleLayout(820)).toMatchObject({ rail: true, wide: false });
  expect(saleLayout(834)).toMatchObject({ rail: true, wide: false });
  expect(saleLayout(1024)).toMatchObject({ rail: true, wide: true, cartWidth: 320 });
  expect(saleLayout(1366)).toMatchObject({ rail: true, wide: true, cartWidth: 451 });
  expect(saleLayout(1366, 2)).toMatchObject({ rail: false, wide: false });
  // Phone landscape keeps the side panel: the bottom bar would leave no room for the menu.
  expect(saleLayout(640, 1, undefined, 360)).toMatchObject({ rail: true, wide: true, compact: true, cartWidth: 260, sidebarWidth: 72 });
});

it('shows 3 menu columns on phones (2 when cards are large) and more on tablets for smaller cards', () => {
  expect(saleLayout(390).columns).toBe(3);
  expect(saleLayout(390, 1, undefined, 1000, 'large').columns).toBe(2);
  expect(saleLayout(320).columns).toBe(2);
  expect(saleLayout(390, 2).columns).toBe(1);
  const tablet = (size: TileSize) => saleLayout(1366, 1, undefined, 1000, size).columns;
  expect(tablet('small')).toBeGreaterThan(tablet('medium'));
  expect(tablet('medium')).toBeGreaterThan(tablet('large'));
});

it('uses the space-saving layout on 7-inch tablets in landscape: side panel, small rail, several columns', () => {
  const tablet = saleLayout(1024, 1, undefined, 552);
  expect(tablet).toMatchObject({ rail: true, wide: true, compact: true, sidebarWidth: 72, cartWidth: 280, columns: 4 });
  expect(saleLayout(961, 1, undefined, 560)).toMatchObject({ wide: true, compact: true, columns: 3 });
  // iPads and 10-inch tablets keep the normal layout.
  expect(saleLayout(1280, 1, undefined, 750).compact).toBe(false);
  expect(saleLayout(1133, 1, undefined, 700).compact).toBe(false);
});

it('remembers a valid card size per device and counts bill quantities per product', () => {
  expect(parseTileSize('large')).toBe('large');
  expect(parseTileSize('huge')).toBe('medium');
  expect(parseTileSize(null)).toBe('medium');
  expect(TILE_SIZES.map(nextTileSize)).toEqual(['medium', 'large', 'small']);
  expect(cartCounts([{ productId: 'a', quantity: 2 }, { productId: 'b', quantity: 1 }, { productId: 'a', quantity: 3 }])).toEqual({ a: 5, b: 1 });
});

it('never lets a stale wide measurement squeeze the order panel (iPad Air 4 landscape 1180×820)', () => {
  const layout = saleLayout(1180, 1, 1060, 820, 'medium');
  expect(layout.cartWidth).toBe(389);
  expect(layout.catalogWidth).toBe(1180 - 88 - 389 - 32);
  expect(layout.cardWidth * layout.columns + (layout.columns - 1) * 12).toBeLessThanOrEqual(1180 - 88 - 389 - 32);
  // A narrower real measurement (safe-area insets) is still honoured.
  expect(saleLayout(1180, 1, 600, 820).catalogWidth).toBe(600);
});

it('gives the bill about a third of a wide till (SUNMI T2) and still fits the menu', () => {
  for (const [w, cart] of [[1280, 422], [1920, 460]]) { const l = saleLayout(w, 1, undefined, 720); expect(l.cartWidth).toBe(cart); expect(l.columns).toBeGreaterThanOrEqual(4); }
});

it('puts search and categories on one row on landscape tablets only', () => {
  const at = (width: number, height: number, scale = 1) => saleLayout(width, scale, undefined, height);
  for (const [w, h] of [[1024, 768], [1180, 820], [1280, 750], [1366, 1024], [1024, 552], [844, 390]]) expect(at(w, h).inlineFilters, `${w}×${h}`).toBe(true);
  // Phones, portrait tablets (including the 1024-wide iPad Pro) and very large text keep two rows.
  for (const [w, h] of [[390, 844], [640, 360], [820, 1180], [1024, 1366]]) expect(at(w, h).inlineFilters, `${w}×${h}`).toBe(false);
  expect(at(1366, 1024, 2).inlineFilters).toBe(false);
});

it('บิลข้างจอกินเต็มความสูง อยู่นอกส่วนหัวและแถบเพลง และปุ่มท้ายบิลเตี้ยลง', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  // วางในกล่องเดียวกับการ์ดออเดอร์ออนไลน์/Beam (absoluteFill) การ์ดจึงบังบิลด้วย กดขายใต้การ์ดไม่ได้
  expect(app).toContain('<View style={[s.main, sideCart && { paddingRight: cartWidth }]}><View onLayout');
  expect(app).toMatch(/\{sideCart && <View style=\{\{ position: 'absolute', top: 0, right: 0, bottom: 0, width: cartWidth, flexDirection: 'row' \}\}>\{cartPanel\}/);
  expect(readFileSync(new URL('../src/OnlineOrderCard.tsx', import.meta.url), 'utf8')).toContain('scrim: { ...StyleSheet.absoluteFill, zIndex: 20');
  expect(app).toContain('right: (sideCart ? cartWidth : 0) + 8');
  expect(app).toContain('<Button dense={wide} secondary label="ลูกค้า / คูปอง"');
  expect(app).toContain('<Button dense={wide} secondary label="ส่วนลดท้ายบิล"');
});
