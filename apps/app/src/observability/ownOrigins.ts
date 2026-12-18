import { getPublicConfig } from '@/config/public';

const escapeRegExp = (value: string) => value.replace(/[$()*+./?[\\\]^{|}]/gu, '\\$&');

export const getOwnOriginPatterns = (): RegExp[] =>
  [getPublicConfig('apiOrigin'), getPublicConfig('webOrigin')].map(
    (origin) => new RegExp(`^${escapeRegExp(origin)}/`, 'u'),
  );
