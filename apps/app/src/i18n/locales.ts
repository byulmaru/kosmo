export const SUPPORTED_LOCALES = ['ko', 'en', 'ja'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const SOURCE_LOCALE: Locale = 'ko';

export const DEFAULT_LOCALE: Locale = 'en';

export const FALLBACK_LOCALES: readonly Locale[] = [DEFAULT_LOCALE, SOURCE_LOCALE];

export const LOCALE_STORAGE_KEY = 'kosmo.locale';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

export function matchLocale(tag: string): Locale | undefined {
  const language = tag.trim().toLowerCase().split(/[-_]/, 1)[0];
  return SUPPORTED_LOCALES.find((locale) => locale === language);
}

export function resolveLocale({
  account,
  device,
}: {
  account?: string | null;
  device: readonly string[];
}): Locale {
  const candidates = account ? [account, ...device] : device;
  for (const tag of candidates) {
    const locale = matchLocale(tag);
    if (locale) {
      return locale;
    }
  }
  return DEFAULT_LOCALE;
}
