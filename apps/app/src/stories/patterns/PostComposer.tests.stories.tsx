import { useState } from 'react';
import { Text, View } from 'react-native';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
import { PostComposer } from '@/components/post/PostComposer';
import {
  normalizePostComposerMentionDraft,
  replacePostComposerMentionQuery,
  updatePostComposerDraftBody,
  updatePostComposerDraftSelection,
  updatePostComposerMentionRanges,
} from '@/components/post/postComposerState';
import baseMeta, {
  ActionSemanticsContract as actionSemanticsContract,
  Error as errorStory,
  InteractionContract as interactionContract,
  MentionAutocompleteContract as mentionAutocompleteContract,
  MobileCandidateContract as mobileCandidateContract,
  MobileFlexLayoutContract as mobileFlexLayoutContract,
  MobileKeyboardContract as mobileKeyboardContract,
  MobileKeyboardCWEditorGeometryContract as mobileKeyboardCWEditorGeometryContract,
  MobileKeyboardMediaEditorGeometryContract as mobileKeyboardMediaEditorGeometryContract,
  MobileKeyboardMediaFooterGeometryContract as mobileKeyboardMediaFooterGeometryContract,
  MobileMedia as mobileMediaStory,
  MobileMediaFooterGeometryContract as mobileMediaFooterGeometryContract,
  MobilePlayground as mobilePlaygroundStory,
  MobilePlaygroundContract as mobilePlaygroundContract,
  MobileReplyShellContract as mobileReplyShellContract,
  MobileRuntimeAltEditorContract as mobileRuntimeAltEditorContract,
  OverlayGeometryContract as overlayGeometryContract,
  OverlayProgressRingContract as overlayProgressRingContract,
  PendingMediaContract as pendingMediaContract,
  Playground as playgroundContract,
  ProgressRingToneContract as progressRingToneContract,
  RailBodyMaxHeightContract as railBodyMaxHeightContract,
  RailFocusBoundaryContract as railFocusBoundaryContract,
  RailGeometryContract as railGeometryContract,
  RailMedia as railMediaStory,
  RailProgressRingContract as railProgressRingContract,
  SubmitFailure as submitFailureStory,
  SubmittingPickerContract as submittingPickerContract,
  SubmittingSpinnerContract as submittingSpinnerContract,
  SubmittingVisibilityContract as submittingVisibilityContract,
  WebModalLayoutContract as webModalLayoutContract,
} from './PostComposer.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type {
  PostComposerDraft,
  PostComposerMentionCandidate,
} from '@/components/post/postComposerState';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Patterns/Post Composer/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const ActionSemanticsContract: Story = actionSemanticsContract;
export const InteractionContract: Story = interactionContract;
export const MentionAutocompleteContract: Story = mentionAutocompleteContract;

const mentionCandidate: PostComposerMentionCandidate = {
  displayName: '앨리스',
  id: 'profile-alice',
  relativeHandle: '@alice',
};

export const MentionIdentityDeletionContract: Story = {
  args: {
    ...baseMeta.args,
    body: '',
    items: [],
    onSubmit: fn(),
    remaining: 500,
    surface: 'rail',
  },
  render: (args) => <MentionIdentityDeletionFixture onSubmit={args.onSubmit} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' }) as HTMLTextAreaElement;
    await userEvent.type(body, '@ali');
    await waitFor(() =>
      expect(canvas.getByRole('listbox', { name: '멘션할 프로필 결과' })).toBeVisible(),
    );
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(body).toHaveValue('@alice '));
    await userEvent.type(body, '@alice');
    await waitFor(() => expect(body).toHaveValue('@alice @alice'));

    body.focus();
    body.setSelectionRange(0, 6);
    fireEvent.select(body);
    await waitFor(() => {
      expect(body.selectionStart).toBe(0);
      expect(body.selectionEnd).toBe(6);
    });
    await userEvent.keyboard('{Backspace}');
    await waitFor(() => expect(body).toHaveValue(' @alice'));

    await userEvent.click(canvas.getByRole('button', { name: '게시' }));
    await waitFor(() =>
      expect(canvas.getByTestId('mention-submit-result')).toHaveTextContent(
        '{"bodyText":"@alice","mentions":[]}',
      ),
    );
    expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

