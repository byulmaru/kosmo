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
  it('내부 링크는 현재 페이지에서 link 역할, 이름, 선택 상태, aria-current=page, 설명을 노출한다', async () => {
    await render({
      accessibilityLabel: '프로필 설정 열기',
      currentPage: true,
      description: '현재 공개 범위',
      href: '/settings/profile',
      label: '프로필 설정',
      primary: true,
      selected: true,
      testID: 'settings-row',
    });

    const row = byTestId('settings-row');
    const navigationLink = rendered('NavigationLink')[0];
    assert.equal(navigationLink.props.href, '/settings/profile');
    assert.equal(navigationLink.props.primary, true);
    assert.equal(navigationLink.props.push, true);
    assert.equal(row.props.href, '/settings/profile');
    assert.equal(row.props.accessibilityRole, 'link');
    assert.equal(row.props.accessibilityLabel, '프로필 설정 열기');
    assert.equal(row.props['aria-current'], 'page');
    assert.deepEqual(row.props.accessibilityState, { disabled: false, selected: true });
    assert.deepEqual(texts(), ['프로필 설정', '현재 공개 범위']);
    const chevronWrapper = rendered('View').find(
      (node) => node.props.accessibilityElementsHidden === true,
    );
    assert.ok(chevronWrapper);
  });

  it('선택된 상위 category도 현재 페이지가 아니면 aria-current를 받지 않는다', async () => {
    await render({
      accessibilityLabel: '뮤트 및 차단 설정 열기',
      currentPage: false,
      href: '/settings/mute-and-block',
      label: '뮤트 및 차단',
      selected: true,
      testID: 'selected-parent-settings-row',
    });

    const row = byTestId('selected-parent-settings-row');
    assert.equal(row.props['aria-current'], undefined);
    assert.deepEqual(row.props.accessibilityState, { disabled: false, selected: true });
  });

  it('compact 행은 접근성 이름과 현재 값 텍스트를 함께 노출한다', async () => {
    await render({
      accessibilityLabel: '화면 설정 열기, 시스템',
      density: 'compact',
      description: '시스템',
      href: '/settings/theme',
      label: '화면',
      testID: 'compact-theme-row',
    });

    const row = byTestId('compact-theme-row');
    assert.equal(row.props.accessibilityLabel, '화면 설정 열기, 시스템');
    assert.deepEqual(texts(), ['화면', '시스템']);
  });

  it('외부 링크는 expo Link asChild와 exact href를 사용한다', async () => {
    await render({
      accessibilityLabel: '별마루 ID 계정 설정 외부 서비스로 이동',
      external: true,
      href: 'https://id.byulmaru.co',
      label: '별마루 ID',
      primary: true,
      testID: 'external-settings-row',
    });

    const row = byTestId('external-settings-row');
    assert.equal(rendered('NavigationLink').length, 0);
    assert.equal(rendered('Link')[0].props.href, 'https://id.byulmaru.co');
    assert.equal(row.props.href, 'https://id.byulmaru.co');
    assert.equal(row.props['aria-current'], undefined);
    assert.deepEqual(row.props.accessibilityState, { disabled: false, selected: false });
    assert.deepEqual(texts(), ['별마루 ID']);
  });

  it('내부 링크 활성화를 onNavigate callback으로 노출한다', async () => {
    let navigations = 0;
    await render({
      accessibilityLabel: '설정 열기',
      href: '/settings',
      label: '설정',
      onNavigate: () => navigations++,
    });

    const navigationLink = rendered('NavigationLink')[0];
    navigationLink.props.onNavigate();
    assert.equal(navigations, 1);
  });

  it('외부 링크 활성화를 onNavigate callback으로 노출한다', async () => {
    let navigations = 0;
    await render({
      accessibilityLabel: '외부 설정 열기',
      external: true,
      href: 'https://id.byulmaru.co',
      label: '외부 설정',
      onNavigate: () => navigations++,
      testID: 'external-action-row',
    });

    const row = byTestId('external-action-row');
    await act(async () => row.props.onPress());
    assert.equal(navigations, 1);
  });

  it('외부 링크 target=_blank는 Link에 noopener noreferrer를 붙인다', async () => {
    await render({
      accessibilityLabel: '외부 설정 새 탭으로 열기',
      external: true,
      href: 'https://id.byulmaru.co',
      label: '별마루 ID',
      target: '_blank',
      testID: 'external-settings-row-with-target',
    });

    assert.equal(rendered('Link')[0].props.target, '_blank');
    assert.equal(rendered('Link')[0].props.rel, 'noopener noreferrer');
  });

  it('Web focus ring은 focus-visible일 때만 표시하고 pointer focus에서는 숨긴다', async () => {
    await render({
      accessibilityLabel: '설정 링크',
      href: '/settings',
      label: '설정',
      testID: 'focus-settings-row',
    });

    const row = byTestId('focus-settings-row');
    assert.equal(rowStyle('focus-settings-row').outlineWidth ?? 0, 0);

    await act(async () =>
      row.props.onFocus({
        currentTarget: { matches: (selector: string) => selector === ':focus-visible' },
      }),
    );
    let focusedStyle = rowStyle('focus-settings-row');
    assert.equal(focusedStyle.outlineWidth, 2);
    assert.equal(focusedStyle.outlineColor, '#005fcc');

    await act(async () => byTestId('focus-settings-row').props.onPointerDown());
    focusedStyle = rowStyle('focus-settings-row');
    assert.equal(focusedStyle.outlineWidth ?? 0, 0);

    await act(async () =>
      byTestId('focus-settings-row').props.onFocus({
        currentTarget: { matches: () => false },
      }),
    );
    focusedStyle = rowStyle('focus-settings-row');
    assert.equal(focusedStyle.outlineWidth ?? 0, 0);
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

// Text 래퍼가 중첩 경계를 넣으므로 직계 children이 아니라 하위 노드의 문자열을 모아 읽는다.
function textOf(node: ReactTestInstance): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
}

function texts(): string[] {
  return rendered('Text').map(textOf);
}

function rowStyle(testID: string): Record<string, unknown> {
  return flattenStyle(byTestId(testID).props.style);
}

function flattenStyle(style: unknown): Record<string, unknown> {
  return Array.isArray(style)
    ? Object.assign({}, ...style.filter(Boolean))
    : (style as Record<string, unknown>);
}
