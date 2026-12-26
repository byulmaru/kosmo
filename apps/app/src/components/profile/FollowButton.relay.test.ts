import assert from 'node:assert/strict';
import { afterEach, before, mock, test } from 'node:test';
import { createElement } from 'react';
import * as ReactRelay from 'react-relay';
import { act, create } from 'react-test-renderer';
import {
  ConnectionHandler,
  createOperationDescriptor,
  Environment,
  Network,
  Observable,
  RecordSource,
  ROOT_ID,
  Store,
} from 'relay-runtime';
import homeQuery from '../timeline/__generated__/HomePageQuery.graphql';
import localQuery from '../timeline/__generated__/LocalPageQuery.graphql';
import followFragment from './__generated__/FollowButton_profile.graphql';
import cancelMutation from './__generated__/FollowButtonCancelProfileFollowRequestMutation.graphql';
import followMutation from './__generated__/FollowButtonFollowProfileMutation.graphql';
import unfollowMutation from './__generated__/FollowButtonUnfollowProfileMutation.graphql';
import profileFragment from './__generated__/ProfileBlockAction_profile.graphql';
import blockFragment from './__generated__/ProfileBlockAction_profileBlock.graphql';
import blockMutation from './__generated__/ProfileBlockActionBlockMutation.graphql';
import unblockMutation from './__generated__/ProfileBlockActionUnblockMutation.graphql';
import type { ReactTestRenderer } from 'react-test-renderer';
import type { GraphQLResponse } from 'relay-runtime';
import type { FollowButton as FollowButtonExport } from './FollowButton';
import type { ProfileBlockAction as BlockActionExport } from './ProfileBlockAction';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);
const artifacts = [
  followFragment,
  followMutation,
  cancelMutation,
  unfollowMutation,
  blockFragment,
  profileFragment,
  blockMutation,
  unblockMutation,
];
mockModule('react-relay', {
  ...ReactRelay,
  graphql: (parts: TemplateStringsArray) => {
    const name = parts.join('').match(/(?:mutation|fragment)\s+(\w+)/)?.[1];
    const artifact = artifacts.find(
      (item) => ('params' in item ? item.params.name : item.name) === name,
    );
    assert.ok(artifact, name);
    return artifact;
  },
});
mockModule('react-native', { StyleSheet: { create: (styles: object) => styles }, View: 'View' });
mockModule('@/components/ui/Button', { Button: 'Button' });
mockModule('@/components/ui/ConfirmationContent', { ConfirmationContent: 'ConfirmationContent' });
mockModule('@/components/ui/ModalSheet', { ModalSheet: 'ModalSheet' });
const analyticsEvents: unknown[][] = [];
mockModule('@/analytics/client', {
  trackAnalytics: (...args: unknown[]) => analyticsEvents.push(args),
});
const toasts: string[] = [];
mockModule('@/components/ui/ToastProvider', {
  useToast: () => ({ showToast: (message: string) => toasts.push(message) }),
});
let selectedProfileId = 'owner-a';
mockModule('@/session/SessionProvider', { useSession: () => ({ selectedProfileId }) });

const targetId = 'target-a';
const blockId = 'block-a';
const stateId = 'client:target-a:viewerState';
const requests: Array<{
  name: string;
  variables: unknown;
  sink: { next(value: GraphQLResponse): void; complete(): void; error(error: Error): void };
}> = [];
const fieldEvents: unknown[] = [];
let renderer: ReactTestRenderer | null = null;
let FollowButton: typeof FollowButtonExport;
let ProfileBlockAction: typeof BlockActionExport;
let focusCount = 0;
const control = {
  focus: () => {
    focusCount += 1;
  },
};
before(async () => {
  ({ FollowButton } = await import('./FollowButton'));
  ({ ProfileBlockAction } = await import('./ProfileBlockAction'));
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = null;
  requests.length = 0;
  fieldEvents.length = 0;
  toasts.length = 0;
  analyticsEvents.length = 0;
  selectedProfileId = 'owner-a';
  focusCount = 0;
});

