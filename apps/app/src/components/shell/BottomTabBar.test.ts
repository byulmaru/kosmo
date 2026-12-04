import assert from 'node:assert/strict';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type {
  BottomTabBarRenderControlProps,
  BottomTabDestination,
} from '@/components/ui/navigationChrome';
import type { BottomTabBar as Component } from './BottomTabBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const platform = { OS: 'ios' };
let pathname = '/home';
let renderer: ReactTestRenderer | undefined;
let composeDisabled = false;
const calls: string[] = [];
const destinations: BottomTabDestination[] = [
  'home',
  'search',
  'compose',
  'notifications',
  'profile',
];
const mockModule = (path: string | URL, exports: object) =>
  mock.module(path, { exports } as unknown as Parameters<typeof mock.module>[1]);
mockModule('expo-router', { usePathname: () => pathname });
mockModule('react-native', { Platform: platform });
mockModule('react-native-safe-area-context', { useSafeAreaInsets: () => ({ bottom: 0 }) });
mockModule('react-relay', {
  graphql: () => ({}),
  useFragment: (_fragment: unknown, key: unknown) => key,
});
mockModule(new URL('../ui/BottomTabBar.tsx', import.meta.url), {
  BottomTabBar: (props: {
    composeDisabled?: boolean;
    currentDestination: BottomTabDestination;
    renderControl: (props: BottomTabBarRenderControlProps) => ReactNode;
  }) =>
    createElement(
      'TabBar',
      {},
      destinations.map((destination) => {
        const disabled = destination === 'compose' && props.composeDisabled === true;
        return createElement(
          'Control',
          { key: destination, destination },
          props.renderControl({
            children: createElement('Button', { destination, disabled }),
            destination,
            disabled,
            selected: destination === props.currentDestination,
          } as BottomTabBarRenderControlProps),
        );
      }),
    ),
});
mockModule(new URL('./NavigationLink.tsx', import.meta.url), {
  NavigationLink: (props: { children: ReactNode }) =>
    createElement('NavigationLink', props, props.children),
});
mockModule(new URL('./ShellChromeContext.tsx', import.meta.url), {
  useShellChrome: () => ({
    reselectHome: () => calls.push('refresh-home'),
    reselectTab: (destination: string) => calls.push(`scroll-${destination}`),
  }),
});
let BottomTabBar: typeof Component;
before(async () => {
  ({ BottomTabBar } = await import('./BottomTabBar'));
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  calls.length = 0;
});
async function render(os: string, path: string) {
  platform.OS = os;
  pathname = path;
  await act(async () => {
    renderer = create(
      createElement(BottomTabBar, {
        composeDisabled,
        profile: { relativeHandle: '@me', displayName: 'Me' } as never,
        onComposeOpen: () => calls.push('compose'),
      }),
    );
  });
}
function composeButton() {
  return renderer!.root
    .findAll((node) => (node.type as unknown) === 'Control')
    .find((node) => node.props.destination === 'compose')!
    .find((node) => (node.type as unknown) === 'Button');
}
function link(destination: BottomTabDestination) {
  return renderer!.root
    .findAll((node) => (node.type as unknown) === 'Control')
    .find((node) => node.props.destination === destination)!
    .find((node) => (node.type as unknown) === 'NavigationLink');
}
describe('bottom navigation reselection', () => {
  for (const os of ['ios', 'android', 'web']) {
    for (const [destination, path] of [
      ['home', '/home'],
      ['home', '/local'],
      ['search', '/search'],
      ['notifications', '/notifications'],
      ['profile', '/@me'],
    ] as const) {
      it(`${os} ${path} keeps its route and invokes only its scroll/refresh actions`, async () => {
        await render(os, path);
        const current = link(destination).props;
        assert.equal(current.current, true);
        assert.equal(current.navigationMode, 'switch');
        current.onCurrentNavigate();
        assert.deepEqual(
          calls,
          destination === 'home' ? ['scroll-home', 'refresh-home'] : [`scroll-${destination}`],
        );
        if (path === '/local') {
          assert.equal(current.href, '/home');
        }
        assert.equal(
          link(destination === 'search' ? 'notifications' : 'search').props.current,
          false,
        );
      });
    }
  }
  it('disables compose while composeDisabled is set and opens it afterwards', async () => {
    composeDisabled = true;
    await render('ios', '/home');
    assert.equal(composeButton().props.disabled, true);

    composeDisabled = false;
    await act(async () => {
      renderer!.update(
        createElement(BottomTabBar, {
          composeDisabled,
          profile: { relativeHandle: '@me', displayName: 'Me' } as never,
          onComposeOpen: () => calls.push('compose'),
        }),
      );
    });
    assert.equal(composeButton().props.disabled, false);
    composeButton().props.onPress();
    assert.deepEqual(calls, ['compose']);
  });
  it('compose still opens the shared composer', async () => {
    composeDisabled = false;
    await render('ios', '/search');
    const control = renderer!.root
      .findAll((node) => (node.type as unknown) === 'Control')
      .find((node) => node.props.destination === 'compose')!;
    control.find((node) => (node.type as unknown) === 'Button').props.onPress();
    assert.deepEqual(calls, ['compose']);
  });
});
