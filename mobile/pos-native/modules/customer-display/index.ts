import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface SecondaryDisplay { id: number; name: string; width: number; height: number }
interface Native {
  displays(): SecondaryDisplay[];
  isShowing(): boolean;
  show(displayId: number | null): Promise<boolean>;
  hide(): Promise<void>;
  addListener(event: 'onDisplaysChanged', cb: (e: { displays: SecondaryDisplay[]; showing: boolean }) => void): { remove(): void };
}

/** Native second-screen module (Android only for now); null where unsupported. */
const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('CustomerDisplay') : null;

export const customerScreen = {
  supported: !!native,
  displays: (): SecondaryDisplay[] => native?.displays() ?? [],
  isShowing: () => native?.isShowing() ?? false,
  show: (displayId: number | null = null) => native ? native.show(displayId) : Promise.resolve(false),
  hide: () => native ? native.hide() : Promise.resolve(),
  onChange: (cb: (e: { displays: SecondaryDisplay[]; showing: boolean }) => void) => native?.addListener('onDisplaysChanged', cb) ?? { remove() {} },
};
