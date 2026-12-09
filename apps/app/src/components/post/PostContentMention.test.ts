import assert from 'node:assert/strict';
import { afterEach, before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { colors } from '@/theme/tokens';
import type { ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { PostContentMention as PostContentMentionExport } from './PostContentMention';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

mockModule('react-native', { Text: 'Text' });
mockModule('react-relay', {
  graphql: () => ({}),
  useFragment: (_fragment: unknown, key: unknown) => key,
});
mockModule('@/components/shell/NavigationLink', {
  NavigationLink: ({ children, href }: { children: ReactNode; href: unknown }) =>
    createElement('NavigationLink', { href }, children),
});
mockModule('@/theme/ThemeProvider', {
  useTheme: () => colors.light,
});

type Profile = {
  readonly displayName: string | null;
  readonly id: string;
  readonly relativeHandle: string;
};

const mentionFallback = '@알 수 없는 사용자';

let PostContentMention: typeof PostContentMentionExport;
let renderer: ReactTestRenderer | null = null;

before(async () => {
  ({ PostContentMention } = await import('./PostContentMention'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  mock.restoreAll();
});

test('renders the Profile relative handle as an accessible inline link, routes to that handle, and stops parent propagation', async () => {
  const profile: Profile = {
    displayName: 'First Profile',
    id: 'profile-first',
    relativeHandle: '@first-profile',
  };
  await render({ interactive: true, profile });

  const navigationLink = firstRendered('NavigationLink');
  assert.equal(navigationLink.props.href, '/@first-profile');

  const link = firstRenderedByProps({ accessibilityRole: 'link' });
  assert.equal(textContent(link), '@first-profile');
  assert.equal(link.props.accessibilityLabel, '@first-profile, First Profile, 프로필 보기');
  assert.equal(
    flattenStyle(link.findByType('Text' as never).props.style).color,
    colors.light.actionLinkBase,
  );

  let propagationStopped = false;
  link.props.onPress({ stopPropagation: () => (propagationStopped = true) });
  assert.equal(propagationStopped, true);
});

test('interactive=false renders the relative handle as plain text without navigation affordance', async () => {
  await render({
    interactive: false,
    profile: {
      displayName: 'Quiet Profile',
      id: 'profile-quiet',
      relativeHandle: '@quiet-profile',
    },
  });

  assert.equal(rendered('NavigationLink').length, 0);
  const text = firstRendered('Text');
  assert.equal(textContent(text), '@quiet-profile');
  assert.equal(text.props.accessibilityRole, undefined);
  assert.equal(text.props.onPress, undefined);
});

test('renders an unavailable Mention as non-link fallback text', async () => {
  await render({ interactive: true, profile: undefined });

  assert.equal(rendered('NavigationLink').length, 0);
  const text = firstRendered('Text');
  assert.equal(textContent(text), mentionFallback);
  assert.equal(text.props.accessibilityRole, undefined);
  assert.equal(text.props.onPress, undefined);
});

test('uses the relative handle in the accessible name when the display name is unavailable', async () => {
  await render({
    interactive: true,
    profile: {
      displayName: null,
      id: 'profile-limited',
      relativeHandle: '@limited',
    },
  });

  const link = firstRenderedByProps({ accessibilityRole: 'link' });
  assert.equal(textContent(link), '@limited');
  assert.equal(link.props.accessibilityLabel, '@limited, 프로필 보기');
});

async function render({
  interactive,
  profile,
}: {
  interactive: boolean;
  profile: Profile | undefined;
}) {
  await act(async () => {
    renderer = create(
      createElement(PostContentMention, {
        interactive,
        profile: profile as never,
      }),
    );
  });
  assert.ok(renderer);
}

function rendered(type: string): ReactTestInstance[] {
  assert.ok(renderer);
  return renderer.root.findAll((node) => (node.type as unknown) === type);
}

function firstRendered(type: string): ReactTestInstance {
  const [node] = rendered(type);
  assert.ok(node);
  return node;
}

function firstRenderedByProps(props: Record<string, unknown>): ReactTestInstance {
  assert.ok(renderer);
  return renderer.root.findByProps(props);
}

// ui Text는 자식을 중첩 경계로 감싸므로 문자열이 직접 자식이 아니다.
function textContent(node: ReactTestInstance | string): string {
  return typeof node === 'string' ? node : node.children.map(textContent).join('');
}

function flattenStyle(style: unknown): Record<string, unknown> {
  return Array.isArray(style)
    ? Object.assign({}, ...style.flat(Infinity).filter(Boolean))
    : ((style as Record<string, unknown> | undefined) ?? {});
}
