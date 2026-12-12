import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getDeviceLocaleTags } from './deviceLocales';
import { i18n } from './index';
import { loadIntlLocaleData } from './intlLocale';
import { resolveLocale } from './locales';
import { readStoredLocale, writeStoredLocale } from './storage';
import type { PropsWithChildren } from 'react';
import type { Locale } from './locales';

type LocaleContextValue = Readonly<{
  locale: Locale;
  // 계정 설정처럼 명시된 locale을 적용하고 저장한다. 저장 실패는 이번 실행의 적용을 막지 않는다.
  setLocale: (locale: Locale) => void;
}>;

const LocaleContext = createContext<LocaleContextValue | null>(null);

function applyLocale(locale: Locale) {
  loadIntlLocaleData(locale);
  void i18n.changeLanguage(locale);
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

export function LocaleProvider({ children }: PropsWithChildren) {
  // 기기 locale은 동기로 알 수 있으므로 첫 렌더부터 올바른 언어로 그린다.
  // 저장된 locale(계정 설정)은 비동기로 읽어 다르면 그때 바꾼다.
  const [locale, setLocaleState] = useState<Locale>(() => {
    const initial = resolveLocale({ device: getDeviceLocaleTags() });
    applyLocale(initial);
    return initial;
  });

  useEffect(() => {
    let active = true;
    void readStoredLocale()
      .catch(() => null)
      .then((stored) => {
        if (!active || stored === null) {
          return;
        }
        applyLocale(stored);
        setLocaleState(stored);
      });

    return () => {
      active = false;
    };
  }, []);

  const setLocale = useCallback((next: Locale) => {
    applyLocale(next);
    setLocaleState(next);
    void writeStoredLocale(next).catch(() => undefined);
  }, []);

  return <LocaleContext.Provider value={{ locale, setLocale }}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const value = useContext(LocaleContext);
  if (!value) {
    throw new Error('useLocale must be used inside LocaleProvider.');
  }
  return value;
}
