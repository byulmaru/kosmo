import type * as ExpoLocalization from 'expo-localization';

// expo-localization은 네이티브 모듈이라 이 JS를 OTA로 받은 기존 바이너리에는 없을 수 있다.
// import 시점에 던지지 않도록 호출 때 불러오고, 실패하면 Hermes의 기본 Intl locale(기기 언어)로 대신한다.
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
