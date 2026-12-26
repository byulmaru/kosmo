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

test('mention press does not reach the parent post press', async () => {
  await render({
    interactive: true,
    profile: { displayName: null, id: 'profile-first', relativeHandle: '@first-profile' },
  });

  let propagationStopped = false;
  firstRenderedByProps({ accessibilityRole: 'link' }).props.onPress({
    stopPropagation: () => (propagationStopped = true),
  });
  assert.equal(propagationStopped, true);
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

function textContent(node: ReactTestInstance | string): string {
  return typeof node === 'string' ? node : node.children.map(textContent).join('');
}
