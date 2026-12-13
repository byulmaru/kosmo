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

// 화면 문구 이관(phase 1)이 끝나기 전에는 일부 화면만 번역되어 있어 prod에 en, ja가 나가면 안 된다.
// 채널을 모를 때도 같은 이유로 막는다.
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
  // 기기 locale은 동기라 첫 렌더부터 맞추고, 비동기로 읽는 저장값은 있을 때만 뒤늦게 반영한다.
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
