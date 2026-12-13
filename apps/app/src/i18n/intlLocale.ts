// `intl.ts`는 Metro의 `require.context`를 쓰므로 직접 import하면 Node 테스트와 Vite(Storybook)가 깨져 entry에서 등록받는다.
type IntlLocaleLoader = (locale: string) => void;

let loader: IntlLocaleLoader | null = null;

export function registerIntlLocaleLoader(next: IntlLocaleLoader) {
  loader = next;
}

export function loadIntlLocaleData(locale: string) {
  loader?.(locale);
}