function createEnvironment() {
  const environment = new Environment({
    network: Network.create((request, variables) =>
      Observable.create((sink) => {
        requests.push({ name: request.name, variables, sink });
      }),
    ),
    relayFieldLogger: (event) => fieldEvents.push(event),
    store: new Store(new RecordSource()),
  });
  environment.commitUpdate((store) => {
    const target = store.create(targetId, 'Profile');
    for (const [field, value] of Object.entries({
      id: targetId,
      displayName: '대상',
      handle: 'target',
      relativeHandle: '@target',
      followPolicy: 'OPEN',
      followersCount: 0,
    })) {
      target.setValue(value, field);
    }
    const state = store.create(stateId, 'ProfileViewerState');
    state.setValue(false, 'isSelf');
    state.setValue(null, 'follow');
    state.setValue(null, 'followRequest');
    const block = store.create(blockId, 'ProfileBlock');
    block.setValue(blockId, 'id');
    block.setLinkedRecord(target, 'targetProfile');
    state.setLinkedRecord(block, 'profileBlock');
    target.setLinkedRecord(state, 'viewerState');
    const connection = store.create(
      ConnectionHandler.getConnectionID(selectedProfileId, 'SettingsBlockedProfiles_profileBlocks'),
      'ProfileBlockConnection',
    );
    const edge = ConnectionHandler.createEdge(
      store,
      connection,
      block,
      'ProfileBlockConnectionEdge',
    );
    connection.setLinkedRecords([edge], 'edges');
    store.create('unrelated', 'Profile').setValue('보존', 'displayName');
  });
  return environment;
}

async function render(
  environment: Environment,
  showBlockAction = false,
  blockActionOptions: { buttonLabel?: string; onBlocked?: () => void } = {},
) {
  const owner = createOperationDescriptor(followMutation, { id: targetId }).request;
  const children = [
    createElement(FollowButton, {
      key: 'follow',
      profile: {
        __id: targetId,
        __fragments: { FollowButton_profile: {} },
        __fragmentOwner: owner,
      } as never,
    }),
    showBlockAction
      ? createElement(ProfileBlockAction, {
          key: 'block',
          nextBlocked: true,
          profile: {
            __id: targetId,
            __fragments: { ProfileBlockAction_profile: {} },
            __fragmentOwner: owner,
          } as never,
          surface: 'button',
          ...blockActionOptions,
        })
      : null,
  ];
  const tree = createElement(
    ReactRelay.RelayEnvironmentProvider,

    { environment, key: selectedProfileId, children },
  );
  await act(async () => {
    if (renderer) {
      renderer.update(tree);
    } else {
      renderer = create(tree, { createNodeMock: () => control });
    }
  });
  renderer!.root
    .findAll((node) => (node.type as unknown) === 'Button')
    .forEach((node) => {
      const controlRef = node.props.controlRef as
        | { current: typeof control | null }
        | ((value: typeof control) => void)
        | undefined;
      if (typeof controlRef === 'function') {
        controlRef(control);
      } else if (controlRef) {
        controlRef.current = control;
      }
    });
}
function button() {
  return renderer!.root.find((node) => (node.type as unknown) === 'Button');
}
function modal() {
  return renderer!.root.find((node) => (node.type as unknown) === 'ModalSheet');
}
function confirmation() {
  return renderer!.root.find((node) => (node.type as unknown) === 'ConfirmationContent');
}
async function confirm() {
  await act(async () => button().props.onPress());
  await act(async () => confirmation().props.onConfirm());
}
async function respond(index: number, response: GraphQLResponse) {
  await act(async () => {
    requests[index]!.sink.next(response);
    requests[index]!.sink.complete();
  });
}

function seedTimelineQueries(environment: Environment, ownerId = selectedProfileId) {
  const homeOperation = createOperationDescriptor(homeQuery, {});
  const localOperation = createOperationDescriptor(localQuery, {});
  const profile = {
    id: ownerId,
    relativeHandle: '@owner',
    private: { defaultPostVisibility: 'PUBLIC' },
    displayName: 'Owner',
    handle: 'owner',
    avatar: null,
  };
  const data = {
    currentSession: { id: `session-${ownerId}`, selectedProfile: profile },
    me: { id: 'account', name: 'Owner', profiles: [{ id: ownerId }] },
    homeTimeline: { edges: [], pageInfo: { endCursor: null, hasNextPage: false } },
    localTimeline: { edges: [], pageInfo: { endCursor: null, hasNextPage: false } },
  };
  environment.commitPayload(homeOperation, data);
  environment.commitPayload(localOperation, data);
  return { data, homeOperation, localOperation };
}

