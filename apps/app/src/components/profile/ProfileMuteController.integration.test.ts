import assert from 'node:assert/strict';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createElement } from 'react';
import * as ReactRelay from 'react-relay';
import { act, create } from 'react-test-renderer';
import {
  ConnectionHandler,
  createOperationDescriptor,
  Environment,
  getRequest,
  Network,
  Observable,
  RecordSource,
  ROOT_ID,
  Store,
} from 'relay-runtime';
import HomeConnectionQuery from '../post/__generated__/PostListHomeNextPageQuery.graphql';
import LocalConnectionQuery from '../post/__generated__/PostListLocalNextPageQuery.graphql';
import MuteMutation from './__generated__/ProfileMuteControllerMuteMutation.graphql';
import UnmuteMutation from './__generated__/ProfileMuteControllerUnmuteMutation.graphql';
import type { ComponentType } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type { GraphQLResponse } from 'relay-runtime';
import type { useProfileMuteMutations as UseProfileMuteMutations } from './ProfileMuteController';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type ProfileMuteController = {
  changeMuted: (
    change: {
      ownerProfileId: string;
      profileMuteId?: string | null;
      targetProfileId: string;
    },
    nextMuted: boolean,
  ) => Promise<void>;
};

type PendingRequest = {
  variables: Record<string, unknown>;
  sink: {
    complete(): void;
    error(error: Error): void;
    next(payload: GraphQLResponse): void;
  };
  settled: boolean;
};

const generationRef = { current: 1 };
let selectedProfileId: string | null = 'profile:owner-a';
let renderer: ReactTestRenderer | null = null;
let pendingRequests: PendingRequest[] = [];
let controller: ProfileMuteController | null = null;
let ControllerProbe: ComponentType;

