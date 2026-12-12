export function getDeviceLocaleTags(): string[] {
  if (typeof navigator === 'undefined') {
    return [];
  }
  return navigator.languages?.length ? [...navigator.languages] : [navigator.language];
}
