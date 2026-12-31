import { createHash } from 'node:crypto';
import { eq, gt, sql } from 'drizzle-orm';
import { Sessions } from '../db';

export const hashSessionToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const sessionTokenMatches = (token: string) =>
  eq(Sessions.tokenHash, hashSessionToken(token));

export const sessionNotExpired = () => gt(Sessions.issuedAt, sql`now() - interval '365 days'`);
