// 지원 locale의 단일 출처. 번역 파일은 `apps/app/locales/<locale>/*.json`에 있다.
// `public/index.html`의 `locale-bootstrap`이 같은 목록과 규칙을 복제하므로 바꿀 때 함께 고친다.
export const SUPPORTED_LOCALES = ['ko', 'en', 'ja'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

// 키의 원문 언어. 모든 키가 이 locale에 있어야 하고, 번역 누락의 마지막 fallback이다.
export const SOURCE_LOCALE: Locale = 'ko';

// 화면 문구 이관(phase 1)이 끝나기 전에는 기기 언어를 따르지 않고 ko로 고정한다.
// 일부 화면만 번역된 상태에서 en, ja로 바꾸면 한국어 화면에 `lang`이 어긋나기 때문이다.
// 이관이 끝나는 PR에서 true로 바꾸고 `public/index.html`의 `locale-bootstrap`도 같은 값으로 맞춘다.
export const LOCALE_SWITCHING_ENABLED = false;

// 기기 설정이 지원 locale과 맞지 않을 때 쓰는 locale.
export const DEFAULT_LOCALE: Locale = 'en';

// 번역이 없는 키는 요청 locale, en, ko 순으로 찾는다.
export const FALLBACK_LOCALES: readonly Locale[] = [DEFAULT_LOCALE, SOURCE_LOCALE];

export const LOCALE_STORAGE_KEY = 'kosmo.locale';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

// 'ko-KR', 'en_GB', 'ja' 같은 태그를 언어 부분만 비교해 지원 locale로 바꾼다.
// 지역과 문자 체계는 구분하지 않는다. zh-Hant처럼 지원하지 않는 언어는 undefined다.
export function matchLocale(tag: string): Locale | undefined {
  const language = tag.trim().toLowerCase().split(/[-_]/, 1)[0];
  return SUPPORTED_LOCALES.find((locale) => locale === language);
}

// 우선순위: 계정 설정(서버 단계에서 추가) -> 기기/브라우저의 선호 언어 목록 -> en -> ko.
// 기기 목록은 앞쪽이 우선이며 지원하는 첫 항목을 고른다.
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
