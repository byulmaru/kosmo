import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { Component, createElement, Suspense, useState } from 'react';
import * as ReactRelay from 'react-relay';
import { act, create } from 'react-test-renderer';
import { Environment, Network, Observable, RecordSource, Store } from 'relay-runtime';
import type { ComponentType, ReactNode, Ref } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { GraphQLResponse } from 'relay-runtime';
import type { ProfileRouteFrame as ProfileRouteFrameExport } from './ProfileRouteFrame';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Request = {
  name: string;
  sink: {
    next(response: GraphQLResponse): void;
    error(error: Error): void;
    complete(): void;
  };
};

const require = createRequire(import.meta.url);
const requests: Request[] = [];
const generation = { current: 0 };
let renderer: ReactTestRenderer | null = null;
let ProfileRouteFrame: typeof ProfileRouteFrameExport;
let ProfileLayout: ComponentType;

// The navigator stand-in must keep one instance while the leaf query suspends or fails.
let slotChild: ReactNode = null;
let slotMounts = 0;

function SlotStandIn() {
  const [mountId] = useState(() => ++slotMounts);
  return createElement('Slot', { mountId }, slotChild);
}

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

mockModule('react-relay', {
  ...ReactRelay,
  graphql: (parts: TemplateStringsArray) => {
    const name = parts.join('').match(/(?:query|fragment|mutation) (\w+)/)?.[1];
    assert.ok(name);
    return require(`./__generated__/${name}.graphql.ts`).default;
  },
});
mockModule(new URL('../shell/MobileWebRouteMenu.tsx', import.meta.url), {
  MobileWebRouteMenu: () => null,
});
mockModule('expo-router', {
  Slot: SlotStandIn,
  Stack: () => null,
  useGlobalSearchParams: () => ({ profileHandle: '@target' }),
  useCurrentRouteInfo: () => ({ params: { profileHandle: '@target' }, pathname: '/@target' }),
  usePathname: () => '/@target',
  useRouter: () => ({ back: () => undefined, replace: () => undefined }),
});
mockModule('lucide-react-native', {
  ArrowLeft: 'ArrowLeft',
  Ban: 'Ban',
  ChevronLeftIcon: 'ChevronLeftIcon',
});
mockModule(require.resolve('lucide-react-native'), {
  ArrowLeft: 'ArrowLeft',
  Ban: 'Ban',
  ChevronLeftIcon: 'ChevronLeftIcon',
});
mockModule('react-native', {
  Platform: { OS: 'web' },
  StyleSheet: { create: <T>(styles: T) => styles },
  useWindowDimensions: () => ({ height: 800, width: 1_280 }),
  View: 'View',
});
mockModule(new URL('../content-report/ContentReportContext.tsx', import.meta.url), {
  getContentReportBlockProfile: () => undefined,
  useContentReportMenuItem: () => ({
    key: 'report-profile',
    label: '신고',
    onSelect: () => undefined,
    tone: 'danger',
  }),
});
mockModule(new URL('../PageHeader.tsx', import.meta.url), {
  PageHeader: (props: object) => createElement('PageHeader', props),
});
mockModule(new URL('./ProfileConnectionList.tsx', import.meta.url), {
  ProfileConnectionListState: (props: object) => createElement('ProfileConnectionListState', props),
});
mockModule(new URL('./ProfileHero.tsx', import.meta.url), {
  ProfileHero: ({ action, ...props }: { action?: ReactNode }) =>
    createElement('ProfileHero', props, action),
});
mockModule(new URL('./ProfileRouteShell.tsx', import.meta.url), {
  ProfileRouteContainer: ({ children }: { children?: ReactNode }) => children,
  ProfileRouteProvider: ({ children }: { children?: ReactNode }) => children,
});

// Stand-in error boundary: the real RouteBoundary catches query errors, so the test must too.
class ErrorCatcher extends Component<
  { children?: ReactNode; error?: (retry: () => void) => ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed && this.props.error) {
      return this.props.error(() => undefined);
    }
    return this.props.children;
  }
}

