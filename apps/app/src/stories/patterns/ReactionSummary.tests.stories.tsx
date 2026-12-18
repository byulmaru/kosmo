import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { PostDetailBackground } from '@/components/post/PostDetailBackground';
import { ReactionSummary } from '@/components/reaction/ReactionSummary';
import {
  checkReactionSummaryExcludedTouches,
  tapReactionSummaryWhitespace,
} from '../reactionSummaryHitTest';
import baseMeta, {
  canonicalReactionEntries,
  ReactionSummaryInteraction as Interaction,
  ReactionSummaryStates as StateCases,
} from './ReactionSummary.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactionSummaryPlaygroundArgs } from './ReactionSummary.stories';

const meta = {
  ...baseMeta,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Patterns/Reaction/Summary/Tests',
} satisfies Meta<ReactionSummaryPlaygroundArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EditableEntriesRender: Story = {
  args: {
    entries: [{ count: 42, type: '🧩' }],
    selectedTypeIds: ['🧩'],
  },
  play: async ({ canvasElement }) => {
    const reaction = await within(canvasElement).findByRole('button', { name: '🧩 반응 42개' });
    expect(reaction).toHaveAttribute('aria-pressed', 'true');
  },
};

export const PlaygroundSelectionUpdatesArgs: Story = {
  args: { onToggle: fn(), selectedTypeIds: [] },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const reaction = await canvas.findByRole('button', { name: '❤️ 반응 18개' });
    expect(reaction).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(reaction);
    await expect(args.onToggle).toHaveBeenCalledWith({ nextSelected: true, optionId: '❤️' });
    await waitFor(() =>
      expect(canvas.getByRole('button', { name: '❤️ 반응 18개' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
  },
};

// 호버 피드백은 칩 배경 위에 겹치는 반투명 층이라, 칩 안쪽에서 배경이 있는 가장 안쪽 층의 색을 읽는다.
function hoverLayerColor(control: HTMLElement): string {
  const layer = Array.from(control.querySelectorAll<HTMLElement>('div')).find(
    (element) => getComputedStyle(element).position === 'absolute' && element.children.length === 0,
  );
  return layer ? getComputedStyle(layer).backgroundColor : '';
}

export const HoverShowsBackground: Story = {
  args: { onMore: fn(), onToggle: fn(), selectedTypeIds: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const chip = await canvas.findByRole('button', { name: '❤️ 반응 18개' });
    const more = await canvas.findByRole('button', { name: '반응한 프로필 보기' });

    for (const control of [chip, more]) {
      await userEvent.unhover(control);
      await waitFor(() =>
        expect(hoverLayerColor(control)).toMatch(/rgba\(\d+, \d+, \d+, 0\)|transparent/),
      );
      await userEvent.hover(control);
      await waitFor(() => {
        const color = hoverLayerColor(control);
        expect(color).not.toMatch(/, 0\)$/);
        expect(color).not.toBe('transparent');
      });
      await userEvent.unhover(control);
    }
  },
};

export const WidthFitAndPeopleLink: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  render: () => <Interaction />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByTestId('reaction-summary-row');
    const peopleLink = await canvas.findByRole('link', { name: /반응한 프로필 보기/ });
    await canvas.findByRole('button', { name: /❤️ 반응 18개/ });
    const reactionButtons = canvas
      .getAllByRole('button')
      .filter((button) => /반응 \d+개/.test(button.getAttribute('aria-label') ?? ''));

    expect(reactionButtons.length).toBeLessThan(6);
    expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(
      row.parentElement!.getBoundingClientRect().right,
    );
    expect(row.parentElement!.scrollWidth).toBeLessThanOrEqual(row.parentElement!.clientWidth);
    const documentElement = canvasElement.ownerDocument.documentElement;
    expect(documentElement.scrollWidth).toBeLessThanOrEqual(documentElement.clientWidth);
    expect(peopleLink).toHaveAttribute('href', '/@kosmo/reaction-post/reactions');
    expect(peopleLink.tagName).toBe('A');

    const firstReaction = reactionButtons[0]!;
    const wasSelected = firstReaction.getAttribute('aria-pressed') === 'true';
    await userEvent.click(firstReaction);
    expect(firstReaction).toHaveAttribute('aria-pressed', wasSelected ? 'false' : 'true');
    expect(canvas.queryByRole('button', { name: '🌈 반응 3개' })).not.toBeInTheDocument();
  },
};

