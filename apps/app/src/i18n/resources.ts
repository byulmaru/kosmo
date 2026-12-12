import enCommon from '../../locales/en/common.json';
import jaCommon from '../../locales/ja/common.json';
import koCommon from '../../locales/ko/common.json';
import type { Locale } from './locales';

const ko = { common: koCommon };
const en = { common: enCommon };
const ja = { common: jaCommon };

type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const resourceKeysMatch: [SameKeys<typeof en, typeof ko>, SameKeys<typeof ja, typeof ko>] = [
  true,
  true,
];

export type Resources = typeof ko;

export const resources: Record<Locale, Resources> = { en, ja, ko };

export const namespaces = Object.keys(ko) as (keyof Resources)[];
