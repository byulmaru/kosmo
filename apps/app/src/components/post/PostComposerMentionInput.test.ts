import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import * as realTokens from '@/theme/tokens';
import { colors, elevations } from '@/theme/tokens';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type {
  MobileFullscreenComposerShellCandidate as MobileFullscreenComposerShellCandidateComponent,
  PostComposer as PostComposerComponent,
} from './PostComposer';
import type { PostComposerMentionInput as PostComposerMentionInputComponent } from './PostComposerMentionInput';
import type {
  PostComposerMentionCandidate,
  PostComposerMentionCandidateResults,
  PostComposerMentionQuery,
} from './postComposerState';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);

const platform = { OS: 'web' };
const accessibilityEvents: Array<[unknown, string]> = [];

mockModule(require.resolve('react-native'), {
  AccessibilityInfo: {
    sendAccessibilityEvent: (target: unknown, event: string) =>
      accessibilityEvents.push([target, event]),
  },
  Modal: 'Modal',
  Platform: platform,
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: <T>(styles: T) => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  useWindowDimensions: () => ({ height: 800, width: 1200 }),
  View: 'View',
});
mockModule(require.resolve('lucide-react-native'), {
  AtSignIcon: 'AtSignIcon',
  ChartNoAxesColumnIncreasingIcon: 'ChartNoAxesColumnIncreasingIcon',
  ChevronDownIcon: 'ChevronDownIcon',
  ExpandIcon: 'ExpandIcon',
  GlobeIcon: 'GlobeIcon',
  ImagePlusIcon: 'ImagePlusIcon',
  LockIcon: 'LockIcon',
  MoonIcon: 'MoonIcon',
  SmileIcon: 'SmileIcon',
  TriangleAlertIcon: 'TriangleAlertIcon',
  XIcon: 'XIcon',
});
mockModule(require.resolve('react-native-svg'), { Circle: 'Circle', Svg: 'Svg' });
mockModule('@/components/FeatureFlagsContext', { useFeatureFlag: () => true });
mockModule('@/components/ui/Avatar', { Avatar: 'Avatar' });
mockModule('@/components/ui/Button', { Button: 'Button' });
mockModule('@/components/ui/IconButton', { IconButton: 'IconButton' });
mockModule(new URL('../ui/TextField.tsx', import.meta.url), {
  TextArea: 'TextArea',
  TextField: 'TextField',
});
mockModule('@/components/ui/MenuItem', {
  MenuItem: (props: { [key: string]: unknown }) => createElement('Pressable', props),
});
mockModule('@/components/ui/ModalOverlay', { ModalOverlay: 'ModalOverlay' });
mockModule('@/components/ui/BottomSheetSurface', { BottomSheetSurface: 'BottomSheetSurface' });
mockModule('react-native-safe-area-context', {
  useSafeAreaInsets: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
});
mockModule('@/components/ui/RadioGroup', { RadioGroup: 'RadioGroup', RadioOption: 'RadioOption' });
mockModule('@/components/ui/PressableSurface', {
  PressableSurface: (props: { [key: string]: unknown }) => createElement('Pressable', props),
});
mockModule('@/theme/ThemeProvider', {
  useElevation: () => elevations.light,
  useReducedMotion: () => false,
  useTheme: () => colors.light,
  useThemeMode: () => 'light',
});
mockModule('@/theme/tokens', { ...realTokens, webScrollbarStyle: () => ({}) });
mockModule('./PostComposerMediaItemsTarget', { PostComposerMediaItemsTarget: 'MediaItems' });

let PostComposerMentionInput: typeof PostComposerMentionInputComponent;
let PostComposer: typeof PostComposerComponent;
let MobileFullscreenComposerShellCandidate: typeof MobileFullscreenComposerShellCandidateComponent;

before(async () => {
  ({ PostComposerMentionInput } = await import('./PostComposerMentionInput'));
  ({ MobileFullscreenComposerShellCandidate, PostComposer } = await import('./PostComposer'));
});

after(() => {
  mock.restoreAll();
});

// ui Text는 자식을 중첩 경계로 감싸므로 하위 노드까지 내려가며 글자를 모은다.
const textContent = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textContent).join('');

