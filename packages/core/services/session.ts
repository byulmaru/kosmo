import { and, desc, eq, ne } from 'drizzle-orm';
import {
  AccountProfiles,
  Accounts,
  first,
  getDatabaseConnection,
  Profiles,
  PushInstallations,
  Sessions,
} from '../db';
import { AccountState, ProfileState, SessionState } from '../enums';
import { PermissionDeniedError } from '../error';
import { hashSessionToken, sessionTokenMatches } from '../session/credential';
import { publishSessionEnded } from '../session/events';
import { noPostCommit, oncePostCommit } from './post-commit';
import type { DatabaseHandle, Transaction } from '../db';
import type { PostCommit } from './post-commit';

type VerifiedOidcIdentity = {
  displayName: string;
  oidcSubject: string;
};

export type RevokeCurrentSessionResult = {
  readonly postCommit: PostCommit;
  readonly status: 'REVOKED' | 'ALREADY_UNAUTHENTICATED';
};

type RevokeCurrentSessionOutcome = {
  readonly sessionId?: string;
  readonly status: 'REVOKED' | 'ALREADY_UNAUTHENTICATED';
};

type CurrentSessionState = {
  readonly accountState: AccountState;
  readonly id: string;
  readonly state: SessionState;
};

const loadCurrentSession = async (token: string, tx: Transaction) =>
  tx
    .select({
      accountState: Accounts.state,
      id: Sessions.id,
      state: Sessions.state,
    })
    .from(Sessions)
    .innerJoin(Accounts, eq(Accounts.id, Sessions.accountId))
    .where(sessionTokenMatches(token))
    .limit(1)
    .then((rows) => rows[0] as CurrentSessionState | undefined);

export const revokeCurrentSession = async (
  { token }: { readonly token?: string },
  tx?: DatabaseHandle,
): Promise<RevokeCurrentSessionResult> => {
  if (!token) {
    return { postCommit: noPostCommit, status: 'ALREADY_UNAUTHENTICATED' };
  }

  const outcome: RevokeCurrentSessionOutcome = await getDatabaseConnection(tx).transaction(
    async (transaction) => {
      const current = await loadCurrentSession(token, transaction);
      if (!current) {
        return { status: 'ALREADY_UNAUTHENTICATED' } as const;
      }

      if (current.accountState === AccountState.DISABLED) {
        return { sessionId: current.id, status: 'ALREADY_UNAUTHENTICATED' } as const;
      }

      if (current.state !== SessionState.ACTIVE) {
        await transaction
          .delete(PushInstallations)
          .where(eq(PushInstallations.sessionId, current.id));
        return { sessionId: current.id, status: 'ALREADY_UNAUTHENTICATED' } as const;
      }

      const revoked = await transaction
        .update(Sessions)
        .set({ state: SessionState.REVOKED })
        .where(and(eq(Sessions.id, current.id), eq(Sessions.state, SessionState.ACTIVE)))
        .returning({ id: Sessions.id })
        .then((rows) => rows[0]);

      if (revoked) {
        await transaction
          .delete(PushInstallations)
          .where(eq(PushInstallations.sessionId, current.id));

        return { sessionId: current.id, status: 'REVOKED' } as const;
      }

      const settled = await loadCurrentSession(token, transaction);
      if (
        !settled ||
        settled.accountState === AccountState.DISABLED ||
        settled.state !== SessionState.ACTIVE
      ) {
        return {
          ...(settled ? { sessionId: settled.id } : {}),
          status: 'ALREADY_UNAUTHENTICATED',
        } as const;
      }

      throw new Error('Current Session revoke did not settle');
    },
  );

  const { sessionId } = outcome;
  return {
    postCommit: sessionId ? oncePostCommit(() => publishSessionEnded(sessionId)) : noPostCommit,
    status: outcome.status,
  };
};

export const createOidcSession = async (
  { displayName, oidcSubject }: VerifiedOidcIdentity,
  tx?: DatabaseHandle,
) => {
  return getDatabaseConnection(tx).transaction(async (tx) => {
    const existingAccount = await tx
      .select({ state: Accounts.state })
      .from(Accounts)
      .where(eq(Accounts.oidcSubject, oidcSubject))
      .then(first);

    if (existingAccount?.state === AccountState.SUSPENDED) {
      throw new PermissionDeniedError();
    }

    const isRejoining = existingAccount?.state === AccountState.DISABLED;
    const account = await tx
      .insert(Accounts)
      .values({
        displayName,
        oidcSubject,
        state: AccountState.ACTIVE,
      })
      .onConflictDoUpdate({
        target: [Accounts.oidcSubject],
        set: { displayName, state: AccountState.ACTIVE },
        setWhere: ne(Accounts.state, AccountState.SUSPENDED),
      })
      .returning({ id: Accounts.id })
      .then(first);

    if (!account) {
      throw new PermissionDeniedError();
    }

    const activeProfile = isRejoining
      ? undefined
      : await tx
          .select({ id: Profiles.id })
          .from(Profiles)
          .innerJoin(
            AccountProfiles,
            and(
              eq(AccountProfiles.profileId, Profiles.id),
              eq(AccountProfiles.accountId, account.id),
            ),
          )
          .where(eq(Profiles.state, ProfileState.ACTIVE))
          .orderBy(desc(Profiles.id))
          .limit(1)
          .then(first);

    const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    await tx.insert(Sessions).values({
      accountId: account.id,
      activeProfileId: activeProfile?.id ?? null,
      state: SessionState.ACTIVE,
      token,
      tokenHash: hashSessionToken(token),
    });
    return token;
  });
};