function followPayload(
  resultType: 'ProfileFollow' | 'ProfileFollowRequest',
  ownerId = selectedProfileId,
) {
  const relationId = resultType === 'ProfileFollow' ? 'follow-a' : 'request-a';
  return {
    followProfile: {
      result: { __typename: resultType, id: relationId },
      followerProfile: { id: ownerId, followingCount: resultType === 'ProfileFollow' ? 1 : 0 },
      followeeProfile: {
        displayName: '대상',
        followPolicy: resultType === 'ProfileFollowRequest' ? 'APPROVAL_REQUIRED' : 'OPEN',
        followersCount: resultType === 'ProfileFollow' ? 1 : 0,
        handle: 'target',
        id: targetId,
        relativeHandle: '@target',
        viewerState: {
          isSelf: false,
          follow:
            resultType === 'ProfileFollow'
              ? { id: relationId, follower: { id: ownerId, followingCount: 1 } }
              : null,
          followRequest: resultType === 'ProfileFollowRequest' ? { id: relationId } : null,
          profileBlock: null,
        },
      },
    },
  };
}

function unfollowPayload(ownerId = selectedProfileId, profileFollowId: string | null = 'follow-a') {
  return {
    unfollowProfile: {
      profileFollowId,
      followerProfile: { id: ownerId, followingCount: 0 },
      followeeProfile: {
        displayName: '대상',
        followPolicy: 'OPEN',
        followersCount: 0,
        handle: 'target',
        id: targetId,
        relativeHandle: '@target',
        viewerState: {
          follow: null,
          followRequest: null,
          isSelf: false,
          profileBlock: null,
        },
      },
    },
  };
}

function partialFollowPayload(resultType: 'ProfileFollow' | 'ProfileFollowRequest') {
  const { followProfile } = followPayload(resultType);
  return {
    followProfile: {
      ...followProfile,
      followeeProfile: { ...followProfile.followeeProfile, viewerState: null },
    },
  };
}

function partialUnfollowPayload(profileFollowId: string | null = 'follow-a') {
  const { unfollowProfile } = unfollowPayload(selectedProfileId, profileFollowId);
  return {
    unfollowProfile: {
      ...unfollowProfile,
      followeeProfile: { ...unfollowProfile.followeeProfile, viewerState: null },
    },
  };
}

function setFollowing(environment: Environment) {
  environment.commitUpdate((store) => {
    const follower = store.get(selectedProfileId) ?? store.create(selectedProfileId, 'Profile');
    follower.setValue(selectedProfileId, 'id');
    follower.setValue(1, 'followingCount');
    const follow = store.create('follow-a', 'ProfileFollow');
    follow.setLinkedRecord(follower, 'follower');
    store.get(stateId)?.setLinkedRecord(follow, 'follow');
  });
}

test('follow/unfollow 성공은 loaded Home을 stale로 만들고 즉시 재요청하지 않는다', async () => {
  const environment = createEnvironment();
  const { data, homeOperation, localOperation } = seedTimelineQueries(environment);
  assert.equal(environment.check(homeOperation).status, 'available');
  assert.equal(environment.check(localOperation).status, 'available');
  clearProfileBlock(environment);
  await render(environment);

  await act(async () => button().props.onPress());
  assert.equal(environment.check(homeOperation).status, 'available');
  assert.equal(requests[0]!.name, 'FollowButtonFollowProfileMutation');
  await respond(0, { data: followPayload('ProfileFollow') });
  assert.equal(button().props.children, '팔로잉');
  assert.equal(environment.check(homeOperation).status, 'stale');
  assert.equal(environment.check(localOperation).status, 'available');
  assert.equal(requests.length, 1, 'follow must not query Home immediately');

  const reentry = environment.execute({ operation: homeOperation }).subscribe({
    error: (error: unknown) => {
      throw error;
    },
  });
  assert.equal(requests[1]!.name, 'HomePageQuery');
  await respond(1, { data });
  reentry.unsubscribe();
  assert.equal(environment.check(homeOperation).status, 'available');

  await act(async () => button().props.onPress());
  assert.equal(environment.check(homeOperation).status, 'available');
  assert.equal(requests[2]!.name, 'FollowButtonUnfollowProfileMutation');
  await respond(2, { data: unfollowPayload() });
  assert.equal(environment.check(homeOperation).status, 'stale');
  assert.equal(environment.check(localOperation).status, 'available');
  assert.equal(requests.length, 3, 'unfollow must not query Home immediately');
  assert.deepEqual(analyticsEvents.at(-1), ['follow_removed', { result: 'unfollow' }]);
});

