import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { afterEach, before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import * as realTokens from '@/theme/tokens';
import { colors, elevations } from '@/theme/tokens';
import type { ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { PostActionBar as PostActionBarExport } from './PostActionBar';
import type { PostActionControl as PostActionControlExport } from './PostActionControl';
import type { PostListItem as PostListItemExport } from './PostListItem';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const platform = { OS: 'web' };
let windowWidth = 1_024;
const theme = {
  ...colors.light,
  backgroundCanvas: 'canvas',
  borderSubtle: 'border',
  primary: 'primary',
  stateHover: 'hover',
  statePressed: 'pressed',
  statePressedSubtle: 'pressed-subtle',
  textSecondary: 'secondary',
};
const require = createRequire(import.meta.url);
const nativePlatforms = [
  ['ios', 28],
  ['android', 28],
] as const;
let mockPressableState = { hovered: false, pressed: false };
const StubIcon = (props: { color: string; fill?: string; size: number; strokeWidth?: number }) =>
  createElement('Icon', props);

const renderedPost = {
  actionSurface: {},
  content: {
    bodyText: '본문',
    contentWarning: null,
    document: null,
    id: 'content',
    media: [],
  },
  createdAt: '2026-09-12T00:00:00Z',
  id: 'post',
  profile: {
    avatar: null,
    displayName: '코스모',
    handle: 'kosmo',
    id: 'profile',
    relativeHandle: '@kosmo',
  },
  replyParent: null,
  repostSource: null,
};

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

type PressableProps = {
  children?: ReactNode | ((state: { hovered: boolean; pressed: boolean }) => ReactNode);
  [key: string]: unknown;
};

function MockPressable({ children, ...props }: PressableProps) {
  const renderedChildren = typeof children === 'function' ? children(mockPressableState) : children;
  return createElement('Pressable', props, renderedChildren);
}

mockModule('react-native', {
  ActivityIndicator: 'ActivityIndicator',
  Platform: platform,
  Pressable: MockPressable,
  StyleSheet: { create: <T>(styles: T) => styles, flatten: flattenStyle },
  Text: 'Text',
  View: 'View',
  useWindowDimensions: () => ({ height: 800, width: windowWidth }),
});
mockModule('react-relay', {
  graphql: () => ({}),
  useFragment: () => renderedPost,
});
mockModule('expo-router', {
  usePathname: () => '/home',
  Link: ({ children }: { children: ReactNode }) => children,
  useRouter: () => ({ push: () => undefined }),
});
mockModule(require.resolve('lucide-react-native'), {
  Bookmark: StubIcon,
  HeartPlus: StubIcon,
  MessageCircle: StubIcon,
  MoreHorizontal: StubIcon,
  Pin: StubIcon,
});
mockModule('@/theme/ThemeProvider', {
  useElevation: () => elevations.light,
  useReducedMotion: () => false,
  useTheme: () => theme,
  useThemeMode: () => 'light',
});
mockModule('@/theme/tokens', {
  ...realTokens,
  fontFamilies: { ui: 'ui' },
  breakpoints: { compact: 768, full: 1_280 },
  radii: { full: 999, md: 12 },
  spacing: { lg: 16, md: 12, sm: 8, xs: 4, xxl: 32, xxxl: 48 },
  textStyles: { uiCopyM: { lineHeight: 20 } },
  typography: { md: { fontSize: 16 }, sm: { fontSize: 14, lineHeight: 20 } },
});
mockModule(new URL('./PostBookmarkAction.tsx', import.meta.url), {
  usePostBookmarkAction: () => null,
});
mockModule(new URL('./PostDeletionAction.tsx', import.meta.url), {
  PostDeletionAction: 'PostDeletionAction',
});
mockModule(new URL('./ReactionAction.tsx', import.meta.url), { ReactionAction: 'ReactionAction' });
mockModule(new URL('./RepostAction.tsx', import.meta.url), { RepostAction: 'RepostAction' });
mockModule('@/components/profile/ProfileNameBlock', {
  ProfileNameBlock: 'ProfileNameBlock',
});
mockModule('@/components/FeatureFlagsContext', { useFeatureFlag: () => false });
mockModule('@/components/ui/ActionMenu', { ActionMenu: 'ActionMenu' });
mockModule('@/components/ui/Avatar', { Avatar: 'Avatar' });
mockModule('@/components/ui/Separator', { Separator: 'Separator' });
mockModule('@/components/ui/TimestampText', { TimestampText: 'Text' });
mockModule(new URL('./PostActionSurface.tsx', import.meta.url), {
  PostActionSurface: 'PostActionSurface',
});
mockModule(new URL('./PostBody.tsx', import.meta.url), { PostBody: 'PostBody' });
mockModule(new URL('./PostComposerCoordinator.tsx', import.meta.url), {
  usePostComposerBinding: () => undefined,
});
mockModule(new URL('./PostMediaViewerContext.ts', import.meta.url), {
  usePostMediaViewerHost: () => () => undefined,
});
mockModule(new URL('./PostReplySurface.tsx', import.meta.url), {
  usePostReplySurface: () => ({
    binding: null,
    owner: 'list',
    reply: undefined,
    replySurface: null,
  }),
});
mockModule(new URL('./PostSourcePresentationView.tsx', import.meta.url), {
  PostSourcePresentationView: 'PostSourcePresentationView',
});
mockModule(new URL('./ReplyComposerSurface.tsx', import.meta.url), {
  ReplyComposerSurface: 'ReplyComposerSurface',
});
mockModule('@/lib/date', { formatTimelineTimestamp: () => '방금 전' });

let PostActionControl: typeof PostActionControlExport;
let PostActionBar: typeof PostActionBarExport;
let PostListItem: typeof PostListItemExport;
let renderer: ReactTestRenderer | null = null;

before(async () => {
  ({ PostActionControl } = await import('./PostActionControl'));
  ({ PostActionBar } = await import('./PostActionBar'));
  ({ PostListItem } = await import('./PostListItem'));
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = null;
  mockPressableState = { hovered: false, pressed: false };
  platform.OS = 'web';
  windowWidth = 1_024;
});

function flattenStyle(style: unknown): Record<string, unknown> {
  if (!Array.isArray(style)) {
    return style && typeof style === 'object' ? (style as Record<string, unknown>) : {};
  }
  return Object.assign({}, ...style.flat(Infinity).filter(Boolean));
}

function findByTestID(root: ReactTestInstance, testID: string) {
  return root.findByProps({ testID });
}

function findHostByTestID(root: ReactTestInstance, testID: string) {
  const match = root.findAllByProps({ testID }).find((node) => typeof node.type === 'string');
  assert.ok(match, `${testID} must be rendered`);
  return match;
}

function findByType(root: ReactTestInstance, type: string) {
  const match = root.findAll((node) => (node.type as unknown) === type)[0];
  assert.ok(match, `${type} must be rendered`);
  return match;
}

async function renderControl(props: Parameters<typeof PostActionControlExport>[0]) {
  await act(async () => {
    renderer?.unmount();
    renderer = create(createElement(PostActionControl, props));
  });
  assert.ok(renderer);
  return renderer.root;
}

async function renderBar(props: Parameters<typeof PostActionBarExport>[0]) {
  await act(async () => {
    renderer?.unmount();
    renderer = create(createElement(PostActionBar, props));
  });
  assert.ok(renderer);
  return renderer.root;
}

async function renderListItem(props: Parameters<typeof PostListItemExport>[0]) {
  await act(async () => {
    renderer?.unmount();
    renderer = create(createElement(PostListItem, props));
  });
  assert.ok(renderer);
  return renderer.root;
}

test('Native action controls keep the Web target height and expose selected state', async () => {
  for (const [os, targetSize] of nativePlatforms) {
    platform.OS = os;
    const root = await renderControl({
      accessibilityLabel: '저장',
      active: true,
      alignVisualToEnd: true,
      icon: StubIcon,
      onPress: () => undefined,
      testID: 'bookmark',
    });
    const slot = findByType(root, 'View');
    const button = findByTestID(root, 'post-action-bookmark');

    assert.equal(flattenStyle(slot.props.style).height, targetSize);
    assert.equal(button.props.disabled, false);
    assert.deepEqual(button.props.accessibilityState, {
      busy: false,
      disabled: false,
      selected: true,
    });
  }
});

test('Native More targets expand and preserve expanded state', async () => {
  for (const [os, targetSize] of nativePlatforms) {
    platform.OS = os;
    const root = await renderControl({
      accessibilityLabel: '더 보기',
      alignToEnd: true,
      icon: StubIcon,
      menuExpanded: true,
      onPress: () => undefined,
      popupRole: 'menu',
      testID: 'more',
    });
    const slot = findByType(root, 'View');
    const button = findByTestID(root, 'post-action-more');

    assert.equal(flattenStyle(slot.props.style).height, targetSize);
    assert.deepEqual(button.props.accessibilityState, {
      busy: false,
      disabled: false,
      expanded: true,
    });
  }
});

test('Reply count remains accessible on the Reply control without changing interaction state', async () => {
  platform.OS = 'ios';
  const root = await renderBar({
    post: null,
    reply: {
      accessibilityLabel: '답글',
      count: 12_345,
      expanded: true,
      onPress: () => undefined,
      processing: 'default',
    },
  });
  const button = findByTestID(root, 'post-action-reply');

  assert.equal(button.props.accessibilityLabel, '답글, 12.3K');
  assert.deepEqual(button.props.accessibilityState, {
    busy: false,
    disabled: false,
    expanded: true,
  });
  assert.equal(findByType(root, 'Text').children[0], '12.3K');
});

test('PostListItem keeps hover across nested pointer targets without adding a focus stop', async () => {
  platform.OS = 'web';
  const props = {
    post: {} as never,
    presentation: 'wide',
    showDivider: false,
  } as const;
  let root = await renderListItem(props);
  const card = findByTestID(root, 'post-list-item-card');
  let feedback = findHostByTestID(root, 'post-list-item-feedback');

  assert.equal(
    flattenStyle(findHostByTestID(root, 'post-list-item-canvas').props.style).backgroundColor,
    'canvas',
  );
  assert.equal(card.props.role, 'article');
  assert.equal(card.props.accessible, false);
  assert.equal(card.props.focusable, false);
  assert.equal(card.props.tabIndex, -1);
  assert.equal(flattenStyle(feedback.props.style).borderRadius, 12);
  assert.equal(flattenStyle(feedback.props.style).pointerEvents, 'none');
  assert.equal(card.props.onPress, undefined);
  assert.equal(flattenStyle(feedback.props.style).backgroundColor, undefined);

  const sendPress = async (pressed: boolean) => {
    await act(async () => {
      const host = root.findAll(
        (node) => (node.type as unknown) === 'View' && node.props.testID === 'post-list-item-card',
      )[0];
      host.props[pressed ? 'onResponderGrant' : 'onResponderRelease']({
        nativeEvent: { pageX: 0, pageY: 0, locationX: 0, locationY: 0 },
      });
    });
    assert.ok(renderer);
    return renderer.root;
  };

  const sendPointer = async (
    boundary: 'enter' | 'leave',
    pointerType: 'mouse' | 'pen' | 'touch',
  ) => {
    const eventHandler = findByTestID(root, 'post-list-item-card').props[
      boundary === 'enter' ? 'onPointerEnter' : 'onPointerLeave'
    ];
    assert.equal(typeof eventHandler, 'function');
    await act(async () => {
      (
        eventHandler as (event: { nativeEvent: { pointerType: 'mouse' | 'pen' | 'touch' } }) => void
      )({ nativeEvent: { pointerType } });
    });
    assert.ok(renderer);
    root = renderer.root;
    feedback = findHostByTestID(root, 'post-list-item-feedback');
  };

  for (const pointerType of ['mouse', 'pen'] as const) {
    await sendPointer('enter', pointerType);
    assert.equal(flattenStyle(feedback.props.style).backgroundColor, 'hover');

    root = await sendPress(true);
    feedback = findHostByTestID(root, 'post-list-item-feedback');
    assert.equal(flattenStyle(feedback.props.style).backgroundColor, 'pressed-subtle');

    root = await sendPress(false);
    feedback = findHostByTestID(root, 'post-list-item-feedback');
    assert.equal(flattenStyle(feedback.props.style).backgroundColor, 'hover');

    await sendPointer('enter', 'touch');
    assert.equal(flattenStyle(feedback.props.style).backgroundColor, 'hover');

    await sendPointer('leave', 'touch');
    assert.equal(flattenStyle(feedback.props.style).backgroundColor, 'hover');

    await sendPointer('leave', pointerType);
    assert.equal(flattenStyle(feedback.props.style).backgroundColor, undefined);
  }

  await sendPointer('enter', 'touch');
  assert.equal(flattenStyle(feedback.props.style).backgroundColor, undefined);
  await sendPointer('leave', 'touch');
  assert.equal(flattenStyle(feedback.props.style).backgroundColor, undefined);

  platform.OS = 'ios';
  root = await renderListItem(props);
  feedback = findHostByTestID(root, 'post-list-item-feedback');

  await sendPointer('enter', 'mouse');
  assert.equal(flattenStyle(feedback.props.style).backgroundColor, undefined);

  root = await sendPress(false);
  feedback = findHostByTestID(root, 'post-list-item-feedback');
  assert.equal(flattenStyle(feedback.props.style).backgroundColor, undefined);

  root = await sendPress(true);
  feedback = findHostByTestID(root, 'post-list-item-feedback');
  assert.equal(flattenStyle(feedback.props.style).backgroundColor, 'pressed-subtle');

  root = await sendPress(false);
  feedback = findHostByTestID(root, 'post-list-item-feedback');
  assert.equal(flattenStyle(feedback.props.style).backgroundColor, undefined);
});

test('Native pending and disabled controls expose blocking state to the host', async () => {
  platform.OS = 'android';

  const pending = await renderControl({
    accessibilityLabel: '재게시',
    icon: StubIcon,
    onPress: () => undefined,
    processing: 'pending',
    testID: 'repost',
  });
  const pendingButton = findByTestID(pending, 'post-action-repost');
  assert.equal(pendingButton.props.disabled, true);
  assert.deepEqual(pendingButton.props.accessibilityState, {
    busy: true,
    disabled: true,
  });
  assert.ok(findByTestID(pending, 'post-action-repost-spinner'));

  const disabled = await renderControl({
    accessibilityLabel: '반응',
    icon: StubIcon,
    onPress: () => undefined,
    processing: 'disabled',
    testID: 'reaction',
  });
  const disabledButton = findByTestID(disabled, 'post-action-reaction');
  assert.equal(disabledButton.props.disabled, true);
  assert.deepEqual(disabledButton.props.accessibilityState, {
    busy: false,
    disabled: true,
  });
});
