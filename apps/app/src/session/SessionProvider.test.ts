import assert from 'node:assert/strict';
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { createElement, StrictMode } from 'react';
import { act, create } from 'react-test-renderer';
import type { ComponentType, PropsWithChildren, ReactElement, ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const platform = { OS: 'web' };
let actorProfileId: string | null = null;
let persistedProfileId: string | null = null;
let pendingProfileRead: Promise<string | null> | null = null;
let pendingProfileDelete: Promise<void> | null = null;
let profileReadFails = false;
let onProfileRead: (() => void) | null = null;
let readCalls = 0;
let deleteCalls = 0;
let serverSelectedProfileId: string | null = 'profile-server';
let authLifecycleKey = 'auth-1';
let actorLifecycleKey = 'actor-1';
let serverAccountId: string | null = 'account-1';
let serverAccountName: string | null = 'Account';
let serverSessionId: string | null = 'session-1';
let nativeToken: string | null = null;
let nativeClearCalls = 0;
let nativeClearFails = false;
let strictMode = false;
let deferActorReset = false;
let rejectedActorResetAccepted = true;
const resetActorCalls: Array<string | null | undefined> = [];
let rejectedActorResetCalls = 0;
const writes: string[] = [];
const clearNativeSession = async () => {
  nativeClearCalls += 1;
  if (nativeClearFails) {
    throw new Error('native session cleanup failed');
  }
};
const resetActor = (profileId?: string | null) => {
  resetActorCalls.push(profileId);
  if (!deferActorReset) {
    actorProfileId = profileId ?? null;
  }
};
const resetRejectedCurrentActor = () => {
  rejectedActorResetCalls += 1;
  if (!rejectedActorResetAccepted) {
    return false;
  }
  resetActor(null);
  return true;
};
let latestSessionErrorReporter: ReactElement<{
  actorLifecycleKey: string;
  authLifecycleKey: string;
  onError: (authKey: string, actorKey: string) => void;
}> | null = null;
let renderer: ReactTestRenderer | null = null;
let SessionProvider: ComponentType<PropsWithChildren>;
let useSession: () => {
  accountId: string | null;
  accountName: string | null;
  selectedProfileId: string | null;
  sessionId: string | null;
  status: string;
};

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

mockModule('react-native', { Platform: platform });
mockModule('react-relay', {
  graphql: () => 'SessionProviderQuery',
  useLazyLoadQuery: () => ({
    currentSession: serverSessionId
      ? {
          id: serverSessionId,
          selectedProfile: serverSelectedProfileId ? { id: serverSelectedProfileId } : null,
        }
      : null,
    me: serverAccountId ? { id: serverAccountId, name: serverAccountName } : null,
  }),
});
mockModule('@/auth/selectedProfileStorage', {
  deleteSelectedProfile: () => {
    deleteCalls += 1;
    return pendingProfileDelete ?? Promise.resolve();
  },
  readSelectedProfile: () => {
    readCalls += 1;
    const readStarted = onProfileRead;
    onProfileRead = null;
    readStarted?.();
    if (profileReadFails) {
      return Promise.reject(new Error('selected profile read failed'));
    }
    return pendingProfileRead ?? Promise.resolve(persistedProfileId);
  },
  writeSelectedProfile: async (profileId: string) => {
    writes.push(profileId);
  },
});
mockModule('@/components/RelayFailOpenBoundary', {
  RelayFailOpenBoundary: ({ children, fallback }: PropsWithChildren<{ fallback: ReactNode }>) => {
    latestSessionErrorReporter = fallback as typeof latestSessionErrorReporter;
    return children;
  },
});
mockModule('@/components/Splash', { Splash: () => null });
mockModule('@/relay/RelayActorProvider', {
  useRelayActor: () => ({
    clearNativeSession,
    nativeToken,
    resetActor,
    resetRejectedCurrentActor,
    selectedProfileId: actorProfileId,
  }),
  useRelayActorLifecycleKey: () => actorLifecycleKey,
  useRelayAuthLifecycleKey: () => authLifecycleKey,
});

before(async () => {
  ({ SessionProvider, useSession } = await import('./SessionProvider'));
});

beforeEach(() => {
  actorProfileId = null;
  persistedProfileId = null;
  pendingProfileRead = null;
  pendingProfileDelete = null;
  profileReadFails = false;
  onProfileRead = null;
  readCalls = 0;
  deleteCalls = 0;
  serverSelectedProfileId = 'profile-server';
  authLifecycleKey = 'auth-1';
  actorLifecycleKey = 'actor-1';
  serverAccountId = 'account-1';
  serverAccountName = 'Account';
  serverSessionId = 'session-1';
  platform.OS = 'web';
  nativeToken = null;
  nativeClearCalls = 0;
  nativeClearFails = false;
  strictMode = false;
  deferActorReset = false;
  rejectedActorResetAccepted = true;
  latestSessionErrorReporter = null;
  resetActorCalls.length = 0;
  rejectedActorResetCalls = 0;
  writes.length = 0;
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
});

describe('SessionProvider selected profile bootstrap', () => {
  it('keeps the server default hidden until the saved profile is verified', async () => {
    let resolveProfileRead!: (profileId: string | null) => void;
    const profileRead = new Promise<string | null>((resolve) => {
      resolveProfileRead = resolve;
    });
    pendingProfileRead = profileRead;

    await renderProvider();

    assert.deepEqual(readSession(), {
      accountId: 'account-1',
      accountName: 'Account',
      selectedProfileId: null,
      sessionId: 'session-1',
      status: 'valid',
    });

    await act(async () => {
      resolveProfileRead('profile-client');
      await profileRead;
    });
    assert.deepEqual(resetActorCalls, ['profile-client']);

    actorLifecycleKey = 'actor-2';
    serverSelectedProfileId = 'profile-client';
    await updateProvider();

    assert.deepEqual(readSession(), {
      accountId: 'account-1',
      accountName: 'Account',
      selectedProfileId: 'profile-client',
      sessionId: 'session-1',
      status: 'valid',
    });
  });

  it('restores the scoped client profile without rewriting it', async () => {
    persistedProfileId = 'profile-client';

    await renderProvider();

    assert.deepEqual(resetActorCalls, ['profile-client']);
    assert.deepEqual(writes, []);
  });

  it('keeps active Session identity when no Profile is selected', async () => {
    serverSelectedProfileId = null;

    await renderProvider();

    assert.deepEqual(readSession(), {
      accountId: 'account-1',
      accountName: 'Account',
      selectedProfileId: null,
      sessionId: 'session-1',
      status: 'valid',
    });
    assert.equal(deleteCalls, 0);
  });

  it('falls back to the server-selected profile when client storage is empty', async () => {
    await renderProvider();

    assert.deepEqual(resetActorCalls, ['profile-server']);
    assert.deepEqual(writes, ['profile-server']);
  });

  it('reconciles an actor rejected by the server back to its fallback profile', async () => {
    actorProfileId = 'profile-client';

    await renderProvider();

    assert.deepEqual(resetActorCalls, ['profile-server']);
    assert.deepEqual(writes, ['profile-server']);
  });

  it('ignores stale actor and auth error reports but retains current-auth identity', async () => {
    await renderProvider();
    assert.ok(latestSessionErrorReporter);
    const firstReporter = latestSessionErrorReporter;

    actorLifecycleKey = 'actor-2';
    await updateProvider();
    assert.ok(latestSessionErrorReporter);
    const secondReporter = latestSessionErrorReporter;
    await act(async () => firstReporter.props.onError('auth-1', 'actor-1'));

    assert.deepEqual(readSession(), {
      accountId: 'account-1',
      accountName: 'Account',
      selectedProfileId: 'profile-server',
      sessionId: 'session-1',
      status: 'valid',
    });

    authLifecycleKey = 'auth-2';
    actorLifecycleKey = 'actor-3';
    serverAccountId = 'account-2';
    serverAccountName = 'Second account';
    serverSessionId = 'session-2';
    serverSelectedProfileId = 'profile-second';
    await updateProvider();
    await act(async () => {
      await Promise.resolve();
    });
    await updateProvider();
    assert.ok(latestSessionErrorReporter);
    const currentReporter = latestSessionErrorReporter;
    await act(async () => secondReporter.props.onError('auth-1', 'actor-2'));

    assert.deepEqual(readSession(), {
      accountId: 'account-2',
      accountName: 'Second account',
      selectedProfileId: 'profile-second',
      sessionId: 'session-2',
      status: 'valid',
    });

    await act(async () => currentReporter.props.onError('auth-2', 'actor-3'));
    assert.deepEqual(readSession(), {
      accountId: 'account-2',
      accountName: 'Second account',
      selectedProfileId: null,
      sessionId: 'session-2',
      status: 'valid',
    });
  });

  it('cleans selected-profile storage for a confirmed guest without delaying guest identity', async () => {
    let resolveDelete!: () => void;
    const deletion = new Promise<void>((resolve) => {
      resolveDelete = resolve;
    });
    pendingProfileDelete = deletion;
    actorProfileId = 'profile-before-guest';
    serverSessionId = null;
    serverAccountId = null;

    await renderProvider();

    assert.equal(readSession().status, 'guest');
    assert.equal(readSession().selectedProfileId, null);
    assert.deepEqual(resetActorCalls, [null]);
    assert.equal(deleteCalls, 1);
    assert.equal(readCalls, 0);

    await act(async () => {
      resolveDelete();
      await deletion;
    });
  });

  it('waits for account-change cleanup before reading or writing the new default', async () => {
    actorProfileId = 'profile-a';
    serverSelectedProfileId = 'profile-a';
    let resolveDelete!: () => void;
    const deletion = new Promise<void>((resolve) => {
      resolveDelete = resolve;
    });
    pendingProfileDelete = deletion;

    await renderProvider();
    assert.equal(readCalls, 0);
    assert.equal(deleteCalls, 0);

    serverAccountId = 'account-2';
    serverAccountName = 'Second account';
    serverSessionId = 'session-2';
    serverSelectedProfileId = 'profile-b';
    authLifecycleKey = 'auth-2';
    await updateProvider();
    assert.deepEqual(resetActorCalls, [null]);
    assert.equal(deleteCalls, 1);

    actorLifecycleKey = 'actor-2';
    await updateProvider();
    assert.equal(readCalls, 0);
    assert.deepEqual(writes, []);

    await act(async () => {
      resolveDelete();
      await deletion;
    });
    assert.equal(readCalls, 1);
    assert.deepEqual(writes, ['profile-b']);
    assert.deepEqual(resetActorCalls, [null, 'profile-b']);
  });

  it('does not reconcile a replayed stale actor snapshot before account-change cleanup', async () => {
    actorProfileId = 'profile-a';
    serverSelectedProfileId = 'profile-a';
    await renderProvider();

    let resolveDelete!: () => void;
    const deletion = new Promise<void>((resolve) => {
      resolveDelete = resolve;
    });
    pendingProfileDelete = deletion;
    deferActorReset = true;
    serverAccountId = 'account-2';
    serverAccountName = 'Second account';
    serverSessionId = 'session-2';
    serverSelectedProfileId = 'profile-b';
    await updateProvider();
    assert.deepEqual(resetActorCalls, [null]);

    actorLifecycleKey = 'actor-2';
    await updateProvider();
    assert.equal(readCalls, 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(resetActorCalls, [null]);

    await act(async () => {
      resolveDelete();
      await deletion;
    });
    assert.deepEqual(writes, ['profile-b']);
    assert.deepEqual(resetActorCalls, [null, 'profile-b']);
  });

  it('reuses a pending restore through StrictMode effect replay and applies it once', async () => {
    let resolveProfileRead!: (profileId: string | null) => void;
    const profileRead = new Promise<string | null>((resolve) => {
      resolveProfileRead = resolve;
    });
    pendingProfileRead = profileRead;
    strictMode = true;

    await renderProvider();
    assert.equal(readCalls, 1);

    await act(async () => {
      resolveProfileRead('profile-client');
      await profileRead;
    });
    assert.deepEqual(resetActorCalls, ['profile-client']);
    assert.equal(readCalls, 1);
  });

  it('does not loop on a cached id rejected by a null server selection and later uses the server fallback', async () => {
    persistedProfileId = 'profile-client';
    serverSelectedProfileId = null;

    await renderProvider();
    assert.deepEqual(resetActorCalls, ['profile-client']);
    assert.equal(readCalls, 1);

    actorLifecycleKey = 'actor-2';
    await updateProvider();
    assert.deepEqual(resetActorCalls, ['profile-client', null]);
    assert.equal(rejectedActorResetCalls, 1);
    assert.equal(deleteCalls, 0);

    actorLifecycleKey = 'actor-3';
    await updateProvider();
    assert.equal(readCalls, 1);
    assert.equal(deleteCalls, 0);

    serverSelectedProfileId = 'profile-server-later';
    actorLifecycleKey = 'actor-4';
    await updateProvider();
    assert.equal(readCalls, 1);
    assert.deepEqual(writes, ['profile-server-later']);
    assert.deepEqual(resetActorCalls, ['profile-client', null, 'profile-server-later']);
  });

  it('does not issue an unguarded null reset when the rejected-actor transition is stale', async () => {
    actorProfileId = 'profile-client';
    serverSelectedProfileId = null;
    rejectedActorResetAccepted = false;

    await renderProvider();

    assert.equal(rejectedActorResetCalls, 1);
    assert.deepEqual(resetActorCalls, []);
    assert.equal(actorProfileId, 'profile-client');
  });

  it('keeps verified guest identity and selected-profile cleanup when native token cleanup fails', async () => {
    platform.OS = 'ios';
    nativeToken = 'stale-token';
    nativeClearFails = true;
    serverSessionId = null;
    serverAccountId = null;

    await renderProvider();

    assert.equal(nativeClearCalls, 1);
    assert.equal(deleteCalls, 1);
    assert.deepEqual(readSession(), {
      accountId: null,
      accountName: null,
      selectedProfileId: null,
      sessionId: null,
      status: 'guest',
    });
  });

  it('does not clear or reapply a server-matching actor across re-queries and stale reports', async () => {
    actorProfileId = 'profile-server';
    await renderProvider();
    assert.equal(readSession().selectedProfileId, 'profile-server');
    assert.equal(deleteCalls, 0);
    assert.equal(readCalls, 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(resetActorCalls, []);

    actorLifecycleKey = 'actor-2';
    await updateProvider();
    assert.equal(readSession().selectedProfileId, 'profile-server');
    assert.equal(deleteCalls, 0);
    assert.equal(readCalls, 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(resetActorCalls, []);

    assert.ok(latestSessionErrorReporter);
    await act(async () => latestSessionErrorReporter?.props.onError('stale-auth', 'stale-actor'));
    await updateProvider();
    assert.equal(deleteCalls, 0);
    assert.equal(readCalls, 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(resetActorCalls, []);
  });

  it('ignores a pending prior-account restore and falls back after cleanup and storage reads fail', async () => {
    let resolveOldRead!: (profileId: string | null) => void;
    const oldRead = new Promise<string | null>((resolve) => {
      resolveOldRead = resolve;
    });
    let signalOldReadStarted!: () => void;
    const oldReadStarted = new Promise<void>((resolve) => {
      signalOldReadStarted = resolve;
    });
    pendingProfileRead = oldRead;
    onProfileRead = signalOldReadStarted;
    serverSelectedProfileId = null;

    await renderProvider();
    await oldReadStarted;

    let rejectDelete!: (error: Error) => void;
    const deletion = new Promise<void>((_resolve, reject) => {
      rejectDelete = reject;
    });
    pendingProfileDelete = deletion;
    pendingProfileRead = null;
    serverAccountId = 'account-2';
    serverAccountName = 'Second account';
    serverSessionId = 'session-2';
    serverSelectedProfileId = 'profile-server-b';
    authLifecycleKey = 'auth-2';
    actorLifecycleKey = 'actor-2';

    await updateProvider();

    await act(async () => {
      resolveOldRead('profile-old-account');
      await oldRead;
    });
    assert.deepEqual(resetActorCalls, []);

    profileReadFails = true;
    await act(async () => {
      rejectDelete(new Error('selected profile cleanup failed'));
      await deletion.catch(() => undefined);
    });
    await updateProvider();

    assert.deepEqual(readSession(), {
      accountId: 'account-2',
      accountName: 'Second account',
      selectedProfileId: 'profile-server-b',
      sessionId: 'session-2',
      status: 'valid',
    });
    assert.deepEqual(resetActorCalls, ['profile-server-b']);
    assert.deepEqual(writes, ['profile-server-b']);
  });
});

async function renderProvider() {
  await act(async () => {
    renderer = create(providerElement());
  });
  assert.ok(renderer);
}

async function updateProvider() {
  assert.ok(renderer);
  await act(async () => {
    renderer?.update(providerElement());
  });
}

function providerElement() {
  const provider = createElement(SessionProvider, null, createElement(SessionProbe));
  return strictMode ? createElement(StrictMode, null, provider) : provider;
}

function readSession() {
  assert.ok(renderer);
  const sessionProbe = renderer.root.findAll((node) => String(node.type) === 'Session')[0];
  assert.ok(sessionProbe);
  return sessionProbe.props;
}

function SessionProbe() {
  const session = useSession();
  return createElement('Session', session);
}

let useActorSettledHook: () => boolean;
const settledRenders: boolean[] = [];

describe('SessionProvider actor settled gate', () => {
  before(async () => {
    ({ useActorSettled: useActorSettledHook } = await import('./SessionProvider'));
  });

  beforeEach(() => {
    settledRenders.length = 0;
  });

  it('is settled immediately for a guest', async () => {
    serverSessionId = null;
    serverAccountId = null;

    await renderSettled();

    assert.equal(readSettled(), true);
    assert.deepEqual(resetActorCalls, []);
  });

  it('is unsettled for a saved Profile until resetActor applies it to the new key', async () => {
    let resolveProfileRead!: (profileId: string | null) => void;
    const profileRead = new Promise<string | null>((resolve) => {
      resolveProfileRead = resolve;
    });
    pendingProfileRead = profileRead;
    persistedProfileId = 'profile-client';
    serverSelectedProfileId = 'profile-client';

    await renderSettled();
    assert.equal(readSettled(), false);
    assert.deepEqual(resetActorCalls, []);

    await act(async () => {
      resolveProfileRead('profile-client');
      await profileRead;
    });
    assert.deepEqual(resetActorCalls, ['profile-client']);

    actorProfileId = 'profile-client';
    actorLifecycleKey = 'actor-2';
    await updateSettled();

    assert.equal(readSettled(), true);
    assert.equal(readSession().selectedProfileId, 'profile-client');
  });

  it('becomes settled once the server-only Profile is applied', async () => {
    let resolveProfileRead!: (profileId: string | null) => void;
    const profileRead = new Promise<string | null>((resolve) => {
      resolveProfileRead = resolve;
    });
    pendingProfileRead = profileRead;
    serverSelectedProfileId = 'profile-server';

    await renderSettled();
    assert.equal(readSettled(), false);

    await act(async () => {
      resolveProfileRead(null);
      await profileRead;
    });
    assert.deepEqual(resetActorCalls, ['profile-server']);

    await updateSettled();
    assert.equal(readSettled(), true);
    assert.equal(readSession().selectedProfileId, 'profile-server');
  });

  it('becomes settled after the storage read completes when no Profile exists anywhere', async () => {
    let resolveProfileRead!: (profileId: string | null) => void;
    const profileRead = new Promise<string | null>((resolve) => {
      resolveProfileRead = resolve;
    });
    pendingProfileRead = profileRead;
    serverSelectedProfileId = null;

    await renderSettled();
    assert.equal(readSettled(), false);

    await act(async () => {
      resolveProfileRead(null);
      await profileRead;
    });

    assert.equal(readSettled(), true);
    assert.deepEqual(resetActorCalls, []);
    assert.deepEqual(writes, []);
  });

  it('becomes settled when the rejected-actor reset chain ends', async () => {
    actorProfileId = 'profile-client';
    serverSelectedProfileId = null;

    await renderSettled();
    assert.equal(readSettled(), false);

    await updateSettled();

    assert.deepEqual(resetActorCalls, [null]);
    assert.equal(readSettled(), true);
  });

  it('becomes settled for a session failure on the current key while the status is still valid', async () => {
    deferActorReset = true;
    serverSelectedProfileId = 'profile-server';

    await renderSettled();
    assert.equal(readSettled(), false);
    assert.equal(readSession().status, 'valid');
    assert.equal(readSession().selectedProfileId, null);

    const reporter = latestSessionErrorReporter;
    assert.ok(reporter);
    await act(async () => reporter.props.onError('auth-1', 'actor-1'));

    assert.equal(readSettled(), true);
    assert.equal(readSession().status, 'valid');
    assert.equal(readSession().selectedProfileId, null);
  });

  it('is settled when the Session has no account even if a Profile is selected', async () => {
    serverAccountId = null;
    serverAccountName = null;
    serverSessionId = 'session-1';
    serverSelectedProfileId = 'profile-server';

    await renderSettled();

    assert.equal(readSettled(), true);
    assert.deepEqual(resetActorCalls, []);
  });

  it('is unsettled while a user Profile switch waits for the new key Session', async () => {
    actorProfileId = 'profile-a';
    serverSelectedProfileId = 'profile-a';

    await renderSettled();
    assert.equal(readSettled(), true);
    settledRenders.length = 0;

    actorProfileId = 'profile-b';
    serverSelectedProfileId = 'profile-b';
    actorLifecycleKey = 'actor-2';
    await updateSettled();

    assert.equal(settledRenders[0], false);
    assert.equal(readSettled(), true);
    assert.equal(readSession().selectedProfileId, 'profile-b');
  });

  it('is unsettled while an auth change waits for the new identity to restore', async () => {
    await renderSettled();
    // 초기 restore가 mock actor에 profile을 적용한 뒤 render될 때까지 bounded하게 기다린다.
    for (let i = 0; i < 8 && !readSettled(); i += 1) {
      await updateSettled();
    }
    assert.equal(readSettled(), true);
    settledRenders.length = 0;

    authLifecycleKey = 'auth-2';
    actorLifecycleKey = 'actor-3';
    serverAccountId = 'account-2';
    serverAccountName = 'Second account';
    serverSessionId = 'session-2';
    serverSelectedProfileId = 'profile-second';
    await updateSettled();

    assert.equal(settledRenders[0], false);
    // accountChanged는 actor를 null로 비우고, 이어지는 restore가 mock actor에 profile을 적용한다.
    // mock resetActor는 render를 일으키지 않으므로 restore 체인이 끝날 때까지 bounded하게 다시 render한다.
    for (let i = 0; i < 8 && readSession().selectedProfileId !== 'profile-second'; i += 1) {
      await updateSettled();
    }

    assert.equal(readSettled(), true);
    assert.equal(readSession().accountId, 'account-2');
    assert.equal(readSession().selectedProfileId, 'profile-second');
  });
});

async function renderSettled() {
  await act(async () => {
    renderer = create(settledProviderElement());
  });
  assert.ok(renderer);
}

async function updateSettled() {
  assert.ok(renderer);
  await act(async () => {
    renderer?.update(settledProviderElement());
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
  });
}

function settledProviderElement() {
  return createElement(
    SessionProvider,
    null,
    createElement(SessionProbe),
    createElement(SettledProbe),
  );
}

function readSettled(): boolean {
  assert.ok(renderer);
  const settledProbe = renderer.root.findAll((node) => (node.type as unknown) === 'Settled')[0];
  assert.ok(settledProbe);
  return settledProbe.props.value;
}

function SettledProbe() {
  const settled = useActorSettledHook();
  settledRenders.push(settled);
  return createElement('Settled', { value: settled });
}
