import type * as ExpoLocalization from 'expo-localization';

export function getDeviceLocaleTags(): string[] {
  const tags = readNativeLocaleTags();
  if (tags.length > 0) {
    return tags;
  }
  try {
    return [new Intl.DateTimeFormat().resolvedOptions().locale];
  } catch {
    return [];
  }
}

function readNativeLocaleTags(): string[] {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 네이티브 모듈이 없는 환경에서 import 실패를 잡으려고 지연 로드한다.
    const { getLocales } = require('expo-localization') as typeof ExpoLocalization;
    return getLocales().map((locale) => locale.languageTag);
  } catch {
    return [];
  }
}
