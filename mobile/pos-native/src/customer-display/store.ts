import { useSyncExternalStore } from 'react';
import type { CustomerDisplaySnapshot } from '../../../../src/shared/customer-display/snapshot';

/**
 * Bridge between the POS screen and the customer screen. Both React roots (main window and the
 * second-screen Presentation) run in the same JS runtime, so a module-level store is enough.
 */
export interface DisplayState { snapshot: CustomerDisplaySnapshot | null; storeName: string; demo: boolean }
let state: DisplayState = { snapshot: null, storeName: '', demo: false };
const listeners = new Set<() => void>();

export function publishDisplay(next: DisplayState) {
  state = next;
  for (const listener of listeners) listener();
}
export function readDisplay() { return state; }
export function subscribeDisplay(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function useDisplayState() { return useSyncExternalStore(subscribeDisplay, readDisplay, readDisplay); }