const profileAlice: PostComposerMentionCandidate = {
  avatar: { url: 'https://example.com/alice.png' },
  displayName: '앨리스',
  domain: 'remote.example',
  id: 'profile-alice',
  relativeHandle: '@alice',
};

function renderMentionInput({
  body = '@ali',
  authorProfileId = 'profile-author',
  candidates = [profileAlice],
  query = 'ali',
  onSelect = () => undefined,
  onBodyChange = () => undefined,
  onSelectionChange = () => undefined,
}: {
  authorProfileId?: string;
  body?: string;
  candidates?: readonly PostComposerMentionCandidate[];
  onBodyChange?: (body: string) => void;
  onSelectionChange?: (selection: { end: number; start: number }) => void;
  onSelect?: (candidate: PostComposerMentionCandidate, query: PostComposerMentionQuery) => void;
  query?: string;
} = {}) {
  let inputProps: Record<string, unknown> = {};
  let focusCount = 0;
  const inputRef = { current: { focus: () => focusCount++ } };
  const mentionCandidates: PostComposerMentionCandidateResults = {
    authorProfileId,
    profiles: candidates,
    query,
  };
  let renderer: ReactTestRenderer | null = null;
  let currentBody = body;
  let selection = { start: body.length, end: body.length };
  let selectionToApply: { end: number; start: number } | undefined;
  const render = (
    nextBody = currentBody,
    nextAuthor = authorProfileId,
    nextResults = mentionCandidates,
  ) =>
    createElement(PostComposerMentionInput, {
      authorProfileId: nextAuthor,
      body: nextBody,
      inputRef: inputRef as never,
      mentionCandidates: nextResults,
      onBodyChange: (value) => {
        currentBody = value;
        selectionToApply = undefined;
        onBodyChange(value);
        renderer?.update(render());
      },
      onSelectionChange: (value) => {
        selection = value;
        selectionToApply = undefined;
        onSelectionChange(value);
        renderer?.update(render());
      },
      onSelectMention: (candidate, query) => {
        onSelect(candidate, query);
        currentBody =
          currentBody.slice(0, query.start) +
          candidate.relativeHandle +
          ' ' +
          currentBody.slice(query.end);
        const caret = query.start + candidate.relativeHandle.length + 1;
        selection = { start: caret, end: caret };
        selectionToApply = selection;
        renderer?.update(render());
      },
      renderInput: ({ webProps, ...props }) => {
        inputProps = { ...props, ...webProps };
        return createElement('TextInput', inputProps);
      },
      selection,
      selectionToApply,
    });

  return {
    get focusCount() {
      return focusCount;
    },
    get inputProps() {
      return inputProps;
    },
    render,
    setRenderer(value: ReactTestRenderer) {
      renderer = value;
    },
    get renderer() {
      return renderer;
    },
  };
}

test('shows one query prompt and scopes candidate rows by author and query', async () => {
  const input = renderMentionInput({ body: '@' });
  await act(async () => {
    input.setRenderer(create(input.render()));
  });

  assert.equal(input.renderer?.root.findAllByType('Pressable' as never).length, 0);
  assert.ok(
    input.renderer?.root
      .findAllByType('Text' as never)
      .some((node) => textContent(node) === '검색어를 입력하세요.'),
  );

  const staleByAuthor = renderMentionInput();
  await act(async () => {
    staleByAuthor.setRenderer(create(staleByAuthor.render('@ali', 'profile-other')));
  });
  assert.equal(staleByAuthor.renderer?.root.findAllByType('Pressable' as never).length, 0);

  const staleByQuery = renderMentionInput();
  await act(async () => {
    staleByQuery.setRenderer(create(staleByQuery.render('@bob')));
  });
  assert.equal(staleByQuery.renderer?.root.findAllByType('Pressable' as never).length, 0);
});

