import enCommon from '../../locales/en/common.json';
import enSettings from '../../locales/en/settings.json';
import jaCommon from '../../locales/ja/common.json';
import jaSettings from '../../locales/ja/settings.json';
import koCommon from '../../locales/ko/common.json';
import koSettings from '../../locales/ko/settings.json';
import type { Locale } from './locales';

// 새 namespace는 locales/<locale>/<namespace>.json 세 벌을 만들고 여기에 등록한다.
// ko가 키의 원본이다. 아래 `SameKeys`가 en, ja에 키가 빠지거나 남는 것을 tsc에서 잡는다.
const ko = { common: koCommon, settings: koSettings };
const en = { common: enCommon, settings: enSettings };
const ja = { common: jaCommon, settings: jaSettings };

type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const resourceKeysMatch: [SameKeys<typeof en, typeof ko>, SameKeys<typeof ja, typeof ko>] = [
  true,
  true,
];

export type Resources = typeof ko;

export const resources: Record<Locale, Resources> = { en, ja, ko };

export const namespaces = Object.keys(ko) as (keyof Resources)[];