function MentionIdentityDeletionFixture({ onSubmit }: { onSubmit: () => void }) {
  const initialSelection = { start: 0, end: 0 };
  const [draft, setDraft] = useState<PostComposerDraft>({
    body: '',
    mentionRanges: [],
    previousSelection: initialSelection,
    selection: initialSelection,
  });
  const [submitted, setSubmitted] = useState<ReturnType<
    typeof normalizePostComposerMentionDraft
  > | null>(null);
  const normalized = normalizePostComposerMentionDraft(draft.body, draft.mentionRanges);

  return (
    <View>
      <PostComposer
        author={<Text>테스트 작성자</Text>}
        authorProfileId="profile-author"
        body={draft.body}
        contentWarning=""
        contentWarningExpanded={false}
        items={[]}
        mentionCandidates={{
          authorProfileId: 'profile-author',
          profiles: [mentionCandidate],
          query: 'ali',
        }}
        onBodyChange={(body) => setDraft((previous) => updatePostComposerDraftBody(previous, body))}
        onContentWarningChange={() => undefined}
        onContentWarningToggle={() => undefined}
        onEmojiAction={() => undefined}
        onExpand={() => undefined}
        onMediaAction={() => undefined}
        onMediaEdit={() => undefined}
        onMediaRemove={() => undefined}
        onMediaRetry={() => undefined}
        onPollAction={() => undefined}
        onSelectMention={(candidate, query) => {
          setDraft((previous) => {
            const inserted = replacePostComposerMentionQuery(previous.body, query, candidate);
            if (!inserted) {
              return previous;
            }
            const selection = { start: inserted.range.end + 1, end: inserted.range.end + 1 };
            return {
              body: inserted.body,
              mentionRanges: [
                ...updatePostComposerMentionRanges(
                  previous.body,
                  inserted.body,
                  previous.mentionRanges,
                  [{ start: query.start, end: query.end }],
                ),
                inserted.range,
              ],
              previousSelection: { start: query.start, end: query.start },
              selection,
              selectionToApply: selection,
            };
          });
        }}
        onSelectionChange={(selection) =>
          setDraft((previous) => updatePostComposerDraftSelection(previous, selection))
        }
        onSubmit={() => {
          onSubmit();
          setSubmitted(normalized);
        }}
        onVisibilityChange={() => undefined}
        remaining={500 - [...normalized.bodyText].length}
        selection={draft.selection}
        selectionToApply={draft.selectionToApply}
        sensitiveMedia={false}
        surface="rail"
        visibility="PUBLIC"
      />
      {submitted ? <Text testID="mention-submit-result">{JSON.stringify(submitted)}</Text> : null}
    </View>
  );
}
export const MobileKeyboardMediaFooterGeometryContract: Story =
  mobileKeyboardMediaFooterGeometryContract;
export const MobileCandidateContract: Story = mobileCandidateContract;
export const MobileQuoteFlowContract: Story = {
  ...mobilePlaygroundStory,
  args: {
    ...mobilePlaygroundStory.args,
    body: '',
    children: (
      <View testID="mobile-quote-context-preview">
        <Text>인용 원문</Text>
      </View>
    ),
    items: [],
    mode: 'quote',
    remaining: 500,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '인용 게시글 본문' });
    const quote = canvas.getByTestId('mobile-quote-context-preview');
    const initialBodyBounds = body.getBoundingClientRect();
    const initialQuoteTop = quote.getBoundingClientRect().top;

    expect(initialBodyBounds.height).toBeLessThanOrEqual(60);
    expect(initialQuoteTop - initialBodyBounds.bottom).toBeLessThanOrEqual(16);
    await userEvent.type(body, '첫째 줄{Enter}둘째 줄{Enter}셋째 줄');
    await waitFor(() => expect(quote.getBoundingClientRect().top).toBeGreaterThan(initialQuoteTop));
  },
};
export const MobileKeyboardContract: Story = mobileKeyboardContract;
export const MobileKeyboardCWEditorGeometryContract: Story = mobileKeyboardCWEditorGeometryContract;
export const MobileKeyboardMediaEditorGeometryContract: Story =
  mobileKeyboardMediaEditorGeometryContract;