test('passes editor selection changes to its controlled owner', async () => {
  const changes: Array<{ body: string }> = [];
  const selections: Array<{ end: number; start: number }> = [];
  const input = renderMentionInput({
    onBodyChange: (body) => changes.push({ body }),
    onSelectionChange: (selection) => selections.push(selection),
  });
  await act(async () => {
    input.setRenderer(create(input.render()));
  });

  await act(async () => {
    (input.inputProps.onSelectionChange as (event: unknown) => void)({
      nativeEvent: { selection: { start: 0, end: 0 } },
    });
  });
  await act(async () => {
    (input.inputProps.onChangeText as (value: string) => void)('x@ali');
  });

  assert.deepEqual(changes, [
    {
      body: 'x@ali',
    },
  ]);
  assert.deepEqual(selections, [{ start: 0, end: 0 }]);
  assert.equal(input.inputProps.selection, undefined);
});

test('selects the highlighted candidate after IME composition and restores the editor caret', async () => {
  const profileAlina: PostComposerMentionCandidate = {
    displayName: '알리나',
    id: 'profile-alina',
    relativeHandle: '@alina',
  };
  const selected: Array<{
    candidate: PostComposerMentionCandidate;
    query: PostComposerMentionQuery;
  }> = [];
  const input = renderMentionInput({
    candidates: [profileAlice, profileAlina],
    onSelect: (candidate, query) => selected.push({ candidate, query }),
  });
  await act(async () => {
    input.setRenderer(create(input.render()));
  });

  let prevented = false;
  await act(async () => {
    (input.inputProps.onKeyPress as (event: unknown) => void)({
      nativeEvent: { isComposing: true, key: 'Enter', keyCode: 229 },
      preventDefault: () => {
        prevented = true;
      },
    });
  });
  assert.equal(prevented, false);
  assert.equal(selected.length, 0);

  await act(async () => {
    (input.inputProps.onKeyPress as (event: unknown) => void)({
      nativeEvent: { key: 'ArrowDown' },
      preventDefault: () => {
        prevented = true;
      },
    });
  });
  assert.equal(prevented, true);
  assert.equal(input.inputProps['aria-activedescendant']?.toString().endsWith('option-1'), true);

  await act(async () => {
    (input.inputProps.onKeyPress as (event: unknown) => void)({
      nativeEvent: { key: 'Enter' },
      preventDefault: () => undefined,
    });
  });
  assert.deepEqual(selected, [
    {
      candidate: profileAlina,
      query: { end: 4, query: 'ali', start: 0 },
    },
  ]);
  assert.deepEqual(input.inputProps.selection, { end: 7, start: 7 });
  assert.equal(input.focusCount, 1);

  await act(async () => {
    input.renderer?.update(
      input.render('@alina ', 'profile-author', {
        authorProfileId: 'profile-author',
        profiles: [profileAlina],
        query: 'ali',
      }),
    );
  });
  assert.deepEqual(input.inputProps.selection, { end: 7, start: 7 });
  assert.equal(input.inputProps['aria-activedescendant'], undefined);
});