mock.module('react-relay', {
  exports: {
    ...ReactRelay,
    graphql: (parts: TemplateStringsArray) => {
      const source = parts.join('');
      if (source.includes('ProfileMuteControllerMuteMutation')) {
        return MuteMutation;
      }
      if (source.includes('ProfileMuteControllerUnmuteMutation')) {
        return UnmuteMutation;
      }
      throw new Error('Unexpected GraphQL document.');
    },
  },
} as unknown as Parameters<typeof mock.module>[1]);
const analyticsCalls: unknown[][] = [];
mock.module('@/analytics/client', {
  exports: { trackAnalytics: (...args: unknown[]) => analyticsCalls.push(args) },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('@/relay/RelayEnvironmentBoundary', {
  exports: { useRelayEnvironmentGeneration: () => generationRef },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('@/session/SessionProvider', {
  exports: { useSession: () => ({ selectedProfileId }) },
} as unknown as Parameters<typeof mock.module>[1]);

let useProfileMuteMutations: typeof UseProfileMuteMutations;

before(async () => {
  ({ useProfileMuteMutations } = await import('./ProfileMuteController'));
  ControllerProbe = () => {
    controller = useProfileMuteMutations();
    return null;
  };
});

afterEach(async () => {
  await act(async () => {
    for (const request of pendingRequests) {
      if (!request.settled) {
        request.settled = true;
        request.sink.complete();
      }
    }
  });
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  controller = null;
  pendingRequests = [];
  analyticsCalls.length = 0;
  generationRef.current = 1;
  selectedProfileId = 'profile:owner-a';
});

describe('ProfileMuteController real Relay mutation contract', () => {
  it('mute normalizes viewerState and inserts only a loaded owner connection', async () => {
    const { environment, ownerA, targetA } = createEnvironment({
      loadOwnerAConnection: true,
      loadOwnerBConnection: false,
    });
    const { homeOperation, localOperation } = loadHomeAndLocalTimelines(environment);
    assert.equal(environment.check(homeOperation).status, 'available');
    assert.equal(environment.check(localOperation).status, 'available');
    await renderController(environment);

    const request = startChangeMuted({ ownerProfileId: ownerA, targetProfileId: targetA }, true);
    const pending = pendingRequests[0];
    assert.ok(pending);
    assert.deepEqual(pending.variables, {
      connections: [getProfileMuteConnectionId(ownerA)],
      id: targetA,
    });
    await respond(pending, muteResponse('profile-mute:new', targetA));
    await request;
    assert.deepEqual(analyticsCalls, [['profile_muted', {}]]);

    assert.equal(viewerStateMuteId(environment, targetA), 'profile-mute:new');
    assert.equal(environment.check(homeOperation).status, 'stale');
    assert.equal(environment.check(localOperation).status, 'available');
    assert.equal(pendingRequests.length, 1, 'mute should not start a Home request');
    assert.deepEqual(connectionNodeIds(environment, getProfileMuteConnectionId(ownerA)), [
      'profile-mute:new',
    ]);
    assert.equal(
      environment.getStore().getSource().get(getProfileMuteConnectionId('profile:owner-b')),
      undefined,
    );
  });

  it('mute GraphQL failure keeps viewer state and connection unchanged', async () => {
    const { environment, ownerA, targetA } = createEnvironment({
      loadOwnerAConnection: true,
      loadOwnerBConnection: false,
    });
    const homeOperation = loadHomeTimeline(environment);
    assert.equal(environment.check(homeOperation).status, 'available');
    await renderController(environment);

    const request = startChangeMuted({ ownerProfileId: ownerA, targetProfileId: targetA }, true);
    const rejection = request?.catch((error: unknown) => error);
    const pending = pendingRequests[0];
    assert.ok(pending);
    await respond(pending, {
      data: null,
      errors: [{ message: 'mute failure' }],
    } as unknown as GraphQLResponse);

    assert.match(String(await rejection), /mute failure/);
    assert.deepEqual(analyticsCalls, []);
    assert.equal(viewerStateMuteId(environment, targetA), null);
    assert.equal(environment.check(homeOperation).status, 'available');
    assert.deepEqual(connectionNodeIds(environment, getProfileMuteConnectionId(ownerA)), []);
  });

  it('mute succeeds when the durable relation is returned with a viewerState projection error', async () => {
    const { environment, ownerA, targetA } = createEnvironment({
      loadOwnerAConnection: true,
      loadOwnerBConnection: false,
    });
    const homeOperation = loadHomeTimeline(environment);
    assert.equal(environment.check(homeOperation).status, 'available');
    await renderController(environment);

    const request = startChangeMuted({ ownerProfileId: ownerA, targetProfileId: targetA }, true);
    const pending = pendingRequests[0];
    assert.ok(pending);
    await respond(pending, {
      data: {
        muteProfile: {
          profileMute: {
            __typename: 'ProfileMute',
            id: 'profile-mute:partial',
            targetProfile: {
              __typename: 'Profile',
              id: targetA,
              viewerState: null,
            },
          },
        },
      },
      errors: [
        {
          message: 'viewerState projection failed',
          path: ['muteProfile', 'profileMute', 'targetProfile', 'viewerState'],
        },
      ],
    });
    await request;

    assert.equal(environment.check(homeOperation).status, 'stale');
    assert.deepEqual(connectionNodeIds(environment, getProfileMuteConnectionId(ownerA)), [
      'profile-mute:partial',
    ]);
  });

  it('mute does not create an unloaded owner connection', async () => {
    const { environment, ownerA, targetA } = createEnvironment({
      loadOwnerAConnection: false,
      loadOwnerBConnection: false,
    });
    await renderController(environment);

    const request = startChangeMuted({ ownerProfileId: ownerA, targetProfileId: targetA }, true);
    const pending = pendingRequests[0];
    assert.ok(pending);
    assert.deepEqual(pending.variables, { connections: [], id: targetA });
    await respond(pending, muteResponse('profile-mute:unloaded', targetA));
    await request;

    assert.equal(
      environment.getStore().getSource().get(getProfileMuteConnectionId(ownerA)),
      undefined,
    );
    assert.equal(
      environment
        .getStore()
        .getSource()
        .get(ConnectionHandler.getConnectionID(ROOT_ID, 'PostList_homeTimeline')),
      undefined,
    );
    assert.equal(viewerStateMuteId(environment, targetA), 'profile-mute:unloaded');
  });

  it('nullable unmute success removes the exact owner relation and target viewer state', async () => {
    const { environment, ownerA, ownerB, targetA, targetB } = createEnvironment({
      loadOwnerAConnection: true,
      loadOwnerBConnection: true,
      ownerARelationId: 'profile-mute:a',
      ownerBRelationId: 'profile-mute:b',
      targetARelationId: 'profile-mute:a',
      targetBRelationId: 'profile-mute:b',
    });
    const { homeOperation, localOperation } = loadHomeAndLocalTimelines(environment);
    assert.equal(environment.check(homeOperation).status, 'available');
    assert.equal(environment.check(localOperation).status, 'available');
    selectedProfileId = ownerA;
    await renderController(environment);

    const request = startChangeMuted(
      {
        ownerProfileId: ownerA,
        profileMuteId: 'profile-mute:a',
        targetProfileId: targetA,
      },
      false,
    );
    const pending = pendingRequests[0];
    assert.ok(pending);
    assert.deepEqual(pending.variables, {
      connections: [getProfileMuteConnectionId(ownerA)],
      id: 'profile-mute:a',
    });
    await respond(pending, {
      data: {
        unmuteProfile: {
          profileMuteId: 'profile-mute:a',
          deletedProfileMuteId: 'profile-mute:a',
          targetProfile: {
            __typename: 'Profile',
            id: targetA,
            viewerState: { __typename: 'ProfileViewerState', profileMute: null },
          },
        },
      },
    });
    await request;

    assert.equal(viewerStateMuteId(environment, targetA), null);
    assert.equal(environment.check(homeOperation).status, 'stale');
    assert.equal(environment.check(localOperation).status, 'available');
    assert.equal(pendingRequests.length, 1, 'unmute should not start a Home request');
    assert.deepEqual(connectionNodeIds(environment, getProfileMuteConnectionId(ownerA)), []);
    assert.equal(environment.getStore().getSource().get('profile-mute:a'), null);
    assert.equal(viewerStateMuteId(environment, targetB), 'profile-mute:b');
    assert.deepEqual(connectionNodeIds(environment, getProfileMuteConnectionId(ownerB)), [
      'profile-mute:b',
    ]);
  });

  it('unmute succeeds when the exact deleted ID is returned with a viewerState projection error', async () => {
    const relationId = 'profile-mute:partial';
    const { environment, ownerA, targetA } = createEnvironment({
      loadOwnerAConnection: true,
      loadOwnerBConnection: false,
      ownerARelationId: relationId,
      targetARelationId: relationId,
    });
    const homeOperation = loadHomeTimeline(environment);
    assert.equal(environment.check(homeOperation).status, 'available');
    await renderController(environment);

    const request = startChangeMuted(
      { ownerProfileId: ownerA, profileMuteId: relationId, targetProfileId: targetA },
      false,
    );
    const pending = pendingRequests[0];
    assert.ok(pending);
    await respond(pending, {
      data: {
        unmuteProfile: {
          profileMuteId: relationId,
          deletedProfileMuteId: relationId,
          targetProfile: {
            __typename: 'Profile',
            id: targetA,
            viewerState: null,
          },
        },
      },
      errors: [
        {
          message: 'viewerState projection failed',
          path: ['unmuteProfile', 'targetProfile', 'viewerState'],
        },
      ],
    });
    await request;
    assert.deepEqual(analyticsCalls, [['profile_unmuted', {}]]);

    assert.equal(environment.check(homeOperation).status, 'stale');
    assert.equal(environment.getStore().getSource().get(relationId), null);
    assert.deepEqual(connectionNodeIds(environment, getProfileMuteConnectionId(ownerA)), []);
  });

  it('null unmute acknowledgment preserves the successful no-op behavior and other-owner relation', async () => {
    const relationId = 'profile-mute:other-owner';
    const { environment, ownerA, ownerB, targetB } = createEnvironment({
      loadOwnerAConnection: true,
      loadOwnerBConnection: true,
      ownerBRelationId: relationId,
      targetBRelationId: relationId,
    });
    const homeOperation = loadHomeTimeline(environment);
    assert.equal(environment.check(homeOperation).status, 'available');
    await renderController(environment);

    const request = startChangeMuted(
      { ownerProfileId: ownerA, profileMuteId: relationId, targetProfileId: targetB },
      false,
    );
    const pending = pendingRequests[0];
    assert.ok(pending);
    await respond(pending, {
      data: {
        unmuteProfile: {
          profileMuteId: null,
          deletedProfileMuteId: null,
          targetProfile: null,
        },
      },
    });
    await request;
    assert.deepEqual(analyticsCalls, []);

    assert.equal(environment.check(homeOperation).status, 'stale');
    assert.ok(environment.getStore().getSource().get(relationId));
    assert.deepEqual(connectionNodeIds(environment, getProfileMuteConnectionId(ownerB)), [
      relationId,
    ]);
  });

  it('network errors preserve the existing unmute relation', async () => {
    const { environment, ownerA, targetA } = createEnvironment({
      loadOwnerAConnection: true,
      loadOwnerBConnection: false,
      ownerARelationId: 'profile-mute:active',
      targetARelationId: 'profile-mute:active',
    });
    const homeOperation = loadHomeTimeline(environment);
    assert.equal(environment.check(homeOperation).status, 'available');
    await renderController(environment);

    const request = startChangeMuted(
      {
        ownerProfileId: ownerA,
        profileMuteId: 'profile-mute:active',
        targetProfileId: targetA,
      },
      false,
    );
    const rejection = request?.catch((error: unknown) => error);
    const pending = pendingRequests[0];
    assert.ok(pending);
    await act(async () => {
      pending.settled = true;
      pending.sink.error(new Error('network failure'));
    });

    assert.match(String(await rejection), /network failure/);
    assert.equal(viewerStateMuteId(environment, targetA), 'profile-mute:active');
    assert.equal(environment.check(homeOperation).status, 'available');
    assert.deepEqual(connectionNodeIds(environment, getProfileMuteConnectionId(ownerA)), [
      'profile-mute:active',
    ]);
  });

  it('a delayed actor A response cannot mutate actor B', async () => {
    const actorA = createEnvironment({
      loadOwnerAConnection: true,
      loadOwnerBConnection: false,
    });
    const actorB = createEnvironment({
      loadOwnerAConnection: false,
      loadOwnerBConnection: true,
    });
    const actorAHomeOperation = loadHomeTimeline(actorA.environment);
    const actorBHomeOperation = loadHomeTimeline(actorB.environment);
    assert.equal(actorA.environment.check(actorAHomeOperation).status, 'available');
    assert.equal(actorB.environment.check(actorBHomeOperation).status, 'available');
    selectedProfileId = actorA.ownerA;
    await renderController(actorA.environment);

    const request = startChangeMuted(
      { ownerProfileId: actorA.ownerA, targetProfileId: actorA.targetA },
      true,
    );
    const rejection = request?.catch((error: unknown) => error);
    const pending = pendingRequests[0];
    assert.ok(pending);

    selectedProfileId = actorB.ownerB;
    generationRef.current = 2;
    await act(async () => {
      renderer?.update(
        createElement(ReactRelay.RelayEnvironmentProvider, {
          environment: actorB.environment,
          children: createElement(ControllerProbe),
        }),
      );
    });

    await respond(pending, muteResponse('profile-mute:actor-a', actorA.targetA));
    assert.match(String(await rejection), /inactive Profile/);
    assert.equal(actorA.environment.check(actorAHomeOperation).status, 'stale');
    assert.equal(viewerStateMuteId(actorA.environment, actorA.targetA), 'profile-mute:actor-a');
    assert.equal(actorB.environment.check(actorBHomeOperation).status, 'available');
    assert.equal(viewerStateMuteId(actorB.environment, actorA.targetA), null);
    assert.deepEqual(
      connectionNodeIds(actorB.environment, getProfileMuteConnectionId(actorB.ownerB)),
      [],
    );
  });

  it('an unmounted mute rejects its stale result but invalidates loaded Home', async () => {
    const { environment, ownerA, targetA } = createEnvironment({
      loadOwnerAConnection: false,
      loadOwnerBConnection: false,
    });
    const homeOperation = loadHomeTimeline(environment);
    assert.equal(environment.check(homeOperation).status, 'available');
    await renderController(environment);

    const request = startChangeMuted({ ownerProfileId: ownerA, targetProfileId: targetA }, true);
    const rejection = request.catch((error: unknown) => error);
    const pending = pendingRequests[0];
    assert.ok(pending);

    await act(async () => renderer?.unmount());
    renderer = null;
    await respond(pending, muteResponse('profile-mute:unmounted', targetA));

    assert.match(String(await rejection), /inactive Profile/);
    assert.equal(viewerStateMuteId(environment, targetA), 'profile-mute:unmounted');
    assert.equal(environment.check(homeOperation).status, 'stale');
  });

  it('an unmounted unmute rejects its stale result but invalidates loaded Home', async () => {
    const relationId = 'profile-mute:unmounted';
    const { environment, ownerA, targetA } = createEnvironment({
      loadOwnerAConnection: true,
      loadOwnerBConnection: false,
      ownerARelationId: relationId,
      targetARelationId: relationId,
    });
    const homeOperation = loadHomeTimeline(environment);
    assert.equal(environment.check(homeOperation).status, 'available');
    await renderController(environment);

    const request = startChangeMuted(
      { ownerProfileId: ownerA, profileMuteId: relationId, targetProfileId: targetA },
      false,
    );
    const rejection = request.catch((error: unknown) => error);
    const pending = pendingRequests[0];
    assert.ok(pending);

    await act(async () => renderer?.unmount());
    renderer = null;
    await respond(pending, {
      data: {
        unmuteProfile: {
          profileMuteId: relationId,
          deletedProfileMuteId: relationId,
          targetProfile: {
            __typename: 'Profile',
            id: targetA,
            viewerState: { __typename: 'ProfileViewerState', profileMute: null },
          },
        },
      },
    });

    assert.match(String(await rejection), /inactive Profile/);
    assert.equal(viewerStateMuteId(environment, targetA), null);
    assert.equal(environment.check(homeOperation).status, 'stale');
  });
});

function createEnvironment(options: {
  loadOwnerAConnection: boolean;
  loadOwnerBConnection: boolean;
  ownerARelationId?: string;
  ownerBRelationId?: string;
  targetARelationId?: string;
  targetBRelationId?: string;
}) {
  const ownerA = 'profile:owner-a';
  const ownerB = 'profile:owner-b';
  const targetA = 'profile:target-a';
  const targetB = 'profile:target-b';
  const source = new RecordSource({
    [ownerA]: { __id: ownerA, __typename: 'Profile', id: ownerA },
    [ownerB]: { __id: ownerB, __typename: 'Profile', id: ownerB },
    [targetA]: {
      __id: targetA,
      __typename: 'Profile',
      id: targetA,
      viewerState: { __ref: 'viewer-state:target-a' },
    },
    [targetB]: {
      __id: targetB,
      __typename: 'Profile',
      id: targetB,
      viewerState: { __ref: 'viewer-state:target-b' },
    },
    'viewer-state:target-a': {
      __id: 'viewer-state:target-a',
      __typename: 'ProfileViewerState',
      ...(options.targetARelationId ? { profileMute: { __ref: options.targetARelationId } } : {}),
    },
    'viewer-state:target-b': {
      __id: 'viewer-state:target-b',
      __typename: 'ProfileViewerState',
      ...(options.targetBRelationId ? { profileMute: { __ref: options.targetBRelationId } } : {}),
    },
  });
  const environment = new Environment({
    network: Network.create((_request, variables) =>
      Observable.create((sink) => {
        const request: PendingRequest = { settled: false, sink, variables };
        pendingRequests.push(request);
      }),
    ),
    store: new Store(source),
  });

  for (const [ownerId, relationId, loaded] of [
    [ownerA, options.ownerARelationId, options.loadOwnerAConnection],
    [ownerB, options.ownerBRelationId, options.loadOwnerBConnection],
  ] as const) {
    if (!loaded) {
      continue;
    }
    const connectionId = getProfileMuteConnectionId(ownerId);
    const edgeId = connectionId + ':edge';
    source.set(connectionId, {
      __id: connectionId,
      __typename: '__Connection',
      edges: relationId ? { __refs: [edgeId] } : { __refs: [] },
    });
    if (relationId) {
      source.set(edgeId, {
        __id: edgeId,
        __typename: 'ProfileMuteConnectionEdge',
        cursor: relationId + ':cursor',
        node: { __ref: relationId },
      });
      source.set(relationId, {
        __id: relationId,
        __typename: 'ProfileMute',
        id: relationId,
      });
    }
  }

  return { environment, ownerA, ownerB, targetA, targetB };
}

function getProfileMuteConnectionId(ownerProfileId: string) {
  return ConnectionHandler.getConnectionID(ownerProfileId, 'SettingsMutedProfiles_profileMutes');
}

function loadHomeTimeline(environment: Environment) {
  const operation = createOperationDescriptor(getRequest(HomeConnectionQuery), {
    count: 20,
    cursor: null,
  });
  environment.commitPayload(operation, {
    homeTimeline: { edges: [], pageInfo: { endCursor: null, hasNextPage: false } },
  });
  return operation;
}

function loadHomeAndLocalTimelines(environment: Environment) {
  const homeOperation = loadHomeTimeline(environment);
  const localOperation = createOperationDescriptor(getRequest(LocalConnectionQuery), {
    count: 20,
    cursor: null,
  });
  environment.commitPayload(localOperation, {
    localTimeline: { edges: [], pageInfo: { endCursor: null, hasNextPage: false } },
  });
  return { homeOperation, localOperation };
}

function renderController(environment: Environment) {
  return act(async () => {
    renderer = create(
      createElement(ReactRelay.RelayEnvironmentProvider, {
        environment,
        children: createElement(ControllerProbe),
      }),
    );
  });
}

function startChangeMuted(
  change: {
    ownerProfileId: string;
    profileMuteId?: string | null;
    targetProfileId: string;
  },
  nextMuted: boolean,
) {
  let request!: Promise<void>;
  act(() => {
    request = controller!.changeMuted(change, nextMuted);
  });
  return request;
}

function respond(request: PendingRequest, payload: GraphQLResponse) {
  return act(async () => {
    request.settled = true;
    request.sink.next(payload);
    request.sink.complete();
  });
}

function muteResponse(relationId: string, targetProfileId: string): GraphQLResponse {
  return {
    data: mutePayload(relationId, targetProfileId),
  };
}

function mutePayload(relationId: string, targetProfileId: string) {
  return {
    muteProfile: {
      profileMute: {
        __typename: 'ProfileMute',
        id: relationId,
        targetProfile: {
          __typename: 'Profile',
          id: targetProfileId,
          viewerState: {
            __typename: 'ProfileViewerState',
            profileMute: {
              __typename: 'ProfileMute',
              id: relationId,
            },
          },
        },
      },
    },
  };
}

function viewerStateMuteId(environment: Environment, targetProfileId: string) {
  const target = environment.getStore().getSource().get(targetProfileId);
  const viewerStateId = target?.viewerState?.__ref;
  const relation = viewerStateId
    ? environment.getStore().getSource().get(viewerStateId)?.profileMute
    : undefined;
  return relation?.__ref ?? null;
}

function connectionNodeIds(environment: Environment, connectionId: string) {
  const source = environment.getStore().getSource();
  const edgeIds = source.get(connectionId)?.edges?.__refs ?? [];
  return edgeIds.map((edgeId: string) => source.get(edgeId)?.node?.__ref);
}