test('실제 follow request 생성과 취소는 loaded Home을 stale로 만들지 않는다', async () => {
  const environment = createEnvironment();
  const { homeOperation, localOperation } = seedTimelineQueries(environment);
  clearProfileBlock(environment);
  environment.commitUpdate((store) =>
    store.get(targetId)?.setValue('APPROVAL_REQUIRED', 'followPolicy'),
  );
  await render(environment);

  await act(async () => button().props.onPress());
  await respond(0, { data: followPayload('ProfileFollowRequest') });
  assert.equal(button().props.children, '요청됨');
  assert.equal(environment.check(homeOperation).status, 'available');
  assert.equal(environment.check(localOperation).status, 'available');

  await act(async () => button().props.onPress());
  assert.equal(requests[1]!.name, 'FollowButtonCancelProfileFollowRequestMutation');
  await respond(1, {
    data: { cancelProfileFollowRequest: { profileFollowRequestId: 'request-a' } },
  });
  assert.equal(button().props.children, '팔로우');
  assert.equal(environment.check(homeOperation).status, 'available');
  assert.equal(environment.check(localOperation).status, 'available');
  assert.deepEqual(analyticsEvents.at(-1), ['follow_removed', { result: 'request_cancelled' }]);
});

test('승인제 follow 낙관 상태는 id 있는 request를 쓰고 취소 요청을 보내지 않는다', async () => {
  const environment = createEnvironment();
  clearProfileBlock(environment);
  environment.commitUpdate((store) =>
    store.get(targetId)?.setValue('APPROVAL_REQUIRED', 'followPolicy'),
  );
  await render(environment);

  await act(async () => button().props.onPress());
  assert.equal(button().props.children, '요청됨');
  await act(async () => button().props.onPress());
  assert.deepEqual(
    requests.map((request) => request.name),
    ['FollowButtonFollowProfileMutation'],
  );
  assert.deepEqual(fieldEvents, []);
});

test('낙관 요청 id(client:)는 두 번째 버튼과 remount된 버튼에서 취소되지 않고 실제 id로 바뀐 뒤 취소된다', async () => {
  const environment = createEnvironment();
  clearProfileBlock(environment);
  environment.commitUpdate((store) =>
    store.get(targetId)?.setValue('APPROVAL_REQUIRED', 'followPolicy'),
  );
  await render(environment);
  await act(async () => button().props.onPress());

  const owner = createOperationDescriptor(followMutation, { id: targetId }).request;
  const profile = {
    __id: targetId,
    __fragments: { FollowButton_profile: {} },
    __fragmentOwner: owner,
  } as never;
  const mount = (keys: string[]) =>
    renderer!.update(
      createElement(ReactRelay.RelayEnvironmentProvider, {
        environment,
        key: selectedProfileId,
        children: keys.map((key) => createElement(FollowButton, { key, profile })),
      }),
    );
  const buttons = () => renderer!.root.findAll((node) => (node.type as unknown) === 'Button');
  for (const keys of [['follow', 'second'], ['remounted']]) {
    await act(async () => mount(keys));
    await act(async () => buttons().at(-1)!.props.onPress());
    assert.equal(requests.length, 1);
  }

  await respond(0, { data: followPayload('ProfileFollowRequest') });
  await act(async () => buttons().at(-1)!.props.onPress());
  assert.equal(requests[1]!.name, 'FollowButtonCancelProfileFollowRequestMutation');
});

