import { getLocales } from 'expo-localization';

// 기기 언어 설정의 선호 순서. 읽지 못하면 빈 목록이라 기본 locale로 떨어진다.
export function getDeviceLocaleTags(): string[] {
  try {
    return getLocales().map((locale) => locale.languageTag);
  } catch {
    return [];
  }
}
