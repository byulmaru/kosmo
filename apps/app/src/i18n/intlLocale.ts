type IntlLocaleLoader = (locale: string) => void;

let loader: IntlLocaleLoader | null = null;

export function registerIntlLocaleLoader(next: IntlLocaleLoader) {
  loader = next;
}

export function loadIntlLocaleData(locale: string) {
  loader?.(locale);
}
