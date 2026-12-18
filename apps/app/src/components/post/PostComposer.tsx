import { PostVisibility } from '@kosmo/core/enums';
import { postBodyMaxLength } from '@kosmo/core/validation/post-policy';
import {
  ChartNoAxesColumnIncreasingIcon,
  ChevronDownIcon,
  ExpandIcon,
  ImagePlusIcon,
  SmileIcon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react-native';
import { useEffect, useId, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Circle, Svg } from 'react-native-svg';
import { BottomSheetSurface } from '@/components/ui/BottomSheetSurface';
import { Button } from '@/components/ui/Button';
import { Dropdown } from '@/components/ui/Dropdown';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { MenuItem } from '@/components/ui/MenuItem';
import { ModalOverlay } from '@/components/ui/ModalOverlay';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { RadioGroup, RadioOption } from '@/components/ui/RadioGroup';
import { Separator } from '@/components/ui/Separator';
import { Surface } from '@/components/ui/Surface';
import { Text } from '@/components/ui/Text';
import { TextInput as UiTextInput } from '@/components/ui/TextInput';
import { VisuallyHidden } from '@/components/ui/VisuallyHidden';
import { useElevation, useTheme } from '@/theme/ThemeProvider';
import { borderWidths, space, webScrollbarStyle } from '@/theme/tokens';
import { PostComposerMediaItemsTarget } from './PostComposerMediaItemsTarget';
import { PostComposerMentionInput } from './PostComposerMentionInput';
import { postVisibilityPresentation } from './postVisibilityPresentation';
import type { ReactNode, RefObject } from 'react';
import type { TextInput, ViewProps } from 'react-native';
import type { ComposerMediaItem } from './PostComposerMediaControls';
import type {
  PostComposerMentionCandidate,
  PostComposerMentionCandidateResults,
  PostComposerMentionQuery,
  PostComposerMentionSearchState,
  PostComposerTextSelection,
} from './postComposerState';

const postComposerTargetVisibilityValues = [
  PostVisibility.PUBLIC,
  PostVisibility.UNLISTED,
  PostVisibility.FOLLOWERS,
  PostVisibility.DIRECT,
] as const;

export type PostComposerVisibility = (typeof postComposerTargetVisibilityValues)[number];
export type PostComposerMode = 'edit' | 'post' | 'quote' | 'reply';
export type PostComposerMentionSelection = (
  candidate: PostComposerMentionCandidate,
  query: PostComposerMentionQuery,
) => void;

export type PostComposerProps = Readonly<{
  author: ReactNode;
  authorProfileId?: string;
  beforeEditor?: ReactNode;
  children?: ReactNode;
  body: string;
  bodyRef?: RefObject<TextInput | null>;
  contentWarning: string;
  contentWarningExpanded: boolean;
  expandControlRef?: RefObject<View | null>;
  items: readonly ComposerMediaItem[];
  mentionCandidates?: PostComposerMentionCandidateResults;
  mentionSearchState?: PostComposerMentionSearchState;
  selection: PostComposerTextSelection;
  selectionToApply?: PostComposerTextSelection;
  onSelectMention?: PostComposerMentionSelection;
  onRetryMentionSearch?: () => void;
  onBodyChange: (value: string) => void;
  onSelectionChange: (selection: PostComposerTextSelection) => void;
  onContentWarningChange: (value: string) => void;
  onContentWarningToggle: () => void;
  onEmojiAction: () => void;
  onExpand: () => void;
  onMediaAction: () => void;
  onMediaEdit: (itemId: string, tool: 'alt' | 'sensitive') => void;
  onMediaMove?: (itemId: string, toIndex: number) => void;
  onMediaRemove: (itemId: string) => void;
  onMediaRetry: (itemId: string) => void;
  onPollAction: () => void;
  onSubmit: () => void;
  onVisibilityChange: (value: PostComposerVisibility) => void;
  remaining: number;
  sensitiveMedia: boolean;
  showCWAction?: boolean;
  showEmojiAction?: boolean;
  showMediaAction?: boolean;
  showPollAction?: boolean;
  showSubmit?: boolean;
  submitting?: boolean;
  mode?: PostComposerMode;
  surface: 'overlay' | 'rail';
  visibility: PostComposerVisibility;
}>;

export type MobileFullscreenComposerShellCandidateProps = Omit<
  PostComposerProps,
  'onExpand' | 'showSubmit' | 'surface'
> &
  Readonly<{
    fillContainer?: boolean;
    onOverlayClose: () => void;
    replyContext?: ReactNode;
  }>;

const visibilityOptions = postComposerTargetVisibilityValues.map((value) => ({
  ...postVisibilityPresentation[value],
  value,
}));

const railBodyMaxHeight = 300;
const footerHeight = 64;

function useVisibilityMenu(
  submitting: boolean,
  onVisibilityChange: PostComposerProps['onVisibilityChange'],
) {
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const menuRef = useRef<View>(null);
  const triggerRef = useRef<View>(null);
  useEffect(() => {
    if (submitting) {
      setVisibilityOpen(false);
    }
  }, [submitting]);
  useEffect(() => {
    const menu = menuRef.current as unknown as HTMLElement | null;
    if (Platform.OS !== 'web' || !visibilityOpen || !menu) {
      return;
    }
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="option"]'));
    (items.find((item) => item.getAttribute('aria-selected') === 'true') ?? items[0])?.focus();
    const dismissOutside = (event: Event) => {
      const target = event.target as Node;
      if (
        !menu.contains(target) &&
        !(triggerRef.current as unknown as HTMLElement)?.contains(target)
      ) {
        setVisibilityOpen(false);
      }
    };
    // Escape은 Dropdown이 keyup에서 처리한다. 여기서 먼저 닫으면 keyup이 부모 모달까지 닫는다.
    const onKeyDown = (event: KeyboardEvent) => {
      if (!menu.contains(document.activeElement)) {
        return;
      }
      // 메뉴는 포털이라 Tab이 문서 순서의 엉뚱한 컨트롤로 빠지므로 닫고 트리거로 돌려보낸다.
      if (event.key === 'Tab') {
        event.preventDefault();
        setVisibilityOpen(false);
        triggerRef.current?.focus();
        return;
      }
      const index = items.indexOf(document.activeElement as HTMLElement);
      if ([' ', 'Enter'].includes(event.key) && index >= 0) {
        event.preventDefault();
        event.stopPropagation();
        items[index]?.click();
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        return;
      }
      event.preventDefault();
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
      const option = visibilityOptions[next];
      if (option) {
        onVisibilityChange(option.value);
      }
    };
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onVisibilityChange, visibilityOpen]);
  return { menuRef, setVisibilityOpen, triggerRef, visibilityOpen };
}

