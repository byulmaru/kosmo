import enCommon from '../../locales/en/common.json';
import enSettings from '../../locales/en/settings.json';
import jaCommon from '../../locales/ja/common.json';
import jaSettings from '../../locales/ja/settings.json';
import koCommon from '../../locales/ko/common.json';
import koSettings from '../../locales/ko/settings.json';
import type { Locale } from './locales';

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
