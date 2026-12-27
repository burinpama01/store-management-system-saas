import { useSyncExternalStore } from 'react';
import type { CustomerDisplaySnapshot } from '../../../../src/shared/customer-display/snapshot';
import type { NativeCustomerDisplayConfig } from '../../../../src/modules/native-pos/parity-contracts';

export type DisplayAds = NonNullable<NativeCustomerDisplayConfig['ads']>;

/**
 * Bridge between the POS screen and the customer screen. Both React roots (main window and the
 * second-screen Presentation) run in the same JS runtime, so a module-level store is enough.
 */
/** storeId = สาขาของบิลที่โชว์ — ตัวส่งผ่านเครือข่ายเทียบก่อนส่ง (โหมดรับบิลไม่ใช้) */
export interface DisplayState { storeId?: string; snapshot: CustomerDisplaySnapshot | null; storeName: string; demo: boolean; ads: DisplayAds | null }
let state: DisplayState = { snapshot: null, storeName: '', demo: false, ads: null };
const listeners = new Set<() => void>();

export function publishDisplay(next: DisplayState) {
  state = next;
  for (const listener of listeners) listener();
}
/** หน้าจอลูกค้าวาดเสร็จกี่ครั้ง — ใช้ยืนยันว่าจอที่สองขึ้นหน้าจริง ไม่ใช่เปิดแล้วว่าง */
let renders = 0;
export function markDisplayRendered() { renders += 1; }
export function displayRenderCount() { return renders; }
export function readDisplay() { return state; }
export function subscribeDisplay(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function useDisplayState() { return useSyncExternalStore(subscribeDisplay, readDisplay, readDisplay); }