const composerCopy: Record<
  PostComposerMode,
  {
    bodyLabel: string;
    submit: string;
    title: string;
  }
> = {
  edit: {
    bodyLabel: '게시글 본문',
    submit: '수정',
    title: '게시글 수정',
  },
  post: {
    bodyLabel: '게시글 본문',
    submit: '게시',
    title: '글쓰기',
  },
  quote: {
    bodyLabel: '인용 게시글 본문',
    submit: '게시',
    title: '글쓰기',
  },
  reply: {
    bodyLabel: '답글 본문',
    submit: '게시',
    title: '글쓰기',
  },
};

const composerPlaceholder = '무슨 일이 일어나고 있나요?';

export function PostComposer({
  author,
  authorProfileId = '',
  beforeEditor,
  body,
  bodyRef,
  children,
  contentWarning,
  contentWarningExpanded,
  expandControlRef,
  items,
  mentionCandidates,
  mentionSearchState,
  selectionToApply,
  onSelectMention = () => undefined,
  onRetryMentionSearch,
  onBodyChange,
  onSelectionChange,
  selection,
  onContentWarningChange,
  onContentWarningToggle,
  onEmojiAction,
  onExpand,
  onMediaAction,
  onMediaEdit,
  onMediaMove,
  onMediaRemove,
  onMediaRetry,
  onPollAction,
  onSubmit,
  onVisibilityChange,
  remaining,
  sensitiveMedia,
  showCWAction = true,
  showEmojiAction = true,
  showMediaAction = true,
  showPollAction = true,
  showSubmit = true,
  submitting = false,
  mode = 'post',
  surface,
  visibility,
}: PostComposerProps) {
  const theme = useTheme();
  const copy = composerCopy[mode];
  const remainingDescriptionId = useId();
  const bodyInputRef = useRef<TextInput>(null);
  const [bodyContentHeight, setBodyContentHeight] = useState(0);
  const [bodyFocused, setBodyFocused] = useState(false);
  const { menuRef, setVisibilityOpen, triggerRef, visibilityOpen } = useVisibilityMenu(
    submitting,
    onVisibilityChange,
  );
  useEffect(() => {
    if (Platform.OS !== 'web') {
      return;
    }
    const input = (bodyRef ?? bodyInputRef).current as unknown as HTMLTextAreaElement | null;
    if (!input) {
      return;
    }
    input.style.height = '0px';
    const height = input.scrollHeight;
    input.style.height = `${height}px`;
    setBodyContentHeight(height);
  }, [body, bodyRef, items.length, surface]);
  const selectedVisibility =
    visibilityOptions.find((option) => option.value === visibility) ?? visibilityOptions[1];
  const hasTrailingContent = children !== undefined && children !== null;
  const disabled =
    submitting ||
    items.some((item) => item.state !== 'ready') ||
    (body.trim().length === 0 && items.length === 0) ||
    remaining < 0;
  const mediaGallery = (
    <PostComposerMediaItemsTarget
      compact={surface === 'rail'}
      disabled={submitting}
      media={items}
      onEdit={onMediaEdit}
      onMove={onMediaMove}
      onRemove={onMediaRemove}
      onRetry={(item) => onMediaRetry(item.key)}
      sensitiveMedia={sensitiveMedia}
    />
  );
  const unifiedOverlayScroll = surface === 'overlay';
  const editorContent = (
    <View
      style={[
        styles.content,
        items.length === 0 && !hasTrailingContent ? styles.textContent : null,
        surface === 'overlay' ? styles.overlayContent : null,
      ]}
    >
      <PostComposerMentionInput
        authorProfileId={authorProfileId}
        body={body}
        disabled={submitting}
        grow={items.length === 0 && !hasTrailingContent}
        inputRef={bodyRef ?? bodyInputRef}
        mentionCandidates={mentionCandidates}
        mentionSearchState={mentionSearchState}
        selectionToApply={selectionToApply}
        onBodyChange={onBodyChange}
        onSelectionChange={onSelectionChange}
        onSelectMention={onSelectMention}
        onRetryMentionSearch={onRetryMentionSearch}
        renderInput={(mentionInput) => {
          return (
            <Surface radius={12} tone="elevated">
              <UiTextInput
                {...mentionInput.webProps}
                accessibilityLabel={copy.bodyLabel}
                aria-describedby={Platform.OS === 'web' ? remainingDescriptionId : undefined}
                aria-invalid={Platform.OS === 'web' ? false : undefined}
                editable={!submitting}
                multiline
                onBlur={() => setBodyFocused(false)}
                onChange={(event) => {
                  if (Platform.OS === 'web') {
                    const input = event.currentTarget as unknown as HTMLTextAreaElement | null;
                    if (!input) {
                      return;
                    }
                    input.style.height = '0px';
                    const height = input.scrollHeight;
                    input.style.height = `${height}px`;
                    setBodyContentHeight(height);
                  }
                }}
                onChangeText={mentionInput.onChangeText}
                onContentSizeChange={(event) =>
                  setBodyContentHeight(Math.ceil(event.nativeEvent.contentSize.height))
                }
                onFocus={() => setBodyFocused(true)}
                onKeyPress={mentionInput.onKeyPress}
                onSelectionChange={mentionInput.onSelectionChange}
                placeholder={composerPlaceholder}
                ref={bodyRef ?? bodyInputRef}
                scrollEnabled={surface === 'rail' && bodyContentHeight > railBodyMaxHeight}
                style={[
                  styles.bodyInput,
                  hasTrailingContent
                    ? styles.trailingContentBody
                    : items.length > 0
                      ? styles.mediaBody
                      : styles.textBody,
                  surface === 'rail' ? styles.railBody : null,
                  surface === 'overlay' && items.length === 0 && !hasTrailingContent
                    ? styles.overlayTextBody
                    : null,
                  bodyContentHeight > 0 ? { height: bodyContentHeight } : null,
                ]}
                {...(mentionInput.selection ? { selection: mentionInput.selection } : {})}
                value={body}
                variant="contentM"
              />
            </Surface>
          );
        }}
        selection={selection}
      />
      {children}
      {surface === 'overlay' ? mediaGallery : null}
    </View>
  );
  const visibilityControl = (
    <View
      style={[
        styles.visibilityControl,
        surface === 'overlay' ? styles.overlayVisibilityControl : null,
      ]}
    >
      {surface === 'overlay' ? <Separator /> : null}
      <PressableSurface
        ref={triggerRef}
        aria-expanded={visibilityOpen && !submitting}
        accessibilityLabel={`공개 범위: ${selectedVisibility.label}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: visibilityOpen && !submitting }}
        background={surface === 'overlay' ? 'elevated' : 'surface'}
        border={surface === 'overlay' ? undefined : 'default'}
        disabled={submitting}
        disabledAppearance="none"
        focusIndicator={surface === 'overlay' ? 'inset' : 'ring'}
        onPress={() => setVisibilityOpen((open) => !open)}
        radius={surface === 'overlay' ? 0 : 8}
        style={surface === 'overlay' ? styles.mobileVisibility : styles.visibilityTrigger}
      >
        {surface === 'overlay' ? (
          <>
            <Text tone="secondary" variant="copyM">
              공개 범위
            </Text>
            <View style={styles.mobileVisibilityValue}>
              <Text variant="labelM">{selectedVisibility.label}</Text>
              <Icon icon={ChevronDownIcon} size={16} />
            </View>
          </>
        ) : (
          <>
            <Icon icon={selectedVisibility.icon} size={16} />
            <Text numberOfLines={1} variant="labelM">
              {selectedVisibility.label}
            </Text>
          </>
        )}
      </PressableSurface>
      {surface === 'overlay' ? <Separator /> : null}
      <VisibilityMenu
        open={visibilityOpen && !submitting}
        alignRight={surface === 'overlay'}
        openAbove={surface === 'overlay'}
        menuRef={menuRef}
        triggerRef={triggerRef}
        onDismiss={(restoreFocus) => {
          setVisibilityOpen(false);
          if (restoreFocus) {
            triggerRef.current?.focus();
          }
        }}
        onChange={(value) => {
          onVisibilityChange(value);
          setVisibilityOpen(false);
          triggerRef.current?.focus();
        }}
        value={visibility}
      />
    </View>
  );
  const editorFooter = (
    <Surface
      corners="bottom"
      radius={12}
      style={surface === 'overlay' ? styles.overlayFooter : null}
      testID="post-composer-footer"
      tone="elevated"
    >
      {surface === 'overlay' ? null : <Separator />}
      <View style={[styles.footer, surface === 'overlay' ? styles.overlayFooterRow : null]}>
        <View style={styles.tools}>
          {showMediaAction ? (
            <ComposerTool
              accessibilityLabel={`이미지 추가, ${4 - items.length}개 더 선택 가능`}
              disabled={submitting}
              onPress={onMediaAction}
            >
              <Icon icon={ImagePlusIcon} size={20} />
            </ComposerTool>
          ) : null}
          {showPollAction ? (
            <ComposerTool
              accessibilityLabel="투표 추가"
              disabled={submitting}
              onPress={onPollAction}
            >
              <Icon icon={ChartNoAxesColumnIncreasingIcon} size={20} />
            </ComposerTool>
          ) : null}
          {showCWAction ? (
            <ComposerTool
              accessibilityLabel={`콘텐츠 경고 ${contentWarningExpanded ? '끄기' : '켜기'}`}
              disabled={submitting}
              onPress={onContentWarningToggle}
              selected={contentWarningExpanded}
            >
              <Icon icon={TriangleAlertIcon} size={20} />
            </ComposerTool>
          ) : null}
          {showEmojiAction ? (
            <ComposerTool
              accessibilityLabel="이모지 추가"
              disabled={submitting}
              onPress={onEmojiAction}
            >
              <Icon icon={SmileIcon} size={20} />
            </ComposerTool>
          ) : null}
        </View>
        <View style={styles.submit}>
          <Text
            accessibilityRole={'status' as never}
            accessibilityLabel={`남은 글자 수 ${remaining.toLocaleString('ko-KR')}자`}
            accessibilityLiveRegion="polite"
            style={styles.remaining}
            tone={remaining < 0 ? 'danger' : 'secondary'}
            variant="copyS"
          >
            {remaining.toLocaleString('ko-KR')}
          </Text>
          <VisuallyHidden nativeID={remainingDescriptionId}>
            남은 글자 수 {remaining.toLocaleString('ko-KR')}자
          </VisuallyHidden>
          {surface === 'overlay' ? <ProgressRing remaining={remaining} /> : null}
          {showSubmit ? (
            <Button
              accessibilityLabel={
                mode === 'post'
                  ? undefined
                  : submitting
                    ? mode === 'edit'
                      ? '수정 중'
                      : '게시 중'
                    : mode === 'edit'
                      ? '수정'
                      : mode === 'reply'
                        ? '답글 게시'
                        : '인용 게시'
              }
              disabled={disabled}
              loading={submitting}
              loadingText={mode === 'post' ? undefined : mode === 'edit' ? '수정 중' : '게시 중'}
              onPress={onSubmit}
              size="compact"
            >
              {copy.submit}
            </Button>
          ) : null}
        </View>
      </View>
    </Surface>
  );
  const editor = (
    <Surface
      border={
        surface === 'overlay'
          ? undefined
          : bodyFocused && surface === 'rail'
            ? 'primary'
            : 'default'
      }
      radius={12}
      style={[styles.editor, styles.desktopEditor]}
      testID="post-composer-editor"
      tone="elevated"
    >
      <View style={[styles.header, surface === 'overlay' ? styles.overlayHeader : null]}>
        {surface === 'overlay' ? (
          <View style={styles.overlayAuthor} testID="post-composer-author">
            {author}
          </View>
        ) : null}
        {surface === 'rail' && mode !== 'edit' ? visibilityControl : null}
        {surface === 'rail' ? (
          <IconButton
            accessibilityLabel="Composer 확장"
            controlRef={expandControlRef}
            disabled={submitting}
            onPress={onExpand}
            size={40}
          >
            <Icon icon={ExpandIcon} size={20} />
          </IconButton>
        ) : null}
      </View>

      {contentWarningExpanded ? (
        <View style={styles.contentWarning}>
          <ContentWarningField
            disabled={submitting}
            onChangeText={onContentWarningChange}
            value={contentWarning}
          />
        </View>
      ) : null}

      {unifiedOverlayScroll ? (
        <View style={styles.desktopScroll}>{editorContent}</View>
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          scrollEnabled={false}
          style={[
            styles.desktopScroll,
            Platform.OS === 'web' ? webScrollbarStyle(theme.borderStrong, false) : null,
          ]}
          testID="post-composer-scroll"
        >
          {editorContent}
        </ScrollView>
      )}

      {surface === 'rail' && items.length > 0 ? (
        <View style={styles.railMedia}>{mediaGallery}</View>
      ) : null}

      {unifiedOverlayScroll ? null : editorFooter}
    </Surface>
  );

  return (
    <Surface
      accessibilityLabel={Platform.OS === 'web' ? undefined : copy.title}
      style={[
        styles.root,
        surface === 'rail' ? styles.rail : styles.overlay,
        surface === 'overlay' ? styles.overlayRoot : null,
        surface === 'overlay' && Platform.OS === 'web' ? styles.webOverlay : null,
      ]}
      testID="post-composer-target"
      tone={surface === 'overlay' ? 'elevated' : 'canvas'}
    >
      {unifiedOverlayScroll ? (
        <>
          <ScrollView
            contentContainerStyle={styles.overlayScrollContent}
            keyboardShouldPersistTaps="handled"
            style={[
              styles.overlayScroll,
              Platform.OS === 'web' ? webScrollbarStyle(theme.borderStrong) : null,
            ]}
            testID="post-composer-scroll"
          >
            {beforeEditor}
            {editor}
          </ScrollView>
          {mode !== 'edit' ? visibilityControl : null}
          {editorFooter}
        </>
      ) : (
        <>
          {beforeEditor}
          <View style={styles.authorLayer}>{author}</View>
          {editor}
        </>
      )}
    </Surface>
  );
}

export function MobileFullscreenComposerShellCandidate({
  author,
  authorProfileId = '',
  beforeEditor,
  body,
  bodyRef,
  children,
  contentWarning,
  contentWarningExpanded,
  fillContainer = false,
  items,
  mentionCandidates,
  mentionSearchState,
  selectionToApply,
  onSelectionChange,
  onBodyChange,
  onContentWarningChange,
  onContentWarningToggle,
  onEmojiAction,
  onMediaAction,
  onMediaEdit,
  onMediaMove,
  onMediaRemove,
  onMediaRetry,
  onOverlayClose,
  onSelectMention = () => undefined,
  onRetryMentionSearch,
  selection,
  onPollAction,
  onSubmit,
  onVisibilityChange,
  replyContext,
  remaining,
  sensitiveMedia,
  showCWAction = true,
  showEmojiAction = true,
  showMediaAction = true,
  showPollAction = true,
  submitting = false,
  mode = 'post',
  visibility,
}: MobileFullscreenComposerShellCandidateProps) {
  const copy = composerCopy[mode];
  const remainingDescriptionId = useId();
  const bodyInputRef = useRef<TextInput>(null);
  const scrollRef = useRef<ScrollView>(null);
  const initialScrollFrameRef = useRef<number | null>(null);
  const initialScrollPendingRef = useRef(
    mode === 'reply' && beforeEditor !== undefined && beforeEditor !== null,
  );
  const parentOffsetRef = useRef<number | null>(null);
  const [bodyContentHeight, setBodyContentHeight] = useState(0);
  const [bodyFocused, setBodyFocused] = useState(false);
  const [scrollViewportHeight, setScrollViewportHeight] = useState(0);
  const hasMedia = items.length > 0;
  const hasTrailingContent = (children !== undefined && children !== null) || hasMedia;
  const hasParent = beforeEditor !== undefined && beforeEditor !== null;
  const isReplyShell = mode === 'reply' && hasParent;
  const shouldAutoSizeBody = Platform.OS === 'web';
  const bodyUsesTrailingContentLayout =
    hasTrailingContent || (shouldAutoSizeBody && bodyContentHeight > 0);
  const { menuRef, setVisibilityOpen, triggerRef, visibilityOpen } = useVisibilityMenu(
    submitting,
    onVisibilityChange,
  );
  useEffect(() => {
    if (!shouldAutoSizeBody || bodyContentHeight > 0) {
      return;
    }
    const input = (bodyRef ?? bodyInputRef).current as unknown as HTMLTextAreaElement | null;
    if (!input) {
      return;
    }
    const availableHeight = input.clientHeight;
    // Setting the textarea to zero height can clamp the outer scroll position.
    const scrollNode = scrollRef.current?.getScrollableNode() as unknown as HTMLElement | null;
    const scrollTop = scrollNode?.scrollTop;
    input.style.height = '0px';
    const height = input.scrollHeight;
    const overflowing = height >= availableHeight;
    input.style.height = overflowing ? `${height}px` : 'auto';
    if (scrollNode && scrollTop !== undefined) {
      scrollNode.scrollTop = scrollTop;
    }
    setBodyContentHeight(overflowing ? height : 0);
  }, [body, bodyContentHeight, bodyRef, shouldAutoSizeBody]);
  const selectedVisibility =
    visibilityOptions.find((option) => option.value === visibility) ?? visibilityOptions[1];
  const disabled =
    submitting ||
    items.some((item) => item.state !== 'ready') ||
    (body.trim().length === 0 && items.length === 0) ||
    remaining < 0;
  const scrollToBody = () => {
    const offset = parentOffsetRef.current;
    if (!isReplyShell || offset === null) {
      return;
    }
    if (Platform.OS === 'web') {
      const scrollNode = scrollRef.current?.getScrollableNode() as unknown as HTMLElement | null;
      if (!scrollNode || offset > scrollNode.scrollHeight - scrollNode.clientHeight) {
        return;
      }
      scrollRef.current?.scrollTo({ animated: false, y: offset });
      if (Math.abs(scrollNode.scrollTop - offset) <= 1) {
        initialScrollPendingRef.current = false;
      }
      return;
    }
    scrollRef.current?.scrollTo({ animated: false, y: offset });
  };
  const scheduleInitialScroll = () => {
    if (initialScrollFrameRef.current !== null) {
      cancelAnimationFrame(initialScrollFrameRef.current);
    }
    initialScrollFrameRef.current = requestAnimationFrame(() => {
      initialScrollFrameRef.current = null;
      if (initialScrollPendingRef.current) {
        scrollToBody();
      }
    });
  };
  const handleParentLayout = (event: {
    nativeEvent: { layout: { height: number; y: number } };
  }) => {
    if (!hasParent) {
      return;
    }
    const offset = event.nativeEvent.layout.y + event.nativeEvent.layout.height;
    parentOffsetRef.current = offset;
    if (initialScrollPendingRef.current) {
      scheduleInitialScroll();
    }
  };
  const bodySection = (
    <View
      style={[
        styles.mobileComposerBody,
        hasMedia ? styles.mobileComposerBodyWithMedia : null,
        isReplyShell && !hasMedia ? { minHeight: Math.max(160, scrollViewportHeight) } : null,
      ]}
      testID="mobile-composer-body"
    >
      {!isReplyShell ? beforeEditor : null}
      <View style={styles.authorLayer}>{author}</View>
      {bodyFocused && mode === 'reply' && replyContext ? (
        <View style={styles.mobileReplyContext}>{replyContext}</View>
      ) : null}
      {contentWarningExpanded ? (
        <ContentWarningField
          disabled={submitting}
          onChangeText={onContentWarningChange}
          value={contentWarning}
        />
      ) : null}
      <PostComposerMentionInput
        authorProfileId={authorProfileId}
        body={body}
        disabled={submitting}
        grow={!bodyUsesTrailingContentLayout}
        inputRef={bodyRef ?? bodyInputRef}
        mentionCandidates={mentionCandidates}
        mentionSearchState={mentionSearchState}
        selectionToApply={selectionToApply}
        onBodyChange={onBodyChange}
        onSelectionChange={onSelectionChange}
        onSelectMention={onSelectMention}
        onRetryMentionSearch={onRetryMentionSearch}
        renderInput={(mentionInput) => {
          return (
            <Surface
              radius={12}
              tone="canvas"
              style={[
                styles.mobileBody,
                bodyUsesTrailingContentLayout ? styles.mobileTrailingContentBody : null,
                shouldAutoSizeBody && bodyContentHeight > 0 ? { height: bodyContentHeight } : null,
              ]}
            >
              <UiTextInput
                {...mentionInput.webProps}
                accessibilityLabel={copy.bodyLabel}
                aria-describedby={Platform.OS === 'web' ? remainingDescriptionId : undefined}
                editable={!submitting}
                multiline
                onBlur={() => {
                  setBodyFocused(false);
                }}
                onChange={(event) => {
                  if (shouldAutoSizeBody) {
                    const input = event.currentTarget as unknown as HTMLTextAreaElement | null;
                    if (!input) {
                      return;
                    }
                    const availableHeight = input.clientHeight;
                    // Setting the textarea to zero height can clamp the outer scroll position.
                    const scrollNode =
                      scrollRef.current?.getScrollableNode() as unknown as HTMLElement | null;
                    const scrollTop = scrollNode?.scrollTop;
                    input.style.height = '0px';
                    const height = input.scrollHeight;
                    const overflowing = height >= availableHeight;
                    input.style.height = overflowing ? `${height}px` : 'auto';
                    if (scrollNode && scrollTop !== undefined) {
                      scrollNode.scrollTop = scrollTop;
                    }
                    setBodyContentHeight(overflowing ? height : 0);
                  }
                }}
                onChangeText={mentionInput.onChangeText}
                onContentSizeChange={(event) =>
                  shouldAutoSizeBody &&
                  setBodyContentHeight(Math.ceil(event.nativeEvent.contentSize.height))
                }
                onFocus={() => {
                  setBodyFocused(true);
                  scrollToBody();
                }}
                onKeyPress={mentionInput.onKeyPress}
                onPressIn={scrollToBody}
                onSelectionChange={mentionInput.onSelectionChange}
                placeholder={composerPlaceholder}
                ref={bodyRef ?? bodyInputRef}
                // Let the outer ScrollView keep the caret above the keyboard.
                scrollEnabled={
                  shouldAutoSizeBody && !bodyUsesTrailingContentLayout ? undefined : false
                }
                {...(mentionInput.selection ? { selection: mentionInput.selection } : {})}
                style={[
                  styles.mobileBodyInput,
                  bodyUsesTrailingContentLayout ? styles.mobileTrailingContentBody : null,
                ]}
                value={body}
                variant="contentM"
                {...(Platform.OS === 'web' ? { onPointerDown: scrollToBody } : {})}
              />
            </Surface>
          );
        }}
        selection={selection}
      />
      {children}
    </View>
  );
  const visibilityControl = (
    <View style={styles.mobileVisibilityControl}>
      <Separator />
      <PressableSurface
        ref={triggerRef}
        aria-expanded={visibilityOpen && !submitting}
        accessibilityLabel={`공개 범위: ${selectedVisibility.label}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: visibilityOpen && !submitting }}
        background="canvas"
        disabled={submitting}
        disabledAppearance="none"
        focusIndicator="inset"
        onPress={() => setVisibilityOpen((open) => !open)}
        style={styles.mobileVisibility}
      >
        <Text tone="secondary" variant="copyM">
          공개 범위
        </Text>
        <View style={styles.mobileVisibilityValue}>
          <Text variant="labelM">{selectedVisibility.label}</Text>
          <Icon icon={ChevronDownIcon} size={16} />
        </View>
      </PressableSurface>
      <Separator />
      <VisibilityMenu
        open={visibilityOpen && !submitting}
        alignRight
        menuRef={menuRef}
        triggerRef={triggerRef}
        onDismiss={(restoreFocus) => {
          setVisibilityOpen(false);
          if (restoreFocus) {
            triggerRef.current?.focus();
          }
        }}
        onChange={(value) => {
          onVisibilityChange(value);
          setVisibilityOpen(false);
          triggerRef.current?.focus();
        }}
        value={visibility}
      />
    </View>
  );
  const mediaShelf = hasMedia ? (
    <View style={styles.mobileMediaShelf} testID="mobile-composer-media-shelf">
      <PostComposerMediaItemsTarget
        disabled={submitting}
        media={items}
        onEdit={onMediaEdit}
        onMove={onMediaMove}
        onRemove={onMediaRemove}
        onRetry={(item) => onMediaRetry(item.key)}
        sensitiveMedia={sensitiveMedia}
      />
    </View>
  ) : null;
  const editorContent = (
    <View
      style={[
        styles.mobileComposerEditorContent,
        isReplyShell && hasMedia ? { minHeight: Math.max(160, scrollViewportHeight) } : null,
      ]}
    >
      {bodySection}
      {mediaShelf}
    </View>
  );
  return (
    <Surface
      accessibilityLabel={Platform.OS === 'web' ? undefined : copy.title}
      style={[
        styles.mobileShell,
        fillContainer ? styles.mobileShellFill : null,
        Platform.OS === 'web' ? styles.mobileShellWeb : null,
      ]}
      testID="mobile-fullscreen-composer-candidate"
      tone="canvas"
    >
      <View>
        <View style={styles.mobileHeader}>
          <View style={styles.mobileLeadingSlot}>
            <IconButton
              accessibilityLabel={`${copy.title} 닫기`}
              disabled={submitting}
              onPress={() => onOverlayClose()}
              size={44}
            >
              <Icon icon={XIcon} size={24} />
            </IconButton>
          </View>
          <Text style={styles.mobileTitle} variant="headingS">
            {copy.title}
          </Text>
          <View style={styles.mobileTrailingSlot}>
            <Button
              accessibilityLabel={
                submitting && mode !== 'post'
                  ? mode === 'edit'
                    ? '수정 중'
                    : '게시 중'
                  : undefined
              }
              disabled={disabled}
              loading={submitting}
              loadingText={mode === 'post' ? undefined : mode === 'edit' ? '수정 중' : '게시 중'}
              onPress={onSubmit}
              style={styles.mobileSubmitButton}
            >
              {copy.submit}
            </Button>
          </View>
        </View>
        <Separator />
      </View>

      {!isReplyShell && mode !== 'edit' ? visibilityControl : null}
      <ScrollView
        ref={scrollRef}
        scrollEventThrottle={isReplyShell ? 1 : undefined}
        contentContainerStyle={styles.mobileScrollContent}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          if (initialScrollPendingRef.current) {
            scheduleInitialScroll();
          }
        }}
        onLayout={(event) => {
          const { height } = event.nativeEvent.layout;
          setScrollViewportHeight(height);
          if (initialScrollPendingRef.current) {
            scheduleInitialScroll();
          }
        }}
        onScroll={(event) => {
          const offset = parentOffsetRef.current;
          if (
            initialScrollPendingRef.current &&
            offset !== null &&
            Math.abs(event.nativeEvent.contentOffset.y - offset) <= 1
          ) {
            initialScrollPendingRef.current = false;
          }
        }}
        style={styles.mobileScroll}
        testID="mobile-fullscreen-composer-scroll"
      >
        {isReplyShell ? (
          <View onLayout={handleParentLayout} style={styles.mobileParentContainer}>
            {beforeEditor}
          </View>
        ) : null}
        {isReplyShell ? visibilityControl : null}
        {editorContent}
      </ScrollView>

      <View testID="mobile-composer-footer">
        <Separator />
        <View style={styles.mobileFooter}>
          <View style={styles.tools}>
            {showMediaAction ? (
              <ComposerTool
                accessibilityLabel={`이미지 추가, ${4 - items.length}개 더 선택 가능`}
                disabled={submitting}
                onPress={onMediaAction}
              >
                <Icon icon={ImagePlusIcon} size={20} />
              </ComposerTool>
            ) : null}
            {showPollAction ? (
              <ComposerTool
                accessibilityLabel="투표 추가"
                disabled={submitting}
                onPress={onPollAction}
              >
                <Icon icon={ChartNoAxesColumnIncreasingIcon} size={20} />
              </ComposerTool>
            ) : null}
            {showCWAction ? (
              <ComposerTool
                accessibilityLabel={`콘텐츠 경고 ${contentWarningExpanded ? '끄기' : '켜기'}`}
                disabled={submitting}
                onPress={onContentWarningToggle}
                selected={contentWarningExpanded}
              >
                <Icon icon={TriangleAlertIcon} size={20} />
              </ComposerTool>
            ) : null}
            {showEmojiAction ? (
              <ComposerTool
                accessibilityLabel="이모지 추가"
                disabled={submitting}
                onPress={onEmojiAction}
              >
                <Icon icon={SmileIcon} size={20} />
              </ComposerTool>
            ) : null}
          </View>
          <View style={styles.submit}>
            <Text
              role={Platform.OS === 'web' ? 'status' : undefined}
              accessibilityLabel={`남은 글자 수 ${remaining.toLocaleString('ko-KR')}자`}
              accessibilityLiveRegion="polite"
              style={styles.remaining}
              tone={remaining < 0 ? 'danger' : 'secondary'}
              variant="copyS"
            >
              {remaining.toLocaleString('ko-KR')}
            </Text>
            <VisuallyHidden nativeID={remainingDescriptionId}>
              남은 글자 수 {remaining.toLocaleString('ko-KR')}자
            </VisuallyHidden>
            <ProgressRing remaining={remaining} />
          </View>
        </View>
      </View>
    </Surface>
  );
}

