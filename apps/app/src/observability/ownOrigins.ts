import { getPublicConfig } from '@/config/public';

const escapeRegExp = (value: string) => value.replace(/[$()*+./?[\\\]^{|}]/gu, '\\$&');

// Sentry matches string targets as substrings, so each origin is anchored to reject lookalike hosts.
export const getOwnOriginPatterns = (): RegExp[] =>
  [getPublicConfig('apiOrigin'), getPublicConfig('webOrigin')].map(
    (origin) => new RegExp(`^${escapeRegExp(origin)}/`, 'u'),
  );