export const MobileMediaFooterGeometryContract: Story = mobileMediaFooterGeometryContract;
export const MobileMediaScrollContract: Story = {
  ...mobileMediaStory,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    const scroll = canvas.getByTestId('mobile-fullscreen-composer-scroll');
    const gallery = canvas.getByLabelText('첨부 이미지 갤러리, 1개');
    const footer = canvas.getByTestId('mobile-composer-footer');
    const initialBodyHeight = body.getBoundingClientRect().height;
    const initialFooterTop = footer.getBoundingClientRect().top;

    expect(initialBodyHeight).toBeLessThan(100);
    expect(scroll.contains(body)).toBe(true);
    expect(scroll.contains(gallery)).toBe(true);
    await userEvent.type(body, '\n긴 본문\n'.repeat(20));
    await waitFor(() => expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight));

    scroll.scrollTop = scroll.scrollHeight;
    expect(scroll.scrollTop).toBeGreaterThan(0);
    expect(footer.getBoundingClientRect().top).toBe(initialFooterTop);

    await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 제거' }));
    await waitFor(() => expect(canvas.queryByLabelText('첨부 이미지 갤러리, 1개')).toBeNull());
  },
};
export const MobileTextOnlyScrollContract: Story = {
  ...mobilePlaygroundStory,
  args: {
    ...mobilePlaygroundStory.args,
    body: '',
    items: [],
    mode: 'post',
    remaining: 500,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' }) as HTMLTextAreaElement;
    const scroll = canvas.getByTestId('mobile-fullscreen-composer-scroll');
    const footer = canvas.getByTestId('mobile-composer-footer');

    const footerTop = footer.getBoundingClientRect().top;
    await userEvent.type(body, '\n긴 본문\n'.repeat(20));
    await waitFor(() => {
      expect(body.getBoundingClientRect().height).toBeGreaterThan(scroll.clientHeight);
      expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
      expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight + 1);
    });
    expect(scroll).toContainElement(body);
    expect(footer.getBoundingClientRect().top).toBeCloseTo(footerTop, 0);
  },
};
export const MobileReplyMediaScrollContract: Story = {
  ...mobileReplyShellContract,
  args: {
    ...mobileReplyShellContract.args,
    items: mobileMediaStory.args?.items,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '답글 본문' });
    const gallery = canvas.getByLabelText('첨부 이미지 갤러리, 1개');
    const parent = canvas.getByTestId('mobile-reply-parent');
    const scroll = canvas.getByTestId('mobile-fullscreen-composer-scroll');
    const footer = canvas.getByTestId('mobile-composer-footer');
    const initialFooterTop = footer.getBoundingClientRect().top;

    expect(scroll).toContainElement(body);
    expect(scroll).toContainElement(gallery);
    expect(gallery.getBoundingClientRect().top - body.getBoundingClientRect().bottom).toBe(8);
    await waitFor(() =>
      expect(parent.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        scroll.getBoundingClientRect().top + 1,
      ),
    );

    scroll.scrollTop = 0;
    scroll.dispatchEvent(new Event('scroll'));
    await waitFor(() =>
      expect(parent.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        scroll.getBoundingClientRect().top - 1,
      ),
    );
    await userEvent.click(body);
    await waitFor(() => expect(body).toHaveFocus());
    await waitFor(() =>
      expect(parent.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        scroll.getBoundingClientRect().top + 1,
      ),
    );

    await userEvent.type(body, '\n긴 본문\n'.repeat(20));
    await waitFor(() => expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight));
    scroll.scrollTop = scroll.scrollHeight;
    expect(scroll.scrollTop).toBeGreaterThan(0);
    expect(footer.getBoundingClientRect().top).toBe(initialFooterTop);

    await userEvent.click(canvas.getByRole('button', { name: '첨부 이미지 1 제거' }));
    await waitFor(() => expect(canvas.queryByLabelText('첨부 이미지 갤러리, 1개')).toBeNull());
    expect(scroll).toContainElement(body);
    expect(footer.getBoundingClientRect().top).toBe(initialFooterTop);
  },
};
const mobileReplyLongBody = Array.from({ length: 30 }, () => '긴 답글 본문 입력입니다').join('\n');

