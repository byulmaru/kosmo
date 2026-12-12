import { createI18n } from './createI18n';
import { SOURCE_LOCALE } from './locales';

export { createI18n } from './createI18n';
export * from './locales';
export { useTranslation } from 'react-i18next';

// 앱 전역 instance. 시작은 원문 locale(ko)이며 `LocaleProvider`가 실제 locale로 바꾼다.
// 테스트도 이 기본값을 쓰므로 한국어 단언이 유지된다.
export const i18n = createI18n(SOURCE_LOCALE, { bindReact: true });