export const ConsumerWidthsKeepOneCompleteRow: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoProfileCompact' } },
  render: () => (
    <View style={{ alignItems: 'flex-start', gap: 16 }}>
      {[298, 524, 390, 600].map((width) => (
        <View key={width} style={{ width }} testID={`summary-width-${width}`}>
          <ReactionSummary
            entries={canonicalReactionEntries}
            peopleHref="/@kosmo/reaction-post/reactions"
          />
        </View>
      ))}
      <View style={{ width: 240 }} testID="summary-width-fit">
        <ReactionSummary
          entries={canonicalReactionEntries.slice(0, 2)}
          peopleHref="/@kosmo/reaction-post/reactions"
        />
      </View>
    </View>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const width of [298, 524, 390, 600]) {
      const container = canvas.getByTestId(`summary-width-${width}`);
      const scope = within(container);
      await scope.findByRole('button', { name: '🥹 반응 24개' });
      const tokens = scope.getAllByRole('button');
      const people = scope.getByRole('link', { name: /반응한 프로필 보기/ });
      const hiddenCount = canonicalReactionEntries.length - tokens.length;
      expect(people).toHaveAccessibleName(
        hiddenCount
          ? `숨겨진 반응 유형 ${hiddenCount}개, 반응한 프로필 보기`
          : '반응한 프로필 보기',
      );
      if (hiddenCount > 0) {
        expect(people).toHaveTextContent(`+${hiddenCount}`);
      }
      const bounds = container.getBoundingClientRect();
      expect(bounds.width).toBe(width);
      for (const token of [...tokens, people]) {
        expect(token.getBoundingClientRect().top).toBe(bounds.top);
        expect(token.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);
      }
      expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
    }
    const fullWidth = within(canvas.getByTestId('summary-width-fit'));
    const peopleLink = fullWidth.getByRole('link', { name: '반응한 프로필 보기' });
    peopleLink.focus();
    expect(peopleLink).toHaveFocus();
    expect(peopleLink).toHaveAttribute('tabindex', '0');

    const getStyle = canvasElement.ownerDocument.defaultView!.getComputedStyle.bind(
      canvasElement.ownerDocument.defaultView,
    );
    // 말줄임 컨트롤은 옆의 반응 칩과 같은 12px 모서리와 32px 높이를 쓴다.
    expect(getStyle(peopleLink).borderRadius).toBe('12px');
    expect(peopleLink.getBoundingClientRect().height).toBe(32);
    const documentElement = canvasElement.ownerDocument.documentElement;
    expect(documentElement.scrollWidth).toBeLessThanOrEqual(documentElement.clientWidth);
  },
};

export const StateAccessibility: Story = {
  render: () => <StateCases />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const selected = (await canvas.findAllByRole('button', { name: '❤️ 반응 18개' })).find(
      (button) => button.getAttribute('aria-pressed') === 'true',
    );
    const pending = await canvas.findByRole('button', { name: '🎉 반응 12개, 처리 중' });
    const error = await canvas.findByRole('button', { name: '👀 반응 9개, 오류, 다시 시도' });

    expect(selected).toBeDefined();
    if (!selected) {
      return;
    }
    expect(selected).toHaveAttribute('aria-pressed', 'true');
    const unselected = (await canvas.findAllByRole('button', { name: '❤️ 반응 18개' })).find(
      (button) => button.getAttribute('aria-pressed') === 'false',
    );
    expect(unselected).toBeDefined();
    expect(getComputedStyle(selected).backgroundColor).not.toBe(
      getComputedStyle(unselected!).backgroundColor,
    );
    expect(getComputedStyle(selected).borderTopColor).not.toBe(
      getComputedStyle(unselected!).borderTopColor,
    );
    expect(pending).toHaveAttribute('aria-busy', 'true');
    expect(pending).toBeDisabled();
    expect(error).toHaveAttribute('aria-pressed', 'true');
    expect(error).toBeDisabled();
    await expect(
      canvas.findByRole('progressbar', { name: '반응 요약을 불러오는 중입니다.' }),
    ).resolves.toBeVisible();
  },
};

function ReactionSummaryAnchorStates() {
  const anchorRef = useRef<View>(null);
  const disabledAnchorRef = useRef<View>(null);
  const pendingAnchorRef = useRef<View>(null);
  const [anchorState, setAnchorState] = useState('waiting');
  const [disabledAnchorState, setDisabledAnchorState] = useState('waiting');
  const [pendingAnchorState, setPendingAnchorState] = useState('waiting');
  const [toggleCount, setToggleCount] = useState(0);
  const reportAnchor =
    (ref: typeof anchorRef, label: string, setState: (value: string) => void) => () => {
      const target = document.querySelector(`[role="button"][aria-label="${label}"]`);
      setState(
        ref.current === null ? 'null' : Object.is(ref.current, target) ? 'matched' : 'mismatch',
      );
    };

  return (
    <View>
      <ReactionSummary
        entries={[{ count: 1, type: '🥹' }]}
        firstEntryRef={anchorRef}
        onFirstEntryLayout={reportAnchor(anchorRef, '🥹 반응 1개', setAnchorState)}
        onToggle={() => setToggleCount((count) => count + 1)}
      />
      <Text testID="reaction-anchor-state">{anchorState}</Text>
      <ReactionSummary
        disabled
        entries={[{ count: 2, type: '❤️' }]}
        firstEntryRef={disabledAnchorRef}
        onFirstEntryLayout={reportAnchor(disabledAnchorRef, '❤️ 반응 2개', setDisabledAnchorState)}
        onToggle={() => setToggleCount((count) => count + 1)}
      />
      <Text testID="reaction-disabled-anchor-state">{disabledAnchorState}</Text>
      <ReactionSummary
        entries={[{ count: 3, type: '🎉' }]}
        firstEntryRef={pendingAnchorRef}
        onFirstEntryLayout={reportAnchor(
          pendingAnchorRef,
          '🎉 반응 3개, 처리 중',
          setPendingAnchorState,
        )}
        onToggle={() => setToggleCount((count) => count + 1)}
        pendingTypeIds={['🎉']}
      />
      <Text testID="reaction-pending-anchor-state">{pendingAnchorState}</Text>
      <Text testID="reaction-toggle-count">{toggleCount}</Text>
    </View>
  );
}