export const MobileReplyLongBodyAutoSizeContract: Story = {
  ...mobileReplyShellContract,
  args: {
    ...mobileReplyShellContract.args,
    body: mobileReplyLongBody,
    remaining: 81,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '답글 본문' }) as HTMLTextAreaElement;
    const scroll = canvas.getByTestId('mobile-fullscreen-composer-scroll');
    const parent = canvas.getByTestId('mobile-reply-parent');
    const lineHeight = Number.parseFloat(getComputedStyle(body).lineHeight);
    const lastLineBottom = () => {
      const style = getComputedStyle(body);
      const lastLineIndex = body.value.split('\n').length - 1;
      return (
        body.getBoundingClientRect().top +
        body.clientTop +
        Number.parseFloat(style.paddingTop) +
        lastLineIndex * lineHeight -
        body.scrollTop +
        lineHeight
      );
    };

    // The reply shell scrolls the parent out of view after its first layout; interact after that.
    await waitFor(() =>
      expect(parent.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        scroll.getBoundingClientRect().top + 1,
      ),
    );

    await waitFor(() => expect(body).toHaveValue(mobileReplyLongBody));
    await waitFor(() => expect(body.clientHeight).toBeGreaterThanOrEqual(lineHeight * 30 - 1));
    await userEvent.click(body);
    await waitFor(() => expect(body).toHaveFocus());
    body.setSelectionRange(body.value.length, body.value.length);
    fireEvent.select(body);
    await waitFor(() => expect(body.selectionStart).toBe(body.value.length));

    scroll.scrollTop = scroll.scrollHeight;
    scroll.dispatchEvent(new Event('scroll'));
    await waitFor(() => expect(scroll.scrollTop).toBeGreaterThan(0));
    await waitFor(() =>
      expect(lastLineBottom()).toBeLessThanOrEqual(scroll.getBoundingClientRect().bottom + 1),
    );

    fireEvent.click(canvas.getByTestId('mobile-reply-parent-resize'));
    await waitFor(() => expect(parent.style.height).toBe('260px'));
    expect(body).toHaveFocus();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );

    await userEvent.type(body, '가', { skipClick: true });
    await waitFor(() => expect(body).toHaveValue(`${mobileReplyLongBody}가`));
    await waitFor(() => expect(body).toHaveFocus());
    expect(body.selectionStart).toBe(body.value.length);
    expect(body.selectionEnd).toBe(body.value.length);
    await waitFor(() =>
      expect(lastLineBottom()).toBeLessThanOrEqual(scroll.getBoundingClientRect().bottom + 1),
    );

    await userEvent.keyboard('{Backspace}');
    await waitFor(() => expect(body).toHaveValue(mobileReplyLongBody));
    await waitFor(() =>
      expect(lastLineBottom()).toBeLessThanOrEqual(scroll.getBoundingClientRect().bottom + 1),
    );

    body.setSelectionRange(0, body.value.length);
    fireEvent.select(body);
    await userEvent.keyboard('{Backspace}');
    await waitFor(() => expect(body).toHaveValue(''));
    expect(body).toHaveFocus();
    await userEvent.type(body, '짧은 답글', { skipClick: true });
    await waitFor(() => expect(body).toHaveValue('짧은 답글'));
    expect(body).toHaveFocus();
  },
};
export const MobileReplyInitialScrollYieldsToUserScrollContract: Story = {
  ...mobileReplyShellContract,
  args: {
    ...mobileReplyShellContract.args,
    body: mobileReplyLongBody,
    remaining: 81,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const scroll = canvas.getByTestId('mobile-fullscreen-composer-scroll');
    const parent = canvas.getByTestId('mobile-reply-parent');
    const parentContainer = parent.parentElement as HTMLElement;
    const body = canvas.getByRole('textbox', { name: '답글 본문' }) as HTMLTextAreaElement;
    const lineHeight = Number.parseFloat(getComputedStyle(body).lineHeight);
    const bodyAutoSized = () => body.clientHeight >= lineHeight * 30 - 1;

    // Scroll away before the browser reports the initial scroll position, as a fast user can.
    await new Promise<void>((resolve, reject) => {
      const channel = new MessageChannel();
      const deadline = performance.now() + 3000;
      channel.port1.onmessage = () => {
        const landed =
          bodyAutoSized() &&
          scroll.scrollTop > 0 &&
          Math.abs(
            parentContainer.getBoundingClientRect().bottom - scroll.getBoundingClientRect().top,
          ) <= 1;
        if (landed) {
          scroll.scrollTop = scroll.scrollHeight;
          channel.port1.close();
          resolve();
          return;
        }
        if (performance.now() > deadline) {
          channel.port1.close();
          reject(new Error('initial reply scroll did not reach the body'));
          return;
        }
        channel.port2.postMessage(null);
      };
      channel.port2.postMessage(null);
    });
    const userScrollTop = scroll.scrollTop;
    expect(userScrollTop).toBeGreaterThan(
      parentContainer.getBoundingClientRect().bottom -
        scroll.getBoundingClientRect().top +
        userScrollTop +
        80,
    );

    fireEvent.click(canvas.getByTestId('mobile-reply-parent-resize'));
    await waitFor(() => expect(parent.style.height).toBe('260px'));
    for (let frame = 0; frame < 5; frame += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }

    expect(scroll.scrollTop).toBeGreaterThanOrEqual(userScrollTop);
  },
};
export const MobilePlaygroundContract: Story = mobilePlaygroundContract;
export const MobileFullPickerBackdropDismissContract: Story = {
  ...mobilePlaygroundStory,
  args: { ...mobilePlaygroundStory.args, body: '모바일 반응 선택', items: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: '이모지 추가' }));

    const composerPicker = await within(canvasElement.ownerDocument.body).findByTestId(
      'post-composer-emoji-picker',
    );
    const backdrop = composerPicker;
    const dismissTarget = within(composerPicker).getByTestId(
      'full-reaction-picker-backdrop-dismiss',
    );
    const sheet = within(backdrop).getByTestId('full-reaction-picker-sheet');
    const search = within(composerPicker).getByRole('searchbox', { name: '반응 검색' });
    expect(
      within(canvasElement.ownerDocument.body).getAllByRole('dialog', { name: '반응 선택' }),
    ).toHaveLength(1);
    const backdropBounds = backdrop.getBoundingClientRect();
    const sheetBounds = sheet.getBoundingClientRect();

    expect(sheetBounds.top).toBeGreaterThan(backdropBounds.top);
    const searchBounds = search.getBoundingClientRect();
    const insideHitTarget = backdrop.ownerDocument.elementFromPoint(
      searchBounds.left + searchBounds.width / 2,
      searchBounds.top + searchBounds.height / 2,
    );
    expect(insideHitTarget).not.toBeNull();
    expect(search.contains(insideHitTarget)).toBe(true);
    await userEvent.click(insideHitTarget as HTMLElement);
    expect(composerPicker).toBeVisible();

    const backdropClickPoint = {
      x: backdropBounds.left + backdropBounds.width / 2,
      y: backdropBounds.top + (sheetBounds.top - backdropBounds.top) / 2,
    };
    const dismissHitTarget = backdrop.ownerDocument.elementFromPoint(
      backdropClickPoint.x,
      backdropClickPoint.y,
    );
    expect(dismissHitTarget).not.toBeNull();
    expect(dismissTarget.contains(dismissHitTarget)).toBe(true);
    await userEvent.click(dismissHitTarget as HTMLElement);
    await waitFor(() => expect(composerPicker).not.toBeVisible());
  },
};
export const MobileReplyShellContract: Story = mobileReplyShellContract;
export const MobileRuntimeAltEditorContract: Story = mobileRuntimeAltEditorContract;
export const MobileFlexLayoutContract: Story = mobileFlexLayoutContract;
export const OverlayGeometryContract: Story = overlayGeometryContract;
export const WebModalLayoutContract: Story = {
  ...webModalLayoutContract,
  parameters: { controls: { disable: true } },
};
export const OverlayProgressRingContract: Story = overlayProgressRingContract;
export const PendingMediaContract: Story = pendingMediaContract;
export const ProgressRingToneContract: Story = progressRingToneContract;
export const RailGeometryContract: Story = railGeometryContract;
export const RailBodyMaxHeightContract: Story = railBodyMaxHeightContract;
export const RailFocusBoundaryContract: Story = railFocusBoundaryContract;
export const RailProgressRingContract: Story = railProgressRingContract;

