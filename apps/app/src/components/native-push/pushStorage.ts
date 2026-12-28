import AsyncStorage from '@react-native-async-storage/async-storage';

export const PUSH_INSTALLATION_ID_KEY = '@kosmo/native-push/installation-id';

export async function readPushInstallationId(): Promise<string | null> {
  return AsyncStorage.getItem(PUSH_INSTALLATION_ID_KEY);
}

export async function writePushInstallationId(id: string): Promise<void> {
  await AsyncStorage.setItem(PUSH_INSTALLATION_ID_KEY, id);
}

export async function deletePushInstallationId(): Promise<void> {
  await AsyncStorage.removeItem(PUSH_INSTALLATION_ID_KEY);
}

export const DEVICE_PUSH_DISABLED_KEY = '@kosmo/push/device-disabled';

export async function readDevicePushEnabled(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(DEVICE_PUSH_DISABLED_KEY)) === null;
  } catch {
    return true;
  }
}

export async function writeDevicePushEnabled(enabled: boolean): Promise<void> {
  if (enabled) {
    await AsyncStorage.removeItem(DEVICE_PUSH_DISABLED_KEY);
  } else {
    await AsyncStorage.setItem(DEVICE_PUSH_DISABLED_KEY, 'true');
  }
}