test('network 실패 follow는 Home을 보존하고 부분 성공 unfollow는 Home을 stale로 만든다', async () => {
  const environment = createEnvironment();
  const { homeOperation, localOperation } = seedTimelineQueries(environment);
  clearProfileBlock(environment);
  await render(environment);

  await act(async () => button().props.onPress());
  await act(async () => requests[0]!.sink.error(new Error('offline')));
  assert.equal(environment.check(homeOperation).status, 'available');
  assert.equal(environment.check(localOperation).status, 'available');

  await act(async () => setFollowing(environment));
  await act(async () => button().props.onPress());
  await respond(1, {
    data: partialUnfollowPayload(),
    errors: [
      {
        message: 'viewer follow state unavailable',
        path: ['unfollowProfile', 'followeeProfile', 'viewerState'],
      },
    ],
  });
  assert.equal(environment.check(homeOperation).status, 'stale');
  assert.equal(environment.check(localOperation).status, 'available');
  assert.equal(toasts.length, 2);
});

test('부분 성공 established follow는 Home을 stale로 만들고 실패 UI를 유지한다', async () => {
  const environment = createEnvironment();
  const { homeOperation, localOperation } = seedTimelineQueries(environment);
  clearProfileBlock(environment);
  await render(environment);

  await act(async () => button().props.onPress());
  await respond(0, {
    data: partialFollowPayload('ProfileFollow'),
    errors: [
      {
        message: 'viewer follow state unavailable',
        path: ['followProfile', 'followeeProfile', 'viewerState'],
      },
    ],
  });

  assert.equal(environment.check(homeOperation).status, 'stale');
  assert.equal(environment.check(localOperation).status, 'available');
  assert.equal(toasts.length, 1);
  assert.equal(analyticsEvents.length, 0);
});

test('부분 성공 follow request는 Home을 fresh로 유지한다', async () => {
  const environment = createEnvironment();
  const { homeOperation, localOperation } = seedTimelineQueries(environment);
  clearProfileBlock(environment);
  environment.commitUpdate((store) =>
    store.get(targetId)?.setValue('APPROVAL_REQUIRED', 'followPolicy'),
  );
  await render(environment);

  await act(async () => button().props.onPress());
  await respond(0, {
    data: partialFollowPayload('ProfileFollowRequest'),
    errors: [
      {
        message: 'viewer follow state unavailable',
        path: ['followProfile', 'followeeProfile', 'viewerState'],
      },
    ],
  });

  assert.equal(environment.check(homeOperation).status, 'available');
  assert.equal(environment.check(localOperation).status, 'available');
  assert.equal(toasts.length, 1);
  assert.equal(analyticsEvents.length, 0);
});

test('unfollow 성공 no-op의 null removal ID도 loaded Home을 stale로 만든다', async () => {
  const environment = createEnvironment();
  const { homeOperation, localOperation } = seedTimelineQueries(environment);
  clearProfileBlock(environment);
  await act(async () => setFollowing(environment));
  await render(environment);

  await act(async () => button().props.onPress());
  assert.equal(environment.check(homeOperation).status, 'available');
  await respond(0, { data: unfollowPayload(selectedProfileId, null) });

  assert.equal(environment.check(homeOperation).status, 'stale');
  assert.equal(environment.check(localOperation).status, 'available');
  assert.equal(toasts.length, 0);
  assert.equal(analyticsEvents.length, 0);
});

test('partial unfollow projection error without removal ID keeps Home fresh', async () => {
  const environment = createEnvironment();
  const { homeOperation, localOperation } = seedTimelineQueries(environment);
  clearProfileBlock(environment);
  await act(async () => setFollowing(environment));
  await render(environment);

  await act(async () => button().props.onPress());
  await respond(0, {
    data: partialUnfollowPayload(null),
    errors: [
      {
        message: 'viewer follow state unavailable',
        path: ['unfollowProfile', 'followeeProfile', 'viewerState'],
      },
    ],
  });

  assert.equal(environment.check(homeOperation).status, 'available');
  assert.equal(environment.check(localOperation).status, 'available');
  assert.equal(toasts.length, 1);
});

