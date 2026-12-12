import { createInstance } from 'i18next';
import ICU from 'i18next-icu';
import { initReactI18next } from 'react-i18next';
import { FALLBACK_LOCALES, SUPPORTED_LOCALES } from './locales';
import { namespaces, resources } from './resources';
import type { Locale } from './locales';

type CreateI18nOptions = {
  // true면 react-i18next의 전역 instance로 등록해 Provider 없이 `useTranslation`이 이 instance를 쓴다.
  bindReact?: boolean;
};

// 리소스를 번들에 포함해 동기로 초기화한다. 첫 렌더 전에 번역이 준비되어야 화면에 키가 깜빡이지 않는다.
export function createI18n(locale: Locale, { bindReact = false }: CreateI18nOptions = {}) {
  const instance = createInstance().use(ICU);
  if (bindReact) {
    instance.use(initReactI18next);
  }

  void instance.init({
    defaultNS: 'common',
    fallbackLng: [...FALLBACK_LOCALES],
    initAsync: false,
    // ICU 플러그인이 값을 치환하며, React는 문자열을 이스케이프하지 않아도 안전하다.
    interpolation: { escapeValue: false },
    lng: locale,
    ns: namespaces,
    // i18next가 전달받은 객체를 직접 수정하므로 instance마다 복사본을 준다.
    resources: JSON.parse(JSON.stringify(resources)) as typeof resources,
    supportedLngs: [...SUPPORTED_LOCALES],
  });

  return instance;
}