export const ReplyModeContract: Story = {
  ...playgroundContract,
  args: {
    ...playgroundContract.args,
    body: '',
    beforeEditor: <Text testID="reply-context-preview">Parent preview</Text>,
    items: [],
    mode: 'reply',
    remaining: 500,
    surface: 'overlay',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const parent = canvas.getByTestId('reply-context-preview');
    const scroll = canvas.getByTestId('post-composer-scroll');
    const visibility = canvas.getByRole('button', { name: '공개 범위: 조용한 공개' });
    const footer = canvas.getByTestId('post-composer-footer');
    expect(parent).toBeVisible();
    expect(scroll.contains(parent)).toBe(true);
    expect(scroll.contains(visibility)).toBe(false);
    expect(visibility.getBoundingClientRect().bottom).toBeCloseTo(
      footer.getBoundingClientRect().top,
      0,
    );
    const submit = canvas.getByRole('button', { name: '답글 게시' });
    expect(submit).toBeDisabled();
  },
};

export const QuoteModeContract: Story = {
  ...ReplyModeContract,
  args: {
    ...ReplyModeContract.args,
    beforeEditor: undefined,
    mode: 'quote',
  },
  render: (args) => (
    <PostComposer {...args}>
      <View testID="quote-context-preview" />
    </PostComposer>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '인용 게시글 본문' });
    const quote = canvas.getByTestId('quote-context-preview');
    expect(quote).toBeVisible();
    const targetBounds = canvas.getByTestId('post-composer-target').getBoundingClientRect();
    const quoteBounds = quote.getBoundingClientRect();
    expect(quoteBounds.left - targetBounds.left).toBeCloseTo(
      targetBounds.right - quoteBounds.right,
      0,
    );
    expect(body.compareDocumentPosition(quote) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    const submit = canvas.getByRole('button', { name: '인용 게시' });
    expect(submit).toBeDisabled();
  },
};