export const AnchorAndNonInteractiveStates: Story = {
  render: () => <ReactionSummaryAnchorStates />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByTestId('reaction-anchor-state')).toHaveTextContent('matched'),
    );
    await waitFor(() =>
      expect(canvas.getByTestId('reaction-disabled-anchor-state')).toHaveTextContent('null'),
    );
    await waitFor(() =>
      expect(canvas.getByTestId('reaction-pending-anchor-state')).toHaveTextContent('null'),
    );

    const disabled = canvas.getByRole('button', { name: '❤️ 반응 2개' });
    const pending = canvas.getByRole('button', { name: '🎉 반응 3개, 처리 중' });
    expect(disabled).toBeDisabled();
    expect(pending).toBeDisabled();
    await userEvent.click(disabled, { pointerEventsCheck: 0 });
    await userEvent.click(pending, { pointerEventsCheck: 0 });
    expect(canvas.getByTestId('reaction-toggle-count')).toHaveTextContent('0');
  },
};

function WhitespaceSummary({ width }: { width: number }) {
  const [opened, setOpened] = useState(0);
  const [selected, setSelected] = useState<ReadonlyArray<string>>([]);
  return (
    <PostDetailBackground
      onBackgroundPress={() => setOpened((count) => count + 1)}
      style={{ width }}
      testID="whitespace-summary"
    >
      <ReactionSummary
        entries={canonicalReactionEntries}
        onBackgroundPress={() => setOpened((count) => count + 1)}
        onToggle={({ optionId, nextSelected }) => setSelected(nextSelected ? [optionId] : [])}
        pendingTypeIds={['❤️']}
        peopleHref="/@kosmo/reaction-post/reactions"
        selectedTypeIds={selected}
      />
      <Text testID="opened-count">{opened}</Text>
    </PostDetailBackground>
  );
}

export const TrailingWhitespaceAndIndependentControls: Story = {
  render: () => <WhitespaceSummary width={600} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const count = canvas.getByTestId('opened-count');
    await checkReactionSummaryExcludedTouches(canvasElement, () =>
      expect(count).toHaveTextContent('0'),
    );
    const reaction = canvas.getByRole('button', { name: '🥹 반응 24개' });
    await userEvent.click(reaction);
    expect(reaction).toHaveAttribute('aria-pressed', 'true');
    const pending = canvas.getByRole('button', { name: '❤️ 반응 18개, 처리 중' });
    await userEvent.click(within(pending).getByText('❤️'));
    expect(count).toHaveTextContent('0');
    for (const [index, fraction] of [0, 0.5, 1].entries()) {
      await tapReactionSummaryWhitespace(canvasElement, fraction);
      expect(count.textContent).toBe(String(index + 1));
    }
    await userEvent.click(canvas.getByRole('link', { name: '반응한 프로필 보기' }));
    expect(count.textContent).toBe('3');
  },
};

export const OverflowWhitespaceAndIndependentControls: Story = {
  ...TrailingWhitespaceAndIndependentControls,
  render: () => <WhitespaceSummary width={180} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const count = canvas.getByTestId('opened-count');
    await checkReactionSummaryExcludedTouches(canvasElement, () =>
      expect(count.textContent).toBe('0'),
    );
    expect(canvas.getByRole('link', { name: /숨겨진 반응 유형/ })).toHaveTextContent(/\+\d+/);
    await tapReactionSummaryWhitespace(canvasElement);
    expect(count.textContent).toBe('1');
    await userEvent.click(canvas.getByRole('link', { name: /반응한 프로필 보기/ }));
    expect(count.textContent).toBe('1');
  },
};

export const TrailingGapDoesNotReserveControlWidth: Story = {
  render: () => <WhitespaceSummary width={600} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const background = await canvas.findByTestId('reaction-summary-detail-background');
    const row = canvas.getByTestId('reaction-summary-row');
    const people = within(row).getByRole('link', { name: '반응한 프로필 보기' });
    const host = canvas.getByTestId('whitespace-summary');
    const width = people.getBoundingClientRect().right - row.getBoundingClientRect().left + 2;
    host.style.width = `${width}px`;
    await waitFor(() => expect(row.getBoundingClientRect().width).toBe(width));
    await waitFor(() => expect(background.getBoundingClientRect().width).toBe(0));
    expect(within(row).getAllByRole('button')).toHaveLength(6);
    expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
    expect(canvas.getByTestId('opened-count').textContent).toBe('0');
  },
};
