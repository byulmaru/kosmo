import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { cloneElement, createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { SettingsLinkRowProps } from './SettingsLinkRow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const require = createRequire(import.meta.url);
let platformOS: 'ios' | 'web' = 'web';
const theme = {
  borderSubtle: '#eeeeee',
  foregroundPrimary: '#111111',
  foregroundSecondary: '#666666',
  stateFocusRing: '#005fcc',
  stateSelectedSurface: '#fff8dc',
  stateSelectedBorder: '#9a7800',
  stateHover: '#f4f4f4',
  statePressed: '#e8e8e8',
};

class AnimatedColorMock {
  constructor(public value: string) {}
  setValue(value: string) {
    this.value = value;
  }
  stopAnimation(callback?: () => void) {
    callback?.();
  }
}

mock.module('expo-router', {
  exports: {
    Link: ({
      children,
      href,
      rel,
      target,
    }: {
      children: ReactElement<{ href?: string }>;
      href: string;
      rel?: string;
      target?: string;
    }) => createElement('Link', { href, rel, target }, cloneElement(children, { href })),
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('react-native', {
  exports: {
    processColor: () => undefined,
    Animated: {
      Color: AnimatedColorMock,
      createAnimatedComponent: <P>(component: ComponentType<P>) => component,
      View: 'View',
      timing: () => ({ start: () => {}, stop: () => {} }),
    },
    Easing: { bezier: () => () => 0 },
    Platform: {
      get OS() {
        return platformOS;
      },
    },
    Pressable: ({
      children,
      style,
      ...props
    }: {
      children?: ((state: { hovered: boolean; pressed: boolean }) => ReactNode) | ReactNode;
      style?: unknown;
    }) => {
      const state = { hovered: false, pressed: false };
      return createElement(
        'Pressable',
        { ...props, style: typeof style === 'function' ? style(state) : style },
        typeof children === 'function' ? children(state) : children,
      );
    },
    StyleSheet: {
      absoluteFill: {},
      create: <T>(styles: T) => styles,
      flatten: (style: unknown) =>
        Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean)) : style,
    },
    Text: 'Text',
    View: 'View',
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module(require.resolve('lucide-react-native'), {
  exports: { ChevronRightIcon: 'ChevronRightIcon' },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module(new URL('../shell/NavigationLink.tsx', import.meta.url), {
  exports: {
    NavigationLink: ({
      children,
      href,
      onNavigate,
      primary,
      push,
    }: {
      children: ReactElement<{ href?: string }>;
      href: string;
      onNavigate?: () => void;
      primary?: boolean;
      push?: boolean;
    }) =>
      createElement(
        'NavigationLink',
        { href, onNavigate, primary, push },
        cloneElement(children, { href }),
      ),
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module(new URL('../../theme/ThemeProvider.tsx', import.meta.url), {
  exports: {
    useReducedMotion: () => false,
    useThemeMode: () => 'light',
    useTheme: () => theme,
  },
} as unknown as Parameters<typeof mock.module>[1]);
let SettingsLinkRow: ComponentType<SettingsLinkRowProps>;
let renderer: ReactTestRenderer | null = null;

before(async () => {
  ({ SettingsLinkRow } = await import('./SettingsLinkRow'));
});

beforeEach(() => {
  platformOS = 'web';
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
});

describe('SettingsLinkRow', () => {
  it('선택된 행을 네이티브 보조 기술에 선택 상태로 알린다', async () => {
    for (const selected of [true, false]) {
      await render({
        accessibilityLabel: '뮤트 및 차단 설정 열기',
        href: '/settings/mute-and-block',
        label: '뮤트 및 차단',
        selected,
        testID: 'settings-row',
      });
      assert.deepEqual(byTestId('settings-row').props.accessibilityState, {
        disabled: false,
        selected,
      });
      await act(async () => renderer?.unmount());
      renderer = null;
    }
  });

  it('내부 링크는 이전 설정 화면으로 돌아올 수 있게 이동 기록을 쌓는다', async () => {
    await render({ accessibilityLabel: '설정 열기', href: '/settings', label: '설정' });

    const [navigationLink] = rendered('NavigationLink');
    assert.equal(navigationLink?.props.push, true);
  });
});

async function render(props: SettingsLinkRowProps) {
  await act(async () => {
    renderer = create(createElement(SettingsLinkRow, props));
  });
  assert.ok(renderer);
}

function rendered(type: string): ReactTestInstance[] {
  assert.ok(renderer);
  return renderer.root.findAll((node) => node.type === type);
}

function byTestId(testID: string): ReactTestInstance {
  assert.ok(renderer);
  return renderer.root.find(
    (node) => (node.type as unknown) === 'Pressable' && node.props.testID === testID,
  );
}