test('Home이 로드되지 않았어도 follow 성공 callback은 안전하다', async () => {
  const environment = createEnvironment();
  clearProfileBlock(environment);
  await render(environment);

  await act(async () => button().props.onPress());
  await respond(0, { data: followPayload('ProfileFollow') });
  assert.equal(button().props.children, '팔로잉');
  assert.equal(
    environment
      .getStore()
      .getSource()
      .get(ConnectionHandler.getConnectionID(ROOT_ID, 'PostList_homeTimeline')),
    undefined,
  );
  assert.equal(requests.length, 1);
});

test('늦은 actor A follow callback은 B의 Home Store를 stale로 만들지 않는다', async () => {
  const actorA = createEnvironment();
  const { homeOperation: homeA } = seedTimelineQueries(actorA, 'owner-a');
  clearProfileBlock(actorA);
  await render(actorA);
  await act(async () => button().props.onPress());

  selectedProfileId = 'owner-b';
  const actorB = createEnvironment();
  const { homeOperation: homeB } = seedTimelineQueries(actorB, 'owner-b');
  clearProfileBlock(actorB);
  await render(actorB);
  const before = actorB.getStore().getSource().toJSON();
  assert.equal(actorB.check(homeB).status, 'available');

  await respond(0, { data: followPayload('ProfileFollow', 'owner-a') });
  assert.equal(actorA.check(homeA).status, 'stale');
  assert.equal(actorB.check(homeB).status, 'available');
  assert.deepEqual(actorB.getStore().getSource().toJSON(), before);
});

test('실제 FollowButton·Relay는 pending 중 중복과 닫기를 막고 실패 후 같은 관계를 재시도한다', async () => {
  const environment = createEnvironment();
  const store = environment.getStore();
  await render(environment);
  assert.equal(button().props.children, '차단 해제');
  await confirm();
  await act(async () => {
    confirmation().props.onConfirm();
    modal().props.onClose();
  });
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0]!.variables, { connections: [], id: blockId });
  assert.equal(confirmation().props.pending, true);
  assert.equal(modal().props.visible, true);
  assert.equal(modal().props.dismissDisabled, true);
  await act(async () => requests[0]!.sink.error(new Error('offline')));
  assert.equal(button().props.children, '차단 해제');
  assert.equal(modal().props.visible, false);
  assert.deepEqual(toasts, ['차단을 해제하지 못했어요. 다시 시도해 주세요.']);
  await act(async () => modal().props.onDismiss());
  assert.equal(focusCount, 1);
  assert.ok(store.getSource().get(blockId));
  await confirm();
  await respond(1, { data: unblockPayload(blockId) });
  assert.equal(button().props.children, '팔로우');
  assert.equal(environment.getStore(), store);
  assert.ok(store.getSource().get(blockId));
  assert.equal(store.getSource().get(stateId)?.profileBlock, null);
  assert.equal(store.getSource().get('unrelated')?.displayName, '보존');
  assert.deepEqual(toasts, ['차단을 해제하지 못했어요. 다시 시도해 주세요.', '차단을 해제했어요']);
});

test('실제 FollowButton의 늦은 A 응답은 B의 action·Store를 바꾸지 않는다', async () => {
  const actorA = createEnvironment();
  await render(actorA);
  await confirm();
  selectedProfileId = 'owner-b';
  const actorB = createEnvironment();
  await render(actorB);
  assert.equal(button().props.disabled, false);
  assert.equal(modal().props.visible, false);
  const before = actorB.getStore().getSource().toJSON();
  await respond(0, { data: unblockPayload(blockId) });
  assert.equal(button().props.children, '차단 해제');
  assert.equal(button().props.disabled, false);
  assert.deepEqual(actorB.getStore().getSource().toJSON(), before);
});

test('FollowButton은 identity만 있는 비활성 Profile에서 관계 action을 숨긴다', async () => {
  const restrictedProfile = createEnvironment();
  restrictedProfile.commitUpdate((store) => {
    const target = store.get(targetId);
    assert.ok(target);
    target.setValue(null, 'displayName');
    target.setValue(null, 'followPolicy');
    target.setValue(null, 'followersCount');
    target.setValue(null, 'viewerState');
  });
  await render(restrictedProfile);
  assert.equal(renderer!.root.findAll((node) => (node.type as unknown) === 'Button').length, 0);
});