function ProgressRing({ remaining }: { remaining: number }) {
  const theme = useTheme();
  const usedRatio = Math.min(1, Math.max(0, (postBodyMaxLength - remaining) / postBodyMaxLength));
  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  const color =
    remaining <= 0
      ? theme.feedbackDangerText
      : remaining <= 100
        ? theme.feedbackWarningBorder
        : theme.stateSelectedBorder;

  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={styles.progressRing}
      testID="post-composer-progress-ring"
    >
      <Svg height={20} viewBox="0 0 20 20" width={20}>
        <Circle
          cx={10}
          cy={10}
          fill="none"
          r={radius}
          stroke={theme.borderSubtle}
          strokeWidth={2}
        />
        <Circle
          cx={10}
          cy={10}
          fill="none"
          r={radius}
          stroke={color}
          strokeDasharray={[circumference, circumference]}
          strokeDashoffset={circumference * (1 - usedRatio)}
          strokeLinecap="round"
          strokeWidth={2}
          transform="rotate(-90 10 10)"
        />
      </Svg>
    </View>
  );
}

const visibilityMenuWidth = 280;

function VisibilityMenu({
  alignRight = false,
  open,
  openAbove = false,
  menuRef,
  onChange,
  onDismiss,
  triggerRef,
  value,
}: {
  alignRight?: boolean;
  open: boolean;
  openAbove?: boolean;
  menuRef: RefObject<View | null>;
  onChange: (value: PostComposerVisibility) => void;
  onDismiss: (restoreFocus: boolean) => void;
  triggerRef: RefObject<View | null>;
  value: PostComposerVisibility;
}) {
  const { width: windowWidth } = useWindowDimensions();
  if (Platform.OS !== 'web') {
    return (
      <VisibilitySheet
        open={open}
        triggerRef={triggerRef}
        value={value}
        onChange={onChange}
        onDismiss={onDismiss}
      />
    );
  }
  // 가장 긴 설명이 한 줄에 들어가는 너비다. 좁은 화면에서는 뷰포트 안으로 줄인다.
  const menuWidth = Math.min(visibilityMenuWidth, windowWidth - space[8] * 2);
  return (
    <Dropdown
      accessibilityLabel="공개 범위 선택"
      anchorInset={alignRight ? -space[16] : 0}
      horizontalPlacement={alignRight ? 'end' : 'start'}
      minWidth={menuWidth}
      onRequestClose={(reason) => onDismiss(reason === 'escape')}
      open={open}
      triggerRef={triggerRef}
      verticalOffset={openAbove ? borderWidths[1] : space[4]}
      verticalPlacement={openAbove ? 'before' : 'after'}
    >
      {(maxHeight) => (
        <Surface
          border="default"
          elevation="floating"
          radius={12}
          ref={menuRef}
          style={[styles.visibilityMenu, { maxHeight, width: menuWidth }]}
          tone="elevated"
        >
          {/* 높이가 제한돼 스크롤되면 키보드로 닿아야 하므로 스크롤 영역 자체가 포커스 가능한 listbox가 된다. */}
          <ScrollView
            accessibilityLabel="공개 범위 선택"
            keyboardShouldPersistTaps="handled"
            tabIndex={0}
            {...({ role: 'listbox' } as unknown as Pick<ViewProps, 'role'>)}
          >
            {visibilityOptions.map((option) => (
              <MenuItem
                accessibilityLabel={option.label}
                description={option.description}
                key={option.value}
                leading={
                  <View style={styles.visibilityOptionIcon}>
                    <Icon icon={option.icon} size={16} tone="secondary" />
                  </View>
                }
                onPress={() => onChange(option.value)}
                presentation="popover"
                role="option"
                selected={option.value === value}
                title={option.label}
              />
            ))}
          </ScrollView>
        </Surface>
      )}
    </Dropdown>
  );
}