test('desktop and mobile body inputs omit observed selection and apply only a one-shot caret', async () => {
  const postComposerProps = {
    author: null,
    authorProfileId: 'profile-author',
    body: '@ali',
    contentWarning: '',
    contentWarningExpanded: false,
    items: [],
    mentionCandidates: {
      authorProfileId: 'profile-author',
      profiles: [profileAlice],
      query: 'ali',
    },
    mentionSearchState: 'ready' as const,
    onBodyChange: () => undefined,
    onContentWarningChange: () => undefined,
    onContentWarningToggle: () => undefined,
    onEmojiAction: () => undefined,
    onExpand: () => undefined,
    onMediaAction: () => undefined,
    onMediaEdit: () => undefined,
    onMediaRemove: () => undefined,
    onMediaRetry: () => undefined,
    onPollAction: () => undefined,
    onSelectionChange: () => undefined,
    onSubmit: () => undefined,
    onVisibilityChange: () => undefined,
    remaining: 500,
    selection: { start: 4, end: 4 },
    sensitiveMedia: false,
    showCWAction: false,
    showEmojiAction: false,
    showMediaAction: false,
    showPollAction: false,
    showSubmit: false,
    surface: 'rail' as const,
    visibility: 'PUBLIC' as const,
  };

  for (const { Component, hostType, platformOS } of [
    { Component: PostComposer, hostType: 'TextInput', platformOS: 'web' },
    {
      Component: MobileFullscreenComposerShellCandidate,
      hostType: 'TextInput',
      platformOS: 'web',
    },
    {
      Component: MobileFullscreenComposerShellCandidate,
      hostType: 'TextInput',
      platformOS: 'ios',
    },
  ] as const) {
    const selections: Array<{ end: number; start: number }> = [];
    const bodies: string[] = [];
    let props = {
      ...postComposerProps,
      body: '@ali',
      onBodyChange: (body: string) => bodies.push(body),
      onSelectionChange: (selection: { end: number; start: number }) => selections.push(selection),
      selection: { start: 4, end: 4 },
      selectionToApply: undefined as { end: number; start: number } | undefined,
    };
    platform.OS = platformOS;
    const element = () =>
      Component === PostComposer
        ? createElement(PostComposer, { ...props, surface: 'rail' })
        : createElement(MobileFullscreenComposerShellCandidate, {
            ...props,
            onOverlayClose: () => undefined,
          });

    let renderer: ReactTestRenderer | null = null;
    const bodyInput = () => renderer?.root.findByType(hostType as never);
    await act(async () => {
      renderer = create(element());
    });
    assert.equal(Object.hasOwn(bodyInput()?.props ?? {}, 'selection'), false);

    const observed = { start: 2, end: 2 };
    await act(async () => {
      (bodyInput()?.props.onSelectionChange as (event: unknown) => void)({
        nativeEvent: { selection: observed },
      });
    });
    assert.deepEqual(selections, [observed]);
    props = { ...props, selection: observed };
    await act(async () => renderer?.update(element()));
    assert.equal(Object.hasOwn(bodyInput()?.props ?? {}, 'selection'), false);

    await act(async () => {
      (bodyInput()?.props.onChangeText as (body: string) => void)('@ali!');
    });
    assert.deepEqual(bodies, ['@ali!']);
    props = { ...props, body: '@ali!', selectionToApply: undefined };
    await act(async () => renderer?.update(element()));
    assert.equal(Object.hasOwn(bodyInput()?.props ?? {}, 'selection'), false);

    const insertionCaret = { start: 7, end: 7 };
    props = { ...props, body: '@alina ', selectionToApply: insertionCaret };
    await act(async () => renderer?.update(element()));
    assert.deepEqual(bodyInput()?.props.selection, insertionCaret);

    await act(async () => {
      (bodyInput()?.props.onSelectionChange as (event: unknown) => void)({
        nativeEvent: { selection: insertionCaret },
      });
    });
    props = { ...props, selection: insertionCaret, selectionToApply: undefined };
    await act(async () => renderer?.update(element()));
    assert.equal(Object.hasOwn(bodyInput()?.props ?? {}, 'selection'), false);

    props = { ...props, selectionToApply: insertionCaret };
    await act(async () => renderer?.update(element()));
    assert.deepEqual(bodyInput()?.props.selection, insertionCaret);
    await act(async () => {
      (bodyInput()?.props.onChangeText as (body: string) => void)('@alina !');
    });
    props = { ...props, body: '@alina !', selectionToApply: undefined };
    await act(async () => renderer?.update(element()));
    assert.equal(Object.hasOwn(bodyInput()?.props ?? {}, 'selection'), false);
    await act(async () => renderer?.unmount());
  }
});

test('shows empty-result feedback without a selection action', async () => {
  const empty = renderMentionInput({ candidates: [] });
  await act(async () => {
    empty.setRenderer(create(empty.render()));
  });
  assert.equal(
    empty.renderer?.root
      .findAllByType('Text' as never)
      .some((node) => textContent(node) === '검색 결과가 없어요.'),
    true,
  );
  assert.equal(empty.renderer?.root.findAllByType('Pressable' as never).length, 0);
});

