import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, before, describe, it, mock } from 'node:test';
import { cloneElement, createElement } from 'react';
import * as ReactRelay from 'react-relay';
import { act, create } from 'react-test-renderer';
import {
  createOperationDescriptor,
  Environment,
  getRequest,
  Network,
  Observable,
  RecordSource,
  Store,
} from 'relay-runtime';
import { i18n } from '../../i18n';
import UniversalShellQueryArtifact from '../shell/__generated__/UniversalShellQuery.graphql';
import { ShellChromeProvider } from '../shell/ShellChromeContext';
import { getSettingsMenuSelection } from './settingsNavigation';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { GraphQLResponse } from 'relay-runtime';
import type { UniversalShellQuery$data } from '../shell/__generated__/UniversalShellQuery.graphql';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const require = createRequire(import.meta.url);
let platform: 'android' | 'ios' | 'web' = 'web';
let navigationPath = '/settings';
let openProfileSwitcherCalls = 0;

mock.module('react-relay', {
  exports: {
    ...ReactRelay,
    graphql: (parts: TemplateStringsArray) => {
      const name = parts.join('').match(/(?:fragment|query|mutation) (\w+)/)?.[1];
      assert.ok(name);
      const generatedPath =
        name === 'ProfileListItemRow_profile'
          ? `../profile/__generated__/${name}.graphql.ts`
          : `./__generated__/${name}.graphql.ts`;
      return require(generatedPath).default;
    },
  },
} as unknown as Parameters<typeof mock.module>[1]);