export const ProgrammaticBodyResetHeightContract: Story = {
  ...playgroundContract,
  args: {
    ...playgroundContract.args,
    body: '긴 본문\n'.repeat(40),
    items: [],
    remaining: 500,
    surface: 'rail',
  },
  render: (args) => {
    const [body, setBody] = useState(args.body);
    return (
      <PostComposer
        {...args}
        body={body}
        onBodyChange={setBody}
        onSubmit={() => {
          args.onSubmit();
          setBody('');
        }}
      />
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = canvas.getByRole('textbox', { name: '게시글 본문' });
    await waitFor(() => expect(body.getBoundingClientRect().height).toBe(300));

    await userEvent.click(canvas.getByRole('button', { name: '게시' }));
    await waitFor(() => expect(body).toHaveValue(''));
    await waitFor(() => expect(body.getBoundingClientRect().height).toBeLessThan(300));
  },
};
export const SubmittingPickerContract: Story = submittingPickerContract;
export const SubmittingSpinnerContract: Story = submittingSpinnerContract;
export const SubmittingVisibilityContract: Story = submittingVisibilityContract;

export const MediaFailureRecoveryContract: Story = {
  ...errorStory,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByRole('alert')).toBeNull();
    expect(canvas.getByLabelText('첨부 이미지 1, 업로드 실패')).toBeVisible();
    expect(canvas.getByRole('button', { name: '1번째 이미지 업로드 다시 시도' })).toBeVisible();
  },
};