for (const [label, errors] of [
  ['성공', undefined],
  ['부분 오류가 있는 성공', [{ message: 'projection warning' }]],
] as const) {
  test(`Block ${label} 결과로 실제 FollowButton과 차단 action을 전환하고 한 번 기록한다`, async () => {
    const environment = createEnvironment();
    clearProfileBlock(environment);
    await render(environment, true, {
      buttonLabel: '차단하기',
    });
    const action = () =>
      renderer!.root.findAllByType(ProfileBlockAction).find((node) => node.props.nextBlocked)!;
    const actionControl = (type: string) =>
      action().find((node) => (node.type as unknown) === type);
    const labels = () =>
      renderer!.root
        .findAll((node) => (node.type as unknown) === 'Button')
        .map((node) => node.props.children);
    const startBlock = async () => {
      assert.equal(actionControl('Button').props.children, '차단하기');
      await act(async () => actionControl('Button').props.onPress());
      assert.equal(actionControl('ConfirmationContent').props.confirmLabel, '차단하기');
      await act(async () => actionControl('ConfirmationContent').props.onConfirm());
    };
    const payload = {
      blockProfile: {
        success: true,
        profileBlock: {
          id: blockId,
          targetProfile: {
            displayName: '대상',
            followPolicy: 'OPEN',
            followersCount: 0,
            handle: 'target',
            id: targetId,
            relativeHandle: '@target',
            viewerState: {
              follow: null,
              followRequest: null,
              isSelf: false,
              profileBlock: {
                id: blockId,
                targetProfile: {
                  displayName: '대상',
                  id: targetId,
                  relativeHandle: '@target',
                },
              },
            },
          },
        },
      },
    };
    await startBlock();
    await respond(0, { data: payload, ...(errors ? { errors: [...errors] } : {}) });
    assert.deepEqual(labels(), ['차단 해제', '차단하기']);
    assert.equal(environment.getStore().getSource().get(stateId)?.profileBlock?.__ref, blockId);
    assert.deepEqual(toasts, ['프로필을 차단했어요']);
    assert.deepEqual(analyticsEvents, [['profile_blocked', {}]]);
    await act(async () => actionControl('ModalSheet').props.onDismiss());
  });
}

test('차단 해제 성공은 profile_unblocked를 한 번 기록한다', async () => {
  const environment = createEnvironment();
  await render(environment);

  await confirm();
  await respond(0, { data: unblockPayload(blockId) });

  assert.deepEqual(analyticsEvents, [['profile_unblocked', {}]]);
});

for (const [name, response] of [
  ['payload 누락', { data: { blockProfile: null } }],
  ['success false', { data: { blockProfile: { profileBlock: null, success: false } } }],
  ['profileBlock 누락', { data: { blockProfile: { profileBlock: null, success: true } } }],
] as const) {
  test(`Block ${name} 응답은 기존 normalized 관계를 보존하고 실패로 끝낸다`, async () => {
    const environment = createEnvironment();
    clearProfileBlock(environment);
    const before = relationshipState(environment);
    await render(environment, true);
    const action = renderer!.root
      .findAllByType(ProfileBlockAction)
      .find((node) => node.props.nextBlocked)!;
    const control = (type: string) => action.find((node) => (node.type as unknown) === type);

    assert.equal(control('Button').props.children, '차단');
    await act(async () => control('Button').props.onPress());
    await act(async () => control('ConfirmationContent').props.onConfirm());
    await respond(0, response);

    assert.deepEqual(relationshipState(environment), before);
    assert.equal(control('ModalSheet').props.visible, false);
    assert.deepEqual(toasts, ['프로필을 차단하지 못했어요. 다시 시도해 주세요.']);
    assert.deepEqual(analyticsEvents, []);
    await act(async () => control('ModalSheet').props.onDismiss());
  });
}

