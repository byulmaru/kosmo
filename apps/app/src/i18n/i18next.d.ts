import type { Resources } from './resources';

// 키 자동완성과 오타 검사를 위한 타입 선언이다. ko 리소스가 기준 타입이다.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: Resources;
  }
}
