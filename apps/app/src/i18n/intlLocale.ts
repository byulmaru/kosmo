// 네이티브 entry(`index.ts`)가 `intl.ts`의 `loadIntlLocale`을 등록한다.
// `intl.ts`는 Metro의 `require.context`를 쓰므로 여기서 직접 import하면 Node 테스트와 Vite(Storybook)가 깨진다.
// 웹과 테스트는 등록하지 않아 no-op이다.
type IntlLocaleLoader = (locale: string) => void;

let loader: IntlLocaleLoader | null = null;

export function registerIntlLocaleLoader(next: IntlLocaleLoader) {
  loader = next;
}

export function loadIntlLocaleData(locale: string) {
  loader?.(locale);
}
