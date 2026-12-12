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
  // 계정 설정처럼 명시된 locale을 적용하고 저장한다. 저장 실패는 이번 실행의 적용을 막지 않는다.
  setLocale: (locale: Locale) => void;
}>;

const LocaleContext = createContext<LocaleContextValue | null>(null);

// 전환이 꺼져 있으면 저장값과 기기 설정을 모두 무시하고 원문 locale을 쓴다.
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
  // 기기 locale은 동기로 알 수 있으므로 첫 렌더부터 올바른 언어로 그린다.
  // 저장된 locale(계정 설정)은 비동기로 읽어 다르면 그때 바꾼다.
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
