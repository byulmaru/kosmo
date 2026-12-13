import { createI18n } from './createI18n';
import { SOURCE_LOCALE } from './locales';

export { createI18n } from './createI18n';
export * from './locales';
export { useTranslation } from 'react-i18next';

export const i18n = createI18n(SOURCE_LOCALE, { bindReact: true });