mock.module('expo-router', {
  exports: {
    Link: ({ children, href }: { children: ReactElement; href: string }) =>
      createElement('Link', { href }, cloneElement(children, { href } as never)),
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('react-native', {
  exports: {
    ActivityIndicator: 'ActivityIndicator',
    Animated: {
      View: 'AnimatedView',
      createAnimatedComponent: <P>(component: ComponentType<P>) => component,
    },
    Platform: {
      get OS() {
        return platform;
      },
    },
    Pressable: ({
      children,
      ...props
    }: {
      children?: ReactNode | ((state: { hovered: boolean; pressed: boolean }) => ReactNode);
      [key: string]: unknown;
    }) =>
      createElement(
        'Pressable',
        props,
        typeof children === 'function' ? children({ hovered: false, pressed: false }) : children,
      ),
    StyleSheet: {
      create: <T>(styles: T) => styles,
      flatten: (style: unknown) =>
        Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean)) : style,
    },
    Text: 'Text',
    View: 'View',
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module(new URL('../ui/useAnimatedColorTransition.ts', import.meta.url), {
  exports: {
    useAnimatedColorTransition: ({ color }: { color: string }) => color,
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module(require.resolve('lucide-react-native'), {
  exports: {
    ChevronDownIcon: 'ChevronDownIcon',
    ChevronRightIcon: 'ChevronRightIcon',
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module(new URL('../shell/NavigationLink.tsx', import.meta.url), {
  exports: {
    NavigationLink: ({
      children,
      href,
      onNavigate,
    }: {
      children: ReactElement<{
        onClick?: (event: unknown) => void;
        onPress?: (event: unknown) => void;
      }>;
      href: string;
      onNavigate?: () => void;
    }) => {
      const onActivate = (event: unknown) => {
        if (platform === 'web') {
          children.props.onClick?.(event);
        } else {
          children.props.onPress?.(event);
        }
        onNavigate?.();
        navigationPath = href;
      };

      return createElement(
        'NavigationLink',
        { href },
        cloneElement(
          children,
          platform === 'web'
            ? ({ href, onClick: onActivate } as never)
            : ({ href, onPress: onActivate } as never),
        ),
      );
    },
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module(new URL('../ui/Avatar.tsx', import.meta.url), {
  exports: {
    Avatar: (props: Record<string, unknown>) => createElement('Avatar', props),
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('@/theme/ThemeProvider', {
  exports: {
    useReducedMotion: () => false,
    useTheme: () => ({
      divider: '#eeeeee',
      focus: '#005fcc',
      selectedBorder: '#9a7800',
      selectedSurface: '#fff8dc',
      stateHover: '#f4f4f4',
      statePressed: '#e8e8e8',
      text: '#111111',
      textSecondary: '#666666',
      foregroundSecondary: 'foreground-secondary',
      foregroundPrimary: '#111111',
      borderDefault: '#dddddd',
    }),
  },
} as unknown as Parameters<typeof mock.module>[1]);
let SettingsNavigationList: ComponentType<{
  density?: 'default' | 'compact';
  pathname?: string;
  selected?:
    | 'profile'
    | 'notifications'
    | 'profile-migration'
    | 'mute-and-block'
    | 'theme'
    | 'natural-language-mute'
    | 'info'
    | 'account-deletion';
}>;
let renderer: ReactTestRenderer | null = null;
let environment: Environment | null = null;

let selectedProfile:
  | NonNullable<NonNullable<UniversalShellQuery$data['currentSession']>['selectedProfile']>
  | null
  | undefined = null;
let shellChromeAvailable = false;

before(async () => {
  ({ SettingsNavigationList } = await import('./SettingsNavigationList'));
});

afterEach(async () => {
  platform = 'web';
  navigationPath = '/settings';
  openProfileSwitcherCalls = 0;
  environment = null;
  selectedProfile = null;
  shellChromeAvailable = false;
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
});

describe('SettingsNavigationList', () => {
  it('활성 locale의 문구로 그룹과 row를 렌더링한다', async () => {
    await i18n.changeLanguage('en');
    try {
      await render();
      assert.ok(renderer);

      const text = textOf(renderer.root);
      assert.match(text, /Mutes and blocks/);
      assert.match(text, /Appearance/);
      assert.doesNotMatch(text, /[가-힣]/);
      assert.ok(
        renderer.root.findAll(
          (node) => node.props.accessibilityLabel === 'Open appearance settings, System',
        ).length > 0,
      );
    } finally {
      await i18n.changeLanguage('ko');
    }
  });

  it('그룹의 각 direct destination으로 이동하면 현재 route가 표시된다', async () => {
    await renderAtPath('/settings');

    assert.deepEqual(
      rendered('Text')
        .filter((node) => node.props.accessibilityRole === 'header')
        .map(textOf),
      ['프로필', '앱', '계정'],
    );
    const destinations = rendered('Pressable')
      .filter((node) =>
        typeof node.props.href === 'string' ? node.props.href.startsWith('/settings/') : false,
      )
      .map((node) => node.props.href);
    assert.deepEqual(destinations, [
      '/settings/profile',
      '/settings/notifications',
      '/settings/mute-and-block',
      '/settings/profile-migration',
      '/settings/natural-language-mute',
      '/settings/theme',
      '/settings/account-deletion',
      '/settings/info',
    ]);

    for (const href of destinations) {
      assert.equal(typeof href, 'string');
      const destination = rendered('Pressable').find((node) => node.props.href === href);
      assert.ok(destination, `Missing direct destination ${href}`);
      assert.equal(destination.props.accessibilityRole, 'link');

      const activate = platform === 'web' ? destination.props.onClick : destination.props.onPress;
      assert.equal(typeof activate, 'function');
      await act(async () => activate());
      assert.equal(navigationPath, href);
      await rerenderAtPath(navigationPath);

      const activeDestination = rendered('Pressable').find((node) => node.props.href === href);
      assert.ok(activeDestination);
      assert.equal(activeDestination.props['aria-current'], 'page');
      assert.deepEqual(activeDestination.props.accessibilityState, {
        disabled: false,
        selected: true,
      });

      navigationPath = '/settings';
      await rerenderAtPath(navigationPath);
    }
  });

  it('compact density를 모든 navigation row에 전달한다', async () => {
    await render({ density: 'compact' });

    const compactHeights = settingsRowMinHeights();
    assert.ok(compactHeights.length > 0);

    await act(async () => renderer?.unmount());
    renderer = null;
    await render();
    const defaultHeights = settingsRowMinHeights();

    assert.equal(compactHeights.length, defaultHeights.length);
    assert.equal(
      compactHeights.every((height, index) => height < defaultHeights[index]),
      true,
    );
  });

  it('UniversalShell Relay fragment identity를 표시하고 기존 Profile picker를 연다', async () => {
    await renderWithSelectedProfile();

    const picker = rendered('Pressable').find(
      (node) =>
        node.props.accessibilityRole === 'button' &&
        node.findAll((child) => (child.type as unknown) === 'Avatar').length === 1,
    );
    assert.ok(picker);
    assert.match(
      String(picker.props.accessibilityLabel),
      /현재 Profile.*@current.*다른 Profile 선택/,
    );
    assert.equal(picker.props.accessibilityRole, 'button');
    assert.deepEqual(picker.findAll((node) => (node.type as unknown) === 'Text').map(textOf), [
      '현재 Profile',
      '@current',
    ]);
    const chevron = picker.findAll((node) => (node.type as unknown) === 'ChevronDownIcon')[0];
    assert.ok(chevron);
    const hiddenDecoration = picker.findAll(
      (node) =>
        (node.type as unknown) === 'View' && node.props.accessibilityElementsHidden === true,
    )[0];
    assert.ok(hiddenDecoration);
    assert.equal(hiddenDecoration.props['aria-hidden'], true);
    assert.equal(
      rendered('Text').some((node) => textOf(node) === 'Profile 전환'),
      false,
    );

    await act(async () => picker.props.onPress());
    assert.equal(openProfileSwitcherCalls, 1);
  });

  it('shell이 actor를 불러오는 동안에는 Profile 선택 안내와 picker 동작을 표시하지 않는다', async () => {
    shellChromeAvailable = true;
    selectedProfile = undefined;
    await render({ pathname: '/settings' });

    assert.equal(
      rendered('Text').some((node) => textOf(node) === 'Profile 선택하기'),
      false,
    );
    const picker = rendered('Pressable').find(
      (node) => node.props.accessibilityRole === 'button' && node.props.disabled === true,
    );
    assert.ok(picker);
    await act(async () => picker.props.onPress?.());
    assert.equal(openProfileSwitcherCalls, 0);
  });

  it('현재 path와 같은 root detail만 page-current 상태를 받는다', async () => {
    await render({
      pathname: '/settings/profile',
      selected: 'profile',
    });

    const internal = rendered('Pressable').find((node) => node.props.href === '/settings/profile');
    assert.ok(internal);
    assert.equal(internal.props['aria-current'], 'page');
    assert.deepEqual(internal.props.accessibilityState, { disabled: false, selected: true });
  });

  it('migration route는 현재·선택 상태를 표시한다', async () => {
    await render({ pathname: '/settings/profile-migration', selected: 'profile-migration' });

    const migration = rendered('Pressable').find(
      (link) => link.props.href === '/settings/profile-migration',
    );
    assert.ok(migration);
    assert.equal(migration.props['aria-current'], 'page');
    assert.deepEqual(migration.props.accessibilityState, { disabled: false, selected: true });
  });

  it('legacy following import path는 canonical migration row의 현재·선택 상태를 사용한다', async () => {
    await render({ pathname: '/settings/following-import', selected: 'profile-migration' });

    const migration = rendered('Pressable').find(
      (link) => link.props.href === '/settings/profile-migration',
    );
    assert.ok(migration);
    assert.equal(migration.props['aria-current'], 'page');
    assert.deepEqual(migration.props.accessibilityState, { disabled: false, selected: true });
  });

  it('root detail을 visual selected로 표시해도 root path에서는 current page가 아니다', async () => {
    await render({ pathname: '/settings', selected: 'profile' });

    const profileSettings = rendered('Pressable').find(
      (node) => node.props.href === '/settings/profile',
    );
    assert.ok(profileSettings);
    assert.equal(profileSettings.props['aria-current'], undefined);
    assert.deepEqual(profileSettings.props.accessibilityState, { disabled: false, selected: true });
  });

  it('차단 프로필 route에서도 뮤트 및 차단 category는 선택 상태만 유지한다', async () => {
    await render({ pathname: '/settings/blocked-profiles', selected: 'mute-and-block' });

    const muteAndBlock = rendered('Pressable').find(
      (link) => link.props.href === '/settings/mute-and-block',
    );
    assert.ok(muteAndBlock);
    assert.equal(muteAndBlock.props['aria-current'], undefined);
    assert.deepEqual(muteAndBlock.props.accessibilityState, { disabled: false, selected: true });
  });

  it('테마 경로의 메뉴는 현재 페이지와 선택 상태를 표시한다', async () => {
    await render({ pathname: '/settings/theme', selected: 'theme' });
    const theme = rendered('Pressable').find((link) => link.props.href === '/settings/theme')!;
    assert.equal(theme.props.accessibilityLabel, '화면 설정 열기, 시스템');
    assert.equal(theme.props['aria-current'], 'page');
    assert.deepEqual(theme.props.accessibilityState, { disabled: false, selected: true });
  });

  it('개발 정보 route에서도 정보 category는 선택 상태만 유지한다', async () => {
    await render({ pathname: '/settings/developer', selected: 'info' });

    const info = rendered('Pressable').find((link) => link.props.href === '/settings/info')!;
    assert.equal(info.props['aria-current'], undefined);
    assert.deepEqual(info.props.accessibilityState, { disabled: false, selected: true });
  });

  it('코스모 탈퇴 destination은 현재 페이지와 선택 상태를 표시한다', async () => {
    await render({ pathname: '/settings/account-deletion', selected: 'account-deletion' });

    const deletion = rendered('Pressable').find(
      (link) => link.props.href === '/settings/account-deletion',
    );
    assert.ok(deletion);
    assert.equal(deletion.props['aria-current'], 'page');
    assert.deepEqual(deletion.props.accessibilityState, { disabled: false, selected: true });
  });
});

async function render(
  props: {
    density?: 'default' | 'compact';
    pathname?: string;
    selected?:
      | 'profile'
      | 'notifications'
      | 'profile-migration'
      | 'mute-and-block'
      | 'theme'
      | 'natural-language-mute'
      | 'info'
      | 'account-deletion';
  } = {},
) {
  environment ??= createTestEnvironment();
  await act(async () => {
    renderer = create(createNavigationTree(props));
  });
  assert.ok(renderer);
}

async function renderAtPath(pathname: string) {
  navigationPath = pathname;
  await render({ pathname, selected: getSettingsMenuSelection(pathname) });
}

async function rerenderAtPath(pathname: string) {
  navigationPath = pathname;
  assert.ok(renderer);
  await act(async () => {
    renderer?.update(
      createNavigationTree({ pathname, selected: getSettingsMenuSelection(pathname) }),
    );
  });
}

async function renderWithSelectedProfile() {
  environment = createTestEnvironment();
  const shellQuery = createOperationDescriptor(getRequest(UniversalShellQueryArtifact), {});
  environment.commitPayload(shellQuery, {
    currentSession: {
      id: 'session:settings-navigation',
      selectedProfile: {
        __typename: 'Profile',
        avatar: null,
        displayName: '현재 Profile',
        id: 'profile:settings-navigation',
        relativeHandle: '@current',
      },
    },
    me: { profiles: [] },
  });

  selectedProfile =
    (environment.lookup(shellQuery.fragment).data as UniversalShellQuery$data).currentSession
      ?.selectedProfile ?? null;
  assert.ok(selectedProfile);
  shellChromeAvailable = true;
  await render({ pathname: '/settings' });
}

function createTestEnvironment() {
  return new Environment({
    network: Network.create(() => Observable.create<GraphQLResponse>(() => undefined)),
    store: new Store(new RecordSource()),
  });
}

function createNavigationTree(props: {
  density?: 'default' | 'compact';
  pathname?: string;
  selected?:
    | 'profile'
    | 'notifications'
    | 'profile-migration'
    | 'mute-and-block'
    | 'theme'
    | 'natural-language-mute'
    | 'info'
    | 'account-deletion';
}) {
  const navigation = createElement(SettingsNavigationList, props);
  const content = shellChromeAvailable
    ? createElement(ShellChromeProvider, {
        navigationDrawerOpen: false,
        openNavigationDrawer: () => undefined,
        openProfileSwitcher: () => {
          openProfileSwitcherCalls += 1;
        },
        registerHomeReselection: () => () => undefined,
        reselectHome: () => undefined,
        selectedProfile,
        children: navigation,
      })
    : navigation;

  assert.ok(environment);
  return createElement(ReactRelay.RelayEnvironmentProvider, { children: content, environment });
}

function textOf(node: ReactTestInstance): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}

function settingsRowMinHeights(): number[] {
  return rendered('Pressable')
    .filter((node) => typeof node.props.href === 'string')
    .map((node) => (node.props.style as { minHeight: number }).minHeight);
}

function rendered(type: string): ReactTestInstance[] {
  assert.ok(renderer);
  return renderer.root.findAll((node) => node.type === type);
}
