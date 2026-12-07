import assert from 'node:assert/strict';
import { before, describe, it, mock } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { PostMediaViewerNavigationCloseContext } from '@/components/post/PostMediaViewerContext';
import type { ElementType, ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type { PostReactionSummary as PostReactionSummaryComponent } from './PostReactionSummary';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

const navigations: string[] = [];
const LinkHost = 'Link' as unknown as ElementType;

mockModule('react-native', {
  Platform: { OS: 'ios' },
  Pressable: 'Pressable',
  StyleSheet: { create: <T>(styles: T) => styles },
  Text: 'Text',
  View: 'View',
});
mockModule('lucide-react-native', { Ellipsis: 'Ellipsis' });
mockModule('@/components/post/PostDetailBackground', { PostDetailBackground: () => null });
mockModule('@/components/shell/NavigationLink', {
  // Mirrors the navigation contract only: onNavigate runs before the destination is pushed.
  NavigationLink: ({
    children,
    href,
    onNavigate,
  }: {
    children: ReactNode;
    href: string;
    onNavigate?: () => void;
  }) =>
    createElement(
      'Link',
      {
        onPress: () => {
          onNavigate?.();
          navigations.push(href);
        },
      },
      children,
    ),
});
mockModule('@/components/ui/IconButton', { IconButton: 'IconButton' });
mockModule('@/components/ui/interactionTarget', { getInteractionTargetSize: () => 44 });
mockModule('@/components/ui/StateView', { StateView: () => null });
mockModule('@/theme/ThemeProvider', {
  useElevation: () => ({ overlay: {} }),
  useTheme: () => ({
    border: '#000',
    card: '#fff',
    primary: '#00f',
    primaryHover: '#00e',
    text: '#000',
  }),
});
mockModule('@/theme/tokens', {
  borderWidths: { 1: 1, 2: 2 },
  fontFamilies: { ui: 'SUIT' },
  radii: { md: 8 },
  radius: { 12: 12, md: 8 },
  spacing: { sm: 8, xs: 4 },
});

let PostReactionSummary: typeof PostReactionSummaryComponent;

before(async () => {
  ({ PostReactionSummary } = await import('./PostReactionSummary'));
});

function createController() {
  return {
    disabled: false,
    errorTypeIds: [],
    pendingTypeIds: [],
    postId: 'post-1',
    reactionCounts: [{ count: 2, type: '👍' }],
    relativeHandle: 'alice',
    selectedTypeIds: [],
    toggleReaction: () => undefined,
  } as unknown as Parameters<typeof PostReactionSummaryComponent>[0]['controller'];
}

function renderSummary(onNavigateFromViewer?: () => void) {
  const summary = createElement(PostReactionSummary, { controller: createController() });
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      onNavigateFromViewer
        ? createElement(
            PostMediaViewerNavigationCloseContext.Provider,
            { value: onNavigateFromViewer },
            summary,
          )
        : summary,
    );
  });
  return renderer;
}

describe('PostReactionSummary people navigation', () => {
  it('closes the media viewer when the people link is pressed inside it', () => {
    navigations.length = 0;
    let closed = 0;
    const renderer = renderSummary(() => {
      closed += 1;
    });

    act(() => {
      renderer.root.findByType(LinkHost).props.onPress();
    });

    assert.equal(closed, 1);
    assert.deepEqual(navigations, ['/alice/post-1/reactions']);
  });

  it('navigates without any close callback outside the media viewer', () => {
    navigations.length = 0;
    const renderer = renderSummary();

    act(() => {
      renderer.root.findByType(LinkHost).props.onPress();
    });

    assert.deepEqual(navigations, ['/alice/post-1/reactions']);
  });
});