mockModule(new URL('../RouteBoundary.tsx', import.meta.url), {
  RouteBoundary: ({
    children,
    error,
    loading,
  }: {
    children?: ReactNode;
    error?: (retry: () => void) => ReactNode;
    loading?: ReactNode;
  }) =>
    createElement(
      ErrorCatcher,
      { error },
      createElement(Suspense, { fallback: loading }, children),
    ),
  useRouteBoundary: () => ({ fetchKey: 0 }),
});
mockModule(new URL('../shell/NavigationLink.tsx', import.meta.url), {
  NavigationLink: ({ children }: { children?: ReactNode }) => children,
});
mockModule(new URL('../ui/Button.tsx', import.meta.url), {
  Button: ({
    children,
    controlRef,
    ...props
  }: {
    children?: ReactNode;
    controlRef?: Ref<unknown>;
  }) => {
    if (typeof controlRef === 'function') {
      controlRef({ focus: () => undefined });
    } else if (controlRef && typeof controlRef === 'object' && 'current' in controlRef) {
      controlRef.current = { focus: () => undefined };
    }
    return createElement('Button', props, children);
  },
});
mockModule(new URL('../ui/ConfirmationContent.tsx', import.meta.url), {
  ConfirmationContent: (props: object) => createElement('ConfirmationContent', props),
});
mockModule(new URL('../ui/IconButton.tsx', import.meta.url), {
  IconButton: ({ children, ...props }: { children?: ReactNode }) =>
    createElement('IconButton', props, children),
});
mockModule(new URL('../ui/ModalSheet.tsx', import.meta.url), {
  ModalSheet: ({ children, ...props }: { children?: ReactNode }) =>
    createElement('ModalSheet', props, children),
});
mockModule(new URL('../ui/StateView.tsx', import.meta.url), {
  StateView: (props: object) => createElement('StateView', props),
});
mockModule(new URL('../ui/Tabs.tsx', import.meta.url), {
  Tab: (props: object) => createElement('Tab', props),
  TabList: ({ children, ...props }: { children?: ReactNode }) =>
    createElement('TabList', props, children),
});
mockModule(new URL('../ui/ToastProvider.tsx', import.meta.url), {
  useToast: () => ({ showToast: () => undefined }),
});
mockModule(new URL('../../analytics/client.ts', import.meta.url), {
  trackAnalytics: () => undefined,
});
mockModule(new URL('../../relay/RelayEnvironmentBoundary.tsx', import.meta.url), {
  useRelayEnvironmentGeneration: () => generation,
});
mockModule(new URL('../../session/SessionProvider.tsx', import.meta.url), {
  useSession: () => ({ selectedProfileId: 'owner', sessionId: 'session' }),
});
mockModule(new URL('../../theme/ThemeProvider.tsx', import.meta.url), {
  useTheme: () => ({ foregroundPrimary: '#111111' }),
});

before(async () => {
  ({ ProfileRouteFrame } = await import('./ProfileRouteFrame'));
  ({ default: ProfileLayout } = await import('../../app/(tabs)/(profile)/[profileHandle]/_layout'));
});

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));

afterEach(async () => {
  await act(async () => renderer?.unmount());
  await act(async () => mock.timers.tick(300_001));
  mock.timers.reset();
  renderer = null;
  requests.length = 0;
  slotChild = null;
  slotMounts = 0;
});

function createEnvironment() {
  return new Environment({
    network: Network.create((operation) =>
      Observable.create<GraphQLResponse>((sink) => {
        requests.push({ name: operation.name, sink });
      }),
    ),
    store: new Store(new RecordSource()),
  });
}

function leafFrame(children: ReactNode = null) {
  return createElement(ProfileRouteFrame, { children, handle: 'target', kind: 'profile' });
}

async function render(environment: Environment, children: ReactNode = null) {
  await act(async () => {
    renderer = create(
      createElement(ReactRelay.RelayEnvironmentProvider, {
        environment,
        children: leafFrame(children),
      }),
    );
  });
}

async function renderLayout(environment: Environment) {
  slotChild = leafFrame(createElement('LeafBody'));
  await act(async () => {
    renderer = create(
      createElement(ReactRelay.RelayEnvironmentProvider, {
        environment,
        children: createElement(ProfileLayout),
      }),
    );
  });
}

function all(type: string) {
  assert.ok(renderer);
  return renderer.root.findAll((node) => node.type === type);
}

function one(type: string): ReactTestInstance {
  const matches = all(type);
  assert.equal(matches.length, 1, `Expected one ${type}`);
  return matches[0]!;
}

function button(label: string) {
  const found = all('Button').find((node) => node.props.children === label);
  assert.ok(found, `Missing ${label} button`);
  return found;
}

function stateTitles() {
  return all('StateView').map((node) => node.props.title);
}

function latestRequest(name: string) {
  const request = requests.findLast((candidate) => candidate.name === name);
  assert.ok(request, `Missing ${name} request`);
  return request;
}

async function respond(request: Request, data: Record<string, unknown>) {
  await act(async () => {
    request.sink.next({ data });
    request.sink.complete();
  });
}

async function fail(request: Request) {
  await act(async () => {
    request.sink.error(new Error('network down'));
  });
}

function readBlockState(environment: Environment) {
  let blockedBy: unknown;
  let profileBlockId: string | null | undefined;
  environment.commitUpdate((store) => {
    const viewerState = store.get('profile-target')?.getLinkedRecord('viewerState');
    blockedBy = viewerState?.getValue('blockedBy');
    profileBlockId = viewerState?.getLinkedRecord('profileBlock')?.getDataID();
  });
  return { blockedBy, profileBlockId };
}

