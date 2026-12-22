import { createHash } from 'node:crypto';
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { Sessions } from '../db';

export const hashSessionToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const sessionTokenMatches = (token: string) =>
  or(
    eq(Sessions.tokenHash, hashSessionToken(token)),
    and(isNull(Sessions.tokenHash), eq(Sessions.token, token)),
  );

export const sessionNotExpired = () => gt(Sessions.issuedAt, sql`now() - interval '365 days'`);
