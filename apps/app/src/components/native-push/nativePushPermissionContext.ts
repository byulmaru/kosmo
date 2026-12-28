import { createContext, useContext } from 'react';

export type NativePushContextValue = {
  deviceEnabled: boolean;
  requestPermissionAndSync: () => Promise<void>;
  setDeviceEnabled: (enabled: boolean) => Promise<void>;
};

export const NativePushContext = createContext<NativePushContextValue | null>(null);

export function useNativePush(): NativePushContextValue {
  const value = useContext(NativePushContext);
  if (!value) {
    throw new Error('Native push actions require NativePushProvider.');
  }

  return value;
}