function VisibilitySheet({
  onChange,
  onDismiss,
  open,
  triggerRef,
  value,
}: {
  onChange: (value: PostComposerVisibility) => void;
  onDismiss: (restoreFocus: boolean) => void;
  open: boolean;
  triggerRef: RefObject<View | null>;
  value: PostComposerVisibility;
}) {
  const elevation = useElevation();
  const insets = useSafeAreaInsets();
  return (
    <ModalOverlay
      accessibilityLabel="공개 범위"
      backdropAccessibilityLabel="공개 범위 닫기"
      dismissDisabled={!open}
      onRequestClose={() => onDismiss(false)}
      // 시트가 닫힌 뒤 스크린 리더 포커스를 열었던 트리거로 돌려보낸다.
      onDismiss={() => {
        if (triggerRef.current) {
          AccessibilityInfo.sendAccessibilityEvent(triggerRef.current, 'focus');
        }
      }}
      presentation="sheet"
      role="dialog"
      visible={open}
    >
      <BottomSheetSurface
        closeDisabled={!open}
        onClose={() => onDismiss(false)}
        style={[elevation.overlay, { paddingBottom: insets.bottom + space[8] }]}
      >
        <Text accessibilityRole="header" style={styles.visibilitySheetTitle} variant="headingS">
          공개 범위
        </Text>
        {/* 시트 높이가 화면으로 제한되므로 큰 글자 크기에서도 아래 항목에 닿도록 목록만 스크롤한다. */}
        <ScrollView style={styles.visibilitySheetList}>
          <RadioGroup
            accessibilityLabel="공개 범위 선택"
            disabled={!open}
            value={value}
            onChange={(next) => {
              if (open) {
                onChange(next);
              }
            }}
          >
            {visibilityOptions.map((option) => (
              <RadioOption
                key={option.value}
                option={{
                  description: option.description,
                  label: option.label,
                  value: option.value,
                }}
              />
            ))}
          </RadioGroup>
        </ScrollView>
      </BottomSheetSurface>
    </ModalOverlay>
  );
}