export const DerivedRemainingContract: Story = {
  ...playgroundContract,
  args: {
    body: ' 본문 ',
    contentWarning: ' 경고 ',
    items: [],
    remaining: 500,
    surface: 'rail',
  },
  play: async ({ canvasElement }) => {
    expect(await within(canvasElement).findByLabelText('남은 글자 수 496자')).toBeVisible();
  },
};

export const PollActionHiddenContract: Story = {
  ...playgroundContract,
  args: { body: '게시할 본문', items: [], surface: 'rail' },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('button', { name: '투표 추가' })).toBeNull();
  },
};

export const PlaygroundPollOverrideContract: Story = {
  ...playgroundContract,
  args: { body: 'Playground Poll override', items: [], showPollAction: true, surface: 'rail' },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('button', { name: '투표 추가' })).toBeNull();
  },
};

export const MobilePlaygroundPollOverrideContract: Story = {
  ...mobilePlaygroundStory,
  args: { items: [], showPollAction: true, surface: 'overlay' },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).queryByRole('button', { name: '투표 추가' })).toBeNull();
  },
};

export const SubmitFailureToastContract: Story = {
  ...submitFailureStory,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: '게시' }));
    expect(await canvas.findByRole('alert')).toHaveTextContent(
      '게시글을 작성하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(canvas.queryByText('제출 실패를 확인할 본문')).toBeInTheDocument();
  },
};

export const EmojiPickerLifecycleContract: Story = {
  ...playgroundContract,
  args: { body: '이모지 위치를 확인할 본문', items: [], surface: 'rail' },
  globals: { viewport: { isRotated: false, value: 'postComposerPicker' } },
  parameters: {
    viewport: {
      options: {
        postComposerPicker: {
          name: 'Post Composer picker',
          styles: { height: '1440px', width: '600px' },
          type: 'tablet',
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: '이모지 추가' });
    await userEvent.click(trigger);

    const picker = await canvas.findByTestId('post-composer-emoji-picker');
    expect(picker).toBeVisible();
    await waitFor(() => expect(canvas.getByRole('searchbox', { name: '반응 검색' })).toHaveFocus());
    expect(picker.getBoundingClientRect().right).toBeLessThanOrEqual(
      canvasElement.ownerDocument.defaultView!.innerWidth,
    );
    expect(picker.getBoundingClientRect().right).toBeGreaterThanOrEqual(
      trigger.getBoundingClientRect().left,
    );
    expect(picker.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      trigger.getBoundingClientRect().bottom,
    );

    const [reaction] = canvas.getAllByRole('button', { name: '감동 🥹' });
    reaction.focus();
    expect(reaction).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(canvas.queryByTestId('post-composer-emoji-picker')).toBeNull());
    expect(trigger).toHaveFocus();

    await userEvent.click(trigger);
    await userEvent.click(trigger);
    await waitFor(() => expect(canvas.queryByTestId('post-composer-emoji-picker')).toBeNull());
    expect(trigger).toHaveFocus();

    await userEvent.click(trigger);
    await userEvent.click(canvas.getByRole('button', { name: '반응 선택 닫기' }));
    expect(canvas.queryByTestId('post-composer-emoji-picker')).toBeNull();
    expect(trigger).toHaveFocus();
  },
};

