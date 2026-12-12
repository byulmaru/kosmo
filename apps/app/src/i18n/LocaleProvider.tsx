import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getDeviceLocaleTags } from './deviceLocales';
import { i18n } from './index';
import { loadIntlLocaleData } from './intlLocale';
import { LOCALE_SWITCHING_ENABLED, resolveLocale, SOURCE_LOCALE } from './locales';
import { readStoredLocale, writeStoredLocale } from './storage';
import type { PropsWithChildren } from 'react';
import type { Locale } from './locales';

type LocaleContextValue = Readonly<{
  locale: Locale;
  setLocale: (locale: Locale) => void;
}>;

const LocaleContext = createContext<LocaleContextValue | null>(null);

function pickLocale(stored: Locale | null): Locale {
  return LOCALE_SWITCHING_ENABLED
    ? resolveLocale({ account: stored, device: getDeviceLocaleTags() })
    : SOURCE_LOCALE;
}

function applyLocale(locale: Locale) {
  loadIntlLocaleData(locale);
  void i18n.changeLanguage(locale);
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

export function LocaleProvider({ children }: PropsWithChildren) {
  // 기기 locale은 동기라 첫 렌더부터 맞추고, 비동기로 읽는 저장값은 있을 때만 뒤늦게 반영한다.
  const [locale, setLocaleState] = useState<Locale>(() => {
    const initial = pickLocale(null);
    applyLocale(initial);
    return initial;
  });

  useEffect(() => {
    if (!LOCALE_SWITCHING_ENABLED) {
      return;
    }
    let active = true;
    void readStoredLocale()
      .catch(() => null)
      .then((stored) => {
        if (!active || stored === null) {
          return;
        }
        const next = pickLocale(stored);
        applyLocale(next);
        setLocaleState(next);
      });

    return () => {
      active = false;
    };
  }, []);

  const setLocale = useCallback((next: Locale) => {
    if (!LOCALE_SWITCHING_ENABLED) {
      return;
    }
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