for (const [name, response] of [
  ['payload 누락', { data: { unblockProfile: null } }],
  [
    'success false',
    { data: { unblockProfile: { profileBlockId: blockId, success: false, targetProfile: null } } },
  ],
  [
    '다른 relation id',
    {
      data: {
        unblockProfile: {
          profileBlockId: 'block-b',
          success: true,
          targetProfile: null,
        },
      },
    },
  ],
] as const) {
  test(`Unblock ${name} 응답은 기존 normalized 관계를 보존하고 실패로 끝낸다`, async () => {
    const environment = createEnvironment();
    const before = relationshipState(environment);
    await render(environment);

    await confirm();
    await respond(0, response);

    assert.deepEqual(relationshipState(environment), before);
    assert.equal(button().props.children, '차단 해제');
    assert.equal(modal().props.visible, false);
    assert.deepEqual(toasts, ['차단을 해제하지 못했어요. 다시 시도해 주세요.']);
    assert.deepEqual(analyticsEvents, []);
    await act(async () => modal().props.onDismiss());
  });
}

function clearProfileBlock(environment: Environment) {
  environment.commitUpdate((store) => {
    store.get(stateId)?.setValue(null, 'profileBlock');
    store
      .get(
        ConnectionHandler.getConnectionID(
          selectedProfileId,
          'SettingsBlockedProfiles_profileBlocks',
        ),
      )
      ?.setLinkedRecords([], 'edges');
  });
}

function relationshipState(environment: Environment) {
  const source = environment.getStore().getSource();
  return {
    block: source.get(blockId),
    connection: source.get(
      ConnectionHandler.getConnectionID(selectedProfileId, 'SettingsBlockedProfiles_profileBlocks'),
    ),
    state: source.get(stateId),
    target: source.get(targetId),
    unrelated: source.get('unrelated'),
  };
}

function unblockPayload(profileBlockId: string) {
  return {
    unblockProfile: {
      profileBlockId,
      success: true,
      targetProfile: {
        displayName: '대상',
        followPolicy: 'OPEN',
        followersCount: 0,
        handle: 'target',
        id: targetId,
        relativeHandle: '@target',
        viewerState: {
          follow: null,
          followRequest: null,
          isSelf: false,
          profileBlock: null,
        },
      },
    },
  };
}

test('actor A의 늦은 Follow 응답은 actor B의 action과 Store를 변경하지 않는다', async () => {
  const actorA = createEnvironment();
  clearProfileBlock(actorA);
  await render(actorA);
  assert.equal(button().props.children, '팔로우');
  await act(async () => button().props.onPress());
  assert.equal(requests[0]?.name, 'FollowButtonFollowProfileMutation');

  selectedProfileId = 'owner-b';
  const actorB = createEnvironment();
  clearProfileBlock(actorB);
  await render(actorB);
  assert.equal(button().props.children, '팔로우');
  await act(async () => button().props.onPress());
  assert.equal(requests.length, 2);
  assert.equal(button().props.disabled, true);
  const actorBBeforeACompletes = structuredClone(actorB.getStore().getSource().toJSON());

  const response = (actorId: string): GraphQLResponse => ({
    data: {
      followProfile: {
        result: { __typename: 'ProfileFollow', id: `follow-${actorId}` },
        followerProfile: { id: actorId, followingCount: 1 },
        followeeProfile: {
          displayName: '대상',
          followPolicy: 'OPEN',
          followersCount: 1,
          handle: 'target',
          id: targetId,
          relativeHandle: '@target',
          viewerState: {
            follow: {
              id: `follow-${actorId}`,
              follower: { id: actorId, followingCount: 1 },
            },
            followRequest: null,
            isSelf: false,
            profileBlock: null,
          },
        },
      },
    },
  });

  await respond(0, response('owner-a'));
  assert.equal(button().props.children, '팔로잉');
  assert.equal(button().props.disabled, true, 'actor B still owns its pending mutation');
  assert.deepEqual(actorB.getStore().getSource().toJSON(), actorBBeforeACompletes);

  await respond(1, response('owner-b'));
  assert.equal(button().props.children, '팔로잉');
  assert.equal(button().props.disabled, false);
  assert.equal(actorB.getStore().getSource().get('owner-b')?.followingCount, 1);
  assert.deepEqual(toasts, []);
});