test('keeps the reply parent scroll pending until the Web viewport can reach it', async () => {
  const originalPlatform = platform.OS;
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrameId = 0;
  globalThis.requestAnimationFrame = (callback) => {
    const id = ++nextFrameId;
    frames.set(id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    if (typeof id === 'number') {
      frames.delete(id);
    }
  };
  platform.OS = 'web';

  const viewport = { clientHeight: 716, scrollHeight: 748, scrollTop: 0 };
  let renderer: ReactTestRenderer | null = null;
  const emitScroll = (requestedTop: number) => {
    viewport.scrollTop = Math.max(
      0,
      Math.min(requestedTop, viewport.scrollHeight - viewport.clientHeight),
    );
    renderer?.root.findByProps({ testID: 'mobile-fullscreen-composer-scroll' }).props.onScroll({
      nativeEvent: {
        contentOffset: { y: viewport.scrollTop },
        contentSize: { height: viewport.scrollHeight, width: 390 },
        layoutMeasurement: { height: viewport.clientHeight, width: 390 },
      },
    });
  };
  const flushFrames = async () => {
    await act(async () => {
      while (frames.size > 0) {
        const pending = [...frames.values()];
        frames.clear();
        for (const callback of pending) {
          callback(0);
        }
      }
    });
  };

  try {
    await act(async () => {
      renderer = create(
        createElement(MobileFullscreenComposerShellCandidate, {
          author: null,
          authorProfileId: 'profile-author',
          beforeEditor: createElement('Text', { testID: 'parent-reply' }, 'Parent reply'),
          body: '',
          contentWarning: '',
          contentWarningExpanded: false,
          items: [],
          mentionCandidates: { authorProfileId: 'profile-author', profiles: [], query: '' },
          mentionSearchState: 'ready',
          mode: 'reply',
          onBodyChange: () => undefined,
          onContentWarningChange: () => undefined,
          onContentWarningToggle: () => undefined,
          onEmojiAction: () => undefined,
          onMediaAction: () => undefined,
          onMediaEdit: () => undefined,
          onMediaRemove: () => undefined,
          onMediaRetry: () => undefined,
          onOverlayClose: () => undefined,
          onPollAction: () => undefined,
          onSelectionChange: () => undefined,
          onSubmit: () => undefined,
          onVisibilityChange: () => undefined,
          remaining: 500,
          selection: { end: 0, start: 0 },
          sensitiveMedia: false,
          visibility: 'PUBLIC',
        }),
        {
          createNodeMock: (element) => {
            if (
              element.type === 'ScrollView' &&
              (element.props as Record<string, unknown>).testID ===
                'mobile-fullscreen-composer-scroll'
            ) {
              return {
                getScrollableNode: () => viewport,
                scrollTo: ({ y }: { y: number }) => emitScroll(y),
              };
            }
            return null;
          },
        },
      );
    });

    const scroll = renderer!.root.findByProps({ testID: 'mobile-fullscreen-composer-scroll' });
    const parentContainer = renderer!.root.findByProps({ testID: 'parent-reply' }).parent!;
    const input = renderer!.root.findByType('TextInput' as never);
    await act(async () => {
      scroll.props.onLayout({ nativeEvent: { layout: { height: 716 } } });
      parentContainer.props.onLayout({ nativeEvent: { layout: { height: 116, y: 0 } } });
      input.props.onFocus();
    });
    const scrollTopBeforeContentGrowth = viewport.scrollTop;
    await flushFrames();

    viewport.scrollHeight = 880;
    await act(async () => {
      scroll.props.onContentSizeChange(390, 880);
    });
    await flushFrames();
    assert.equal(viewport.scrollTop, 116);
    assert.equal(scrollTopBeforeContentGrowth, 0);

    await act(async () => {
      emitScroll(0);
      scroll.props.onLayout({ nativeEvent: { layout: { height: 716 } } });
      scroll.props.onContentSizeChange(390, 880);
    });
    await flushFrames();
    assert.equal(viewport.scrollTop, 0);
  } finally {
    await act(async () => renderer?.unmount());
    platform.OS = originalPlatform;
    globalThis.requestAnimationFrame = originalRequestAnimationFrame;
    globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
  }
});

test('marks only the active candidate aria-selected and moves it with the arrow keys', async () => {
  const profileAlina: PostComposerMentionCandidate = {
    displayName: '알리나',
    id: 'profile-alina',
    relativeHandle: '@alina',
  };
  const input = renderMentionInput({ candidates: [profileAlice, profileAlina] });
  await act(async () => {
    input.setRenderer(create(input.render()));
  });
  const rows = () => input.renderer!.root.findAllByType('Pressable' as never);
  const state = () => rows().map((row) => [row.props['aria-selected'], row.props.highlighted]);
  assert.deepEqual(state(), [
    [true, true],
    [false, false],
  ]);
  assert.equal(
    rows()[0]?.props.nativeID,
    input.inputProps['aria-activedescendant'],
    'aria-activedescendant points at the selected row',
  );

  await act(async () => {
    (input.inputProps.onKeyPress as (event: unknown) => void)({
      nativeEvent: { key: 'ArrowDown' },
      preventDefault: () => undefined,
    });
  });
  assert.deepEqual(state(), [
    [false, false],
    [true, true],
  ]);
  assert.equal(rows()[1]?.props.nativeID, input.inputProps['aria-activedescendant']);
});

test('native visibility picker opens a sheet, applies the chosen option and closes, and dismisses without a change', async () => {
  const originalPlatform = platform.OS;
  platform.OS = 'ios';
  accessibilityEvents.length = 0;
  const changes: string[] = [];
  const triggerNode = { focus: () => undefined };
  let renderer: ReactTestRenderer | null = null;
  try {
    await act(async () => {
      renderer = create(
        createElement(MobileFullscreenComposerShellCandidate, {
          author: null,
          authorProfileId: 'profile-author',
          body: '',
          contentWarning: '',
          contentWarningExpanded: false,
          items: [],
          onBodyChange: () => undefined,
          onContentWarningChange: () => undefined,
          onContentWarningToggle: () => undefined,
          onEmojiAction: () => undefined,
          onMediaAction: () => undefined,
          onMediaEdit: () => undefined,
          onMediaRemove: () => undefined,
          onMediaRetry: () => undefined,
          onOverlayClose: () => undefined,
          onPollAction: () => undefined,
          onSelectionChange: () => undefined,
          onSubmit: () => undefined,
          onVisibilityChange: (value) => changes.push(value),
          remaining: 500,
          selection: { end: 0, start: 0 },
          sensitiveMedia: false,
          visibility: 'UNLISTED',
        }),
        {
          createNodeMock: (element) =>
            (element.props as Record<string, unknown>).accessibilityLabel ===
            '공개 범위: 조용한 공개'
              ? triggerNode
              : null,
        },
      );
    });
    const sheet = () => renderer!.root.findByType('ModalOverlay' as never);
    const trigger = () =>
      renderer!.root.findByProps({ accessibilityLabel: '공개 범위: 조용한 공개' });
    assert.equal(sheet().props.visible, false);

    await act(async () => trigger().props.onPress());
    assert.equal(sheet().props.visible, true);
    assert.equal(sheet().props.presentation, 'sheet');
    assert.equal(sheet().props.accessibilityLabel, '공개 범위');
    assert.equal(textContent(sheet().findByProps({ accessibilityRole: 'header' })), '공개 범위');
    const options = sheet()
      .findAllByType('RadioOption' as never)
      .map((node) => node.props.option as { description?: string; label: string; value: string });
    assert.deepEqual(
      options.map((option) => option.value),
      ['PUBLIC', 'UNLISTED', 'FOLLOWERS', 'DIRECT'],
    );
    assert.ok(options.every((option) => option.label && option.description));
    assert.equal(sheet().findByType('RadioGroup' as never).props.value, 'UNLISTED');
    const list = sheet().findByType('ScrollView' as never);
    assert.equal(list.props.style.flexShrink, 1);
    assert.equal(list.findAllByType('RadioGroup' as never).length, 1);

    await act(async () =>
      sheet()
        .findByType('RadioGroup' as never)
        .props.onChange('DIRECT'),
    );
    assert.deepEqual(changes, ['DIRECT']);
    assert.equal(sheet().props.visible, false);

    await act(async () => trigger().props.onPress());
    assert.equal(sheet().props.visible, true);
    await act(async () => sheet().props.onRequestClose());
    assert.deepEqual(changes, ['DIRECT']);
    assert.equal(sheet().props.visible, false);

    await act(async () => sheet().props.onDismiss());
    assert.deepEqual(accessibilityEvents, [[triggerNode, 'focus']]);
  } finally {
    await act(async () => renderer?.unmount());
    platform.OS = originalPlatform;
  }
});