const blockedProfile = (profileBlock: object | null, blockedBy = false) => ({
  __typename: 'Profile',
  id: 'profile-target',
  displayName: 'Target',
  handle: 'target',
  relativeHandle: '@target',
  followPolicy: 'PUBLIC',
  followersCount: 0,
  followingCount: 0,
  bio: null,
  tags: [],
  avatar: null,
  header: null,
  instance: { kind: 'LOCAL' },
  viewerState: {
    blockedBy,
    isSelf: false,
    membership: { id: 'membership-owner-target', role: 'MEMBER' },
    follow: null,
    followRequest: null,
    profileMute: null,
    profileBlock,
  },
});

describe('Profile route with real Relay', () => {
  it('mutual block 해제 뒤 normalized Profile의 own block이 사라지면 관계 action을 숨긴다', async () => {
    const environment = createEnvironment();
    await render(environment);
    await respond(latestRequest('ProfileLayoutQuery'), {
      profileByHandle: blockedProfile(
        {
          __typename: 'ProfileBlock',
          id: 'block-1',
          targetProfile: {
            __typename: 'Profile',
            id: 'profile-target',
            displayName: 'Target',
            relativeHandle: '@target',
          },
        },
        true,
      ),
    });
    assert.deepEqual(readBlockState(environment), {
      blockedBy: true,
      profileBlockId: 'block-1',
    });

    await act(async () => button('차단 해제').props.onPress());
    await act(async () => one('ConfirmationContent').props.onConfirm());
    await respond(latestRequest('ProfileBlockActionUnblockMutation'), {
      unblockProfile: {
        success: true,
        profileBlockId: 'block-1',
        targetProfile: blockedProfile(null, true),
      },
    });

    assert.deepEqual(readBlockState(environment), {
      blockedBy: true,
      profileBlockId: undefined,
    });
    assert.deepEqual(
      all('Button').map((node) => node.props.children),
      [],
    );
  });
});

describe('Profile route frame states', () => {
  it('loading 중에는 children 대신 frame의 loading hero를 보여준다', async () => {
    await render(createEnvironment(), createElement('LeafBody'));

    assert.equal(one('ProfileHero').props.loading, true);
    assert.equal(all('LeafBody').length, 0);
  });

  it('query 실패 시 children 대신 frame의 error 상태를 보여준다', async () => {
    const environment = createEnvironment();
    await render(environment, createElement('LeafBody'));
    await fail(latestRequest('ProfileLayoutQuery'));

    assert.deepEqual(stateTitles(), ['프로필을 불러오지 못했어요']);
    assert.equal(all('LeafBody').length, 0);
  });

  it('프로필이 없으면 children 대신 missing 상태를 보여준다', async () => {
    const environment = createEnvironment();
    await render(environment, createElement('LeafBody'));
    await respond(latestRequest('ProfileLayoutQuery'), { profileByHandle: null });

    assert.deepEqual(stateTitles(), ['프로필을 찾을 수 없어요']);
    assert.equal(all('LeafBody').length, 0);
  });

  it('차단된 프로필이면 children 대신 blocked 상태를 보여준다', async () => {
    const environment = createEnvironment();
    await render(environment, createElement('LeafBody'));
    await respond(latestRequest('ProfileLayoutQuery'), {
      profileByHandle: blockedProfile(null, true),
    });

    assert.deepEqual(stateTitles(), ['이 프로필을 볼 수 없습니다']);
    assert.equal(all('LeafBody').length, 0);
  });

  it('정상 응답이면 children을 렌더한다', async () => {
    const environment = createEnvironment();
    await render(environment, createElement('LeafBody'));
    await respond(latestRequest('ProfileLayoutQuery'), {
      profileByHandle: blockedProfile(null),
    });

    assert.equal(all('LeafBody').length, 1);
    assert.deepEqual(stateTitles(), []);
  });
});

describe('Profile layout keeps the navigator mounted', () => {
  it('leaf query가 suspend되는 동안 navigator 인스턴스를 유지한다', async () => {
    await renderLayout(createEnvironment());

    assert.equal(slotMounts, 1);
    assert.equal(one('Slot').props.mountId, 1);
    assert.equal(one('ProfileHero').props.loading, true);
  });

  it('leaf query가 실패해도 같은 navigator 인스턴스를 유지하고 error 상태는 frame 안에 둔다', async () => {
    await renderLayout(createEnvironment());
    await fail(latestRequest('ProfileLayoutQuery'));

    assert.equal(slotMounts, 1);
    assert.equal(one('Slot').props.mountId, 1);
    assert.deepEqual(stateTitles(), ['프로필을 불러오지 못했어요']);
  });
});
