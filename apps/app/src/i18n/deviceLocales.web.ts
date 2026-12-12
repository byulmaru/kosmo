// 브라우저의 선호 언어 순서.
export function getDeviceLocaleTags(): string[] {
  if (typeof navigator === 'undefined') {
    return [];
  }
  return navigator.languages?.length ? [...navigator.languages] : [navigator.language];
}
