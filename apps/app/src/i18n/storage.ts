import AsyncStorage from '@react-native-async-storage/async-storage';
import { isLocale, LOCALE_STORAGE_KEY } from './locales';
import type { Locale } from './locales';

// 마지막으로 명시된 locale(계정 설정 단계에서 로그인 뒤 저장)을 읽는다. 값이 없거나 깨졌으면 null이다.
export async function readStoredLocale(): Promise<Locale | null> {
  const value = await AsyncStorage.getItem(LOCALE_STORAGE_KEY);
  return isLocale(value) ? value : null;
}

export async function writeStoredLocale(locale: Locale): Promise<void> {
  await AsyncStorage.setItem(LOCALE_STORAGE_KEY, locale);
}
