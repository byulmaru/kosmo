import { loadIntlLocale } from '../../intl';

// 네이티브는 Intl polyfill 데이터를 locale별로 불러와야 날짜, 숫자, 복수형이 맞는다.
export function loadIntlLocaleData(locale: string) {
  loadIntlLocale(locale);
}
