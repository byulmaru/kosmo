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
  const [locale, setLocaleState] = useState<Locale | null>(null);

  useEffect(() => {
    let active = true;
    void readStoredLocale()
      .catch(() => null)
      .then((stored) => {
        if (!active) {
          return;
        }
        const next = resolveLocale({ account: stored, device: getDeviceLocaleTags() });
        applyLocale(next);
        setLocaleState(next);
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

  // 번역이 준비되기 전에 원문 locale로 한 번 그리지 않도록 첫 locale이 정해질 때까지 비워 둔다.
  if (locale === null) {
    return null;
  }

  return <LocaleContext.Provider value={{ locale, setLocale }}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const value = useContext(LocaleContext);
  if (!value) {
    throw new Error('useLocale must be used inside LocaleProvider.');
  }
  return value;
}
