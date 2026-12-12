export const SUPPORTED_LOCALES = ['ko', 'en', 'ja'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const SOURCE_LOCALE: Locale = 'ko';

// 화면 문구 이관(phase 1)이 끝나기 전에는 기기 언어를 따르지 않고 ko로 고정한다.
// 일부 화면만 번역된 상태에서 en, ja로 바꾸면 한국어 화면에 `lang`이 어긋나기 때문이다.
export const LOCALE_SWITCHING_ENABLED = false;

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