export const RailMediaReachabilityContract: Story = {
  ...railMediaStory,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const fixture = canvas.getByTestId('post-composer-rail-media-reachability');
    const gallery = within(fixture).getByLabelText('첨부 이미지 갤러리, 3개');

    expect(gallery.scrollWidth).toBeGreaterThan(gallery.clientWidth);
    gallery.scrollLeft = gallery.scrollWidth;
    expect(gallery.scrollLeft).toBeGreaterThan(0);
  },
};

export const ShortViewportContract: Story = {
  ...interactionContract,
  globals: { viewport: { isRotated: false, value: 'postComposerShort' } },
  parameters: {
    viewport: {
      options: {
        postComposerShort: {
          name: 'Post Composer short',
          styles: { height: '380px', width: '600px' },
          type: 'tablet',
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);

    await userEvent.click(canvas.getByRole('button', { name: 'Composer 확장' }));

    const dialog = page.getByRole('dialog', { name: '글쓰기' });
    const outerScroll = within(dialog).getByTestId('composer-overlay-scroll');
    const scroll = within(dialog).getByTestId('post-composer-scroll');
    const surface = within(dialog).getByTestId('composer-overlay-surface');
    const target = within(dialog).getByTestId('post-composer-target');
    const viewportHeight = canvasElement.ownerDocument.defaultView!.innerHeight;
    const hostHeight = viewportHeight - 96;
    const headerHeight = 64;

    expect(getComputedStyle(within(dialog).getByTestId('composer-overlay-surface')).overflow).toBe(
      'hidden',
    );
    expect(surface.getBoundingClientRect().height).toBeCloseTo(hostHeight, 0);
    expect(target.getBoundingClientRect().height).toBeCloseTo(hostHeight - headerHeight, 0);
    expect(surface.getBoundingClientRect().height).toBeCloseTo(
      target.getBoundingClientRect().height + headerHeight,
      0,
    );
    expect(getComputedStyle(scroll).overflowY).toBe('auto');
    expect(getComputedStyle(outerScroll).overflow).toBe('hidden');
    expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
    scroll.scrollTop = scroll.scrollHeight;
    expect(scroll.scrollTop).toBeGreaterThan(0);

    await userEvent.click(within(dialog).getByRole('button', { name: '콘텐츠 경고 켜기' }));
    const visibility = within(dialog).getByRole('button', { name: '공개 범위: 조용한 공개' });
    const contentWarning = within(dialog).getByRole('textbox', { name: '콘텐츠 경고' });
    const submit = within(dialog).getByRole('button', { name: '게시' });
    expect(scroll.contains(contentWarning)).toBe(true);
    expect(scroll.contains(visibility)).toBe(false);
    scroll.scrollTop = 0;
    const visibilityTop = visibility.getBoundingClientRect().top;
    const contentWarningTop = contentWarning.getBoundingClientRect().top;
    const submitTop = submit.getBoundingClientRect().top;

    scroll.scrollTop = scroll.scrollHeight;
    expect(scroll.scrollTop).toBeGreaterThan(0);
    expect(visibility.getBoundingClientRect().top).toBe(visibilityTop);
    expect(contentWarning.getBoundingClientRect().top).toBeLessThan(contentWarningTop);
    expect(submit.getBoundingClientRect().top).toBe(submitTop);

    await userEvent.click(within(dialog).getByRole('button', { name: '이모지 추가' }));
    const picker = page.getByTestId('post-composer-emoji-picker');
    const pickerGap = 8;
    expect(picker).toHaveStyle({
      height: `${canvasElement.ownerDocument.defaultView!.innerHeight - pickerGap * 2}px`,
    });
    expect(picker.getBoundingClientRect().top).toBeGreaterThanOrEqual(pickerGap);
    expect(picker.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      canvasElement.ownerDocument.defaultView!.innerHeight - pickerGap,
    );
    await userEvent.click(page.getByRole('button', { name: '반응 선택 닫기' }));

    await userEvent.click(within(dialog).getByRole('button', { name: '첨부 이미지 2 편집' }));
    expect(within(dialog).getByRole('heading', { name: '미디어 편집' })).toBeVisible();
    expect(outerScroll.scrollTop).toBe(0);
  },
};
