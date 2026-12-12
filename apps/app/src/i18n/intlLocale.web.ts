// 브라우저는 내장 Intl을 쓰므로 불러올 데이터가 없다. 네이티브 구현과 시그니처만 맞춘다.
export const loadIntlLocaleData: (locale: string) => void = () => undefined;
