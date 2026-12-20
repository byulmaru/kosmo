import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getPublicConfig } from '@/config/public';
import { getDeviceLocaleTags } from './deviceLocales';
import { i18n } from './index';
import { loadIntlLocaleData } from './intlLocale';
import { resolveLocale, SOURCE_LOCALE } from './locales';
import { readStoredLocale, writeStoredLocale } from './storage';
import type { PropsWithChildren } from 'react';
import type { Locale } from './locales';

type LocaleContextValue = Readonly<{
  locale: Locale;
  setLocale: (locale: Locale) => void;
}>;

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function isLocaleSwitchingEnabled(): boolean {
  try {
    return getPublicConfig('channel') === 'dev';
  } catch {
    return false;
  }
}

function pickLocale(stored: Locale | null): Locale {
  return isLocaleSwitchingEnabled()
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
  const [locale, setLocaleState] = useState<Locale>(() => {
    const initial = pickLocale(null);
    applyLocale(initial);
    return initial;
  });

  useEffect(() => {
    if (!isLocaleSwitchingEnabled()) {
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
    if (!isLocaleSwitchingEnabled()) {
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
