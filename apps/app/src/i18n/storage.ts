import AsyncStorage from '@react-native-async-storage/async-storage';
import { isLocale, LOCALE_STORAGE_KEY } from './locales';
import type { Locale } from './locales';

export async function readStoredLocale(): Promise<Locale | null> {
  const value = await AsyncStorage.getItem(LOCALE_STORAGE_KEY);
  return isLocale(value) ? value : null;
}

export async function writeStoredLocale(locale: Locale): Promise<void> {
  await AsyncStorage.setItem(LOCALE_STORAGE_KEY, locale);
}