export function ComposerTool({
  accessibilityLabel,
  children,
  disabled,
  onPress,
  selected,
}: {
  accessibilityLabel: string;
  children: ReactNode;
  disabled: boolean;
  onPress: () => void;
  selected?: boolean;
}) {
  return (
    <IconButton
      accessibilityLabel={accessibilityLabel}
      accessibilityState={selected === undefined ? undefined : { selected }}
      aria-pressed={selected}
      background={selected ? 'selected' : undefined}
      disabled={disabled}
      onPress={onPress}
      size={32}
    >
      {children}
    </IconButton>
  );
}

function ContentWarningField({
  disabled,
  onChangeText,
  value,
}: {
  disabled: boolean;
  onChangeText: (value: string) => void;
  value: string;
}) {
  return (
    <Surface border={disabled ? 'disabled' : 'default'} tone={disabled ? 'disabled' : 'surface'}>
      <UiTextInput
        accessibilityLabel="콘텐츠 경고"
        editable={!disabled}
        onChangeText={onChangeText}
        placeholder="경고 문구를 입력하세요"
        style={styles.contentWarningInput}
        value={value}
      />
    </Surface>
  );
}

const styles = StyleSheet.create({
  authorLayer: { position: 'relative', zIndex: 20 },
  bodyInput: {
    paddingHorizontal: space[12],
    paddingVertical: space[8],
    textAlignVertical: 'top',
  },
  content: { gap: space[12], paddingHorizontal: space[12] },
  contentWarning: { paddingBottom: space[12] },
  // 테두리는 Surface가 그리고 입력은 그 바깥 가장자리까지 덮는다. 높이와 글자 위치를 main과 맞추기 위해서다.
  contentWarningInput: {
    margin: -borderWidths[1],
    minHeight: 44,
    paddingHorizontal: space[12] + borderWidths[1],
    paddingVertical: space[8] + borderWidths[1],
  },
  editor: { overflow: 'visible' },
  overlayAuthor: { flex: 1, minWidth: 0 },
  overlayContent: { minHeight: 0 },
  overlayFooter: { marginHorizontal: -space[16] },
  overlayFooterRow: { height: footerHeight },
  overlayHeader: { paddingHorizontal: space[0] },
  overlayRoot: { gap: space[0], paddingBottom: space[0] },
  overlayVisibilityControl: { marginHorizontal: -space[16] },
  overlayTextBody: { minHeight: 80 },
  // 위쪽 구분선 1px이 따로 붙는 푸터는 그만큼 낮춰 전체 높이를 64로 맞춘다.
  footer: {
    alignItems: 'center',
    flexDirection: 'row',
    height: footerHeight - borderWidths[1],
    justifyContent: 'space-between',
    padding: space[12],
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    height: 64,
    justifyContent: 'space-between',
    padding: space[12],
    zIndex: 10,
  },
  mediaBody: { minHeight: 100 },
  mobileBody: {
    flex: 1,
    minHeight: 80,
  },
  mobileBodyInput: {
    flex: 1,
    padding: space[0],
    textAlignVertical: 'top',
  },
  mobileTrailingContentBody: {
    flexBasis: 'auto',
    flex: 0,
    flexGrow: 0,
    flexShrink: 0,
    minHeight: 44,
  },
  mobileComposerBody: {
    flexGrow: 1,
    flexShrink: 0,
    minHeight: 160,
    gap: space[8],
    overflow: 'visible',
    paddingBottom: space[8],
    paddingHorizontal: space[16],
    paddingTop: space[16],
  },
  mobileComposerEditorContent: { flexGrow: 1, flexShrink: 0 },
  mobileComposerBodyWithMedia: { flexGrow: 0, minHeight: 0 },
  mobileParentContainer: { flexShrink: 0 },
  mobileReplyContext: { minHeight: 24 },
  mobileScroll: { flex: 1, minHeight: 0 },
  mobileScrollContent: { flexGrow: 1 },
  mobileFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    height: footerHeight - borderWidths[1],
    justifyContent: 'space-between',
    paddingHorizontal: space[16],
    paddingVertical: space[12],
  },
  mobileHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    height: 64 - borderWidths[1],
    paddingHorizontal: space[16],
  },
  mobileLeadingSlot: { alignItems: 'flex-start', width: 72 },
  mobileMediaShelf: { height: 164, paddingBottom: space[8], paddingHorizontal: space[16] },
  mobileShell: { height: 844, overflow: 'hidden', width: 390 },
  mobileShellWeb: { overflow: 'clip' as never },
  mobileShellFill: { flex: 1, height: '100%', width: '100%' },
  mobileSubmitButton: { minWidth: 72, width: 72 },
  mobileTitle: { flex: 1, textAlign: 'center' },
  mobileTrailingSlot: { alignItems: 'flex-end', width: 84 },
  mobileVisibilityControl: { position: 'relative', zIndex: 12 },
  // 위아래 구분선 2px이 따로 붙으므로 48에서 뺀다.
  mobileVisibility: {
    alignItems: 'center',
    flexDirection: 'row',
    height: 48 - borderWidths[1] * 2,
    justifyContent: 'space-between',
    paddingHorizontal: space[16],
  },
  mobileVisibilityValue: { alignItems: 'center', flexDirection: 'row', gap: space[8] },
  desktopEditor: { flexShrink: 1, minHeight: 0 },
  desktopScroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  overlay: { flexShrink: 1, maxWidth: 640, minHeight: 0, width: '100%' },
  overlayScroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  overlayScrollContent: { gap: space[16], paddingBottom: space[16] },
  progressRing: { height: 20, width: 20 },
  rail: { width: '100%' },
  railBody: { maxHeight: railBodyMaxHeight },
  railMedia: { paddingBottom: space[12], paddingHorizontal: space[12], paddingTop: space[12] },
  remaining: { width: 40, textAlign: 'right' },
  root: { gap: space[16], padding: space[16] },
  submit: { alignItems: 'center', flexDirection: 'row', gap: space[8] },
  textBody: { minHeight: 184 },
  textContent: { minHeight: 184 },
  trailingContentBody: { minHeight: 44 },
  tools: { alignItems: 'center', flexDirection: 'row', gap: space[4] },
  visibilityControl: { position: 'relative', zIndex: 12 },
  visibilityMenu: { overflow: 'hidden' },
  visibilityOptionIcon: { marginRight: space[8] },
  visibilitySheetList: { flexShrink: 1 },
  visibilitySheetTitle: { paddingBottom: space[8], paddingHorizontal: space[16] },
  webOverlay: { maxHeight: 'calc(100dvh - 160px)' as never },
  visibilityTrigger: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: space[4],
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: space[16],
    minWidth: 120,
  },
});
