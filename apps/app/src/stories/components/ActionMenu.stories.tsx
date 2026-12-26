import { Link2, MoreHorizontal, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { expect, fn, mocked, screen, userEvent, waitFor, within } from 'storybook/test';
import { ActionMenu, ActionMenuPresentationProvider } from '@/components/ui/ActionMenu';
import { spacing } from '@/theme/tokens';
import type { Meta, StoryObj } from '@storybook/react-vite';

const defaultItemLabels = ['항목 1', '항목 2'];
const repostFixtureProps = {
  itemLabels: ['재게시', '인용 재게시'],
  triggerLabel: '재게시',
};

function ActionMenuFixture({
  compactTrigger = false,
  disabled = false,
  itemCount = 2,
  itemLabels = defaultItemLabels,
  onOpenChange,
  onSelect,
  triggerLabel = '더 보기',
  webHorizontalPlacement,
  webVerticalPlacement,
}: {
  compactTrigger?: boolean;
  disabled?: boolean;
  itemCount?: number;
  itemLabels?: string[];
  onOpenChange?: (open: boolean) => void;
  onSelect?: (key: string) => void;
  triggerLabel?: string;
  webHorizontalPlacement?: 'after' | 'end';
  webVerticalPlacement?: 'end';
}) {
  const items = Array.from({ length: Math.max(1, Math.min(8, itemCount)) }, (_, index) => {
    const key = `item-${index + 1}`;
    return {
      key,
      label: itemLabels[index]?.trim() || `항목 ${index + 1}`,
      onSelect: () => onSelect?.(key),
    };
  });

  return (
    <View style={styles.fixture}>
      <ActionMenu
        accessibilityLabel={`${triggerLabel} 메뉴`}
        disabled={disabled}
        items={items}
        onOpenChange={onOpenChange}
        renderTrigger={({ disabled: triggerDisabled, expanded, onPress, ref }) => (
          <Pressable
            accessibilityLabel={triggerLabel}
            accessibilityRole="button"
            disabled={triggerDisabled}
            aria-expanded={expanded}
            aria-haspopup="menu"
            onPress={onPress}
            ref={ref}
            style={[styles.trigger, compactTrigger ? styles.compactTrigger : undefined]}
          >
            <Text>{triggerLabel}</Text>
          </Pressable>
        )}
        webHorizontalPlacement={webHorizontalPlacement}
        webVerticalPlacement={webVerticalPlacement}
      />
    </View>
  );
}

function ActionMenuCollisionFixtures({ onSelect }: { onSelect?: (key: string) => void }) {
  return (
    <View style={styles.fixture}>
      <View accessibilityLabel="viewport collision fixture">
        <ActionMenuFixture
          {...repostFixtureProps}
          compactTrigger
          itemCount={1}
          onSelect={onSelect}
        />
      </View>
      <View accessibilityLabel="end-aligned menu fixture">
        <ActionMenuFixture
          {...repostFixtureProps}
          compactTrigger
          itemCount={1}
          webHorizontalPlacement="end"
        />
      </View>
      <View accessibilityLabel="after-end menu fixture">
        <ActionMenuFixture
          {...repostFixtureProps}
          compactTrigger
          itemCount={1}
          webHorizontalPlacement="after"
          webVerticalPlacement="end"
        />
      </View>
    </View>
  );
}

function ActionMenuBehaviorFixtures() {
  return (
    <View style={styles.fixture}>
      <View accessibilityLabel="외부 상호작용 fixture">
        <ActionMenuFixture {...repostFixtureProps} />
        <Pressable accessibilityLabel="바깥 버튼" accessibilityRole="button" style={styles.trigger}>
          <Text>바깥 버튼</Text>
        </Pressable>
      </View>
      <View accessibilityLabel="비활성 메뉴 fixture">
        <ActionMenuFixture {...repostFixtureProps} disabled />
      </View>
    </View>
  );
}

function ActionMenuItemStateFixture({ onSelect }: { onSelect?: (key: string) => void }) {
  const [copied, setCopied] = useState(false);

  return (
    <ActionMenu
      accessibilityLabel="더 보기 메뉴"
      items={[
        { key: 'save', label: '저장', onSelect: () => onSelect?.('save') },
        {
          dismissOnSelect: false,
          icon: Link2,
          key: 'copy-link',
          label: copied ? '링크 복사됨' : '링크 복사',
          onSelect: () => {
            setCopied(true);
            onSelect?.('copy-link');
          },
        },
        {
          disabled: true,
          key: 'disabled',
          label: '비활성 항목',
          onSelect: () => onSelect?.('disabled'),
        },
        {
          busy: true,
          disabled: true,
          key: 'busy',
          label: '처리 중인 항목',
          onSelect: () => onSelect?.('busy'),
        },
        {
          accessibilityLabel: '게시글 삭제',
          icon: Trash2,
          key: 'delete-post',
          label: '삭제',
          onSelect: () => onSelect?.('delete-post'),
          tone: 'danger',
        },
      ]}
      renderTrigger={({ expanded, onPress, ref }) => (
        <Pressable
          accessibilityLabel="더 보기"
          accessibilityRole="button"
          aria-expanded={expanded}
          aria-haspopup="menu"
          onPress={onPress}
          ref={ref}
          style={styles.compactTrigger}
        >
          <MoreHorizontal size={16} />
        </Pressable>
      )}
    />
  );
}

const meta = {
  args: {
    compactTrigger: false,
    disabled: false,
    itemCount: 2,
    itemLabels: defaultItemLabels,
    onOpenChange: fn(),
    onSelect: fn(),
    triggerLabel: '더 보기',
  },
  argTypes: {
    itemCount: { control: { max: 8, min: 1, step: 1, type: 'range' } },
    itemLabels: { control: 'object' },
  },
  component: ActionMenuFixture,
  excludeStories: [
    'DismissContract',
    'InteractionContract',
    'ItemStateContract',
    'SheetPresentationContract',
    'ViewportCollision',
  ],
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Action Menu',
} satisfies Meta<typeof ActionMenuFixture>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: {
    controls: {
      disable: false,
      include: ['compactTrigger', 'disabled', 'itemCount', 'itemLabels', 'triggerLabel'],
    },
  },
};

export const InteractionContract: Story = {
  args: {
    compactTrigger: false,
    disabled: false,
    itemCount: 2,
    itemLabels: defaultItemLabels,
    triggerLabel: '더 보기',
  },
  play: async ({ args, canvasElement, step }) => {
    args.onSelect?.mockClear();
    const canvas = within(canvasElement);
    const itemCount = Math.max(1, Math.min(8, args.itemCount ?? 2));
    const itemLabels = Array.from(
      { length: itemCount },
      (_, index) => args.itemLabels?.[index]?.trim() || `항목 ${index + 1}`,
    );
    const triggerLabel = args.triggerLabel ?? '더 보기';
    const trigger = canvas.getByRole('button', { name: triggerLabel });
    const onOpenChange = mocked(args.onOpenChange!);

    await step('메뉴 열기, 키보드 탐색, 닫기', async () => {
      expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
      onOpenChange.mockClear();
      await userEvent.click(trigger);
      expect(onOpenChange).toHaveBeenLastCalledWith(true);
      const menu = await screen.findByRole('menu', { name: `${triggerLabel} 메뉴` });
      const items = within(menu).getAllByRole('menuitem');
      expect(items.map((item) => item.textContent)).toEqual(itemLabels);
      expect(items[0]).toHaveFocus();
      if (items.length > 1) {
        await userEvent.keyboard('{ArrowDown}');
        expect(items[1]).toHaveFocus();
        await userEvent.keyboard('{ArrowUp}');
        expect(items[0]).toHaveFocus();
      }
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('menu', { name: `${triggerLabel} 메뉴` })).not.toBeInTheDocument();
      expect(onOpenChange).toHaveBeenLastCalledWith(false);
      expect(trigger).toHaveFocus();
    });

    await step('항목 선택과 callback 확인', async () => {
      onOpenChange.mockClear();
      await userEvent.click(trigger);
      expect(onOpenChange).toHaveBeenLastCalledWith(true);
      const menu = await screen.findByRole('menu', { name: `${triggerLabel} 메뉴` });
      await userEvent.click(within(menu).getByRole('menuitem', { name: itemLabels[0] }));
      expect(args.onSelect).toHaveBeenCalledOnce();
      expect(args.onSelect).toHaveBeenLastCalledWith('item-1');
      await waitFor(() =>
        expect(
          screen.queryByRole('menu', { name: `${triggerLabel} 메뉴` }),
        ).not.toBeInTheDocument(),
      );
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(onOpenChange).toHaveBeenLastCalledWith(false);
      expect(trigger).toHaveFocus();
    });
  },
};

export const DismissContract: Story = {
  render: () => <ActionMenuBehaviorFixtures />,
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement);

    await step('바깥 클릭과 Tab 이동으로 닫힘', async () => {
      const fixture = within(canvas.getByLabelText('외부 상호작용 fixture'));
      const trigger = fixture.getByRole('button', { name: '재게시' });
      Object.assign(trigger.style, { left: '160px', position: 'fixed', top: '80px' });
      await userEvent.click(trigger);
      await screen.findByRole('menu', { name: '재게시 메뉴' });
      await userEvent.click(fixture.getByRole('button', { name: '바깥 버튼' }));
      expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).not.toBeInTheDocument();

      await userEvent.click(trigger);
      await screen.findByRole('menu', { name: '재게시 메뉴' });
      await userEvent.tab();
      await userEvent.tab();
      expect(fixture.getByRole('button', { name: '바깥 버튼' })).toHaveFocus();
      expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).not.toBeInTheDocument();
    });

    await step('비활성 trigger는 메뉴를 열지 않음', async () => {
      const fixture = within(canvas.getByLabelText('비활성 메뉴 fixture'));
      const trigger = fixture.getByRole('button', { name: '재게시' });
      expect(trigger).toHaveAttribute('aria-disabled', 'true');
      trigger.click();
      expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).not.toBeInTheDocument();
    });
  },
};

export const ItemStateContract: Story = {
  render: (args) => <ActionMenuItemStateFixture onSelect={args.onSelect} />,
  play: async ({ args, canvasElement, step }) => {
    const onSelect = mocked(args.onSelect!);
    onSelect.mockClear();
    const trigger = within(canvasElement).getByRole('button', { name: '더 보기' });
    await userEvent.click(trigger);
    const menu = await screen.findByRole('menu', { name: '더 보기 메뉴' });

    await step('닫지 않는 항목은 목록이 바뀌어도 초점을 유지', async () => {
      await userEvent.keyboard('{ArrowDown}{Enter}');
      expect(onSelect).toHaveBeenCalledOnce();
      expect(onSelect).toHaveBeenLastCalledWith('copy-link');
      expect(await within(menu).findByRole('menuitem', { name: '링크 복사됨' })).toHaveFocus();
    });

    await step('비활성 항목과 처리 중인 항목은 실행되지 않음', async () => {
      onSelect.mockClear();
      await userEvent.keyboard('{ArrowDown}');
      const disabled = within(menu).getByRole('menuitem', { name: '비활성 항목' });
      expect(disabled).toHaveFocus();
      expect(disabled).toHaveAttribute('aria-disabled', 'true');
      await userEvent.keyboard('{Enter}');
      disabled.click();
      const busy = within(menu).getByRole('menuitem', { name: '처리 중인 항목' });
      expect(busy).toHaveAttribute('aria-busy', 'true');
      busy.click();
      expect(onSelect).not.toHaveBeenCalled();
      expect(menu).toBeVisible();
    });

    await step('마지막 항목을 실행하면 닫고 초점을 돌려줌', async () => {
      await userEvent.keyboard('{End}');
      expect(within(menu).getByRole('menuitem', { name: '게시글 삭제' })).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(onSelect).toHaveBeenCalledOnce();
      expect(onSelect).toHaveBeenLastCalledWith('delete-post');
      await waitFor(() => expect(menu).not.toBeInTheDocument());
      expect(trigger).toHaveFocus();
    });
  },
};

export const SheetPresentationContract: Story = {
  render: (args) => (
    <ActionMenuPresentationProvider presentation="sheet">
      <ActionMenuFixture {...repostFixtureProps} onSelect={args.onSelect} />
    </ActionMenuPresentationProvider>
  ),
  play: async ({ args, canvasElement }) => {
    const onSelect = mocked(args.onSelect!);
    onSelect.mockClear();
    const trigger = within(canvasElement).getByRole('button', { name: '재게시' });
    await userEvent.click(trigger);
    await screen.findByRole('menu', { name: '재게시 메뉴' });
    await userEvent.click(screen.getByTestId('action-menu-backdrop'));
    await waitFor(() =>
      expect(screen.queryByRole('menu', { name: '재게시 메뉴' })).not.toBeInTheDocument(),
    );
    expect(onSelect).not.toHaveBeenCalled();

    await userEvent.click(trigger);
    const menu = await screen.findByRole('menu', { name: '재게시 메뉴' });
    await userEvent.click(within(menu).getByRole('menuitem', { name: '인용 재게시' }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
    expect(onSelect).toHaveBeenLastCalledWith('item-2');
    expect(menu).not.toBeInTheDocument();
  },
};

export const ViewportCollision: Story = {
  render: (args) => <ActionMenuCollisionFixtures onSelect={args.onSelect} />,
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement);
    const ownerDocument = canvasElement.ownerDocument;
    const ownerWindow = ownerDocument.defaultView!;

    await step('화면 가장자리에서 메뉴 위치 확인', async () => {
      const collisionFixture = within(canvas.getByLabelText('viewport collision fixture'));
      const collisionTrigger = collisionFixture.getByRole('button', { name: '재게시' });
      Object.assign(collisionTrigger.style, {
        bottom: '8px',
        position: 'fixed',
        right: '8px',
      });
      await userEvent.click(collisionTrigger);
      const collisionMenu = await screen.findByRole('menu', { name: '재게시 메뉴' });
      const collisionItem = within(collisionMenu).getByRole('menuitem', { name: '재게시' });
      const expectCollisionGeometry = () => {
        const menuRect = collisionMenu.getBoundingClientRect();
        const triggerRect = collisionTrigger.getBoundingClientRect();
        const triggerCorners = [
          { x: triggerRect.left + 1, y: triggerRect.top + 1 },
          { x: triggerRect.right - 1, y: triggerRect.bottom - 1 },
        ];

        expect(menuRect.left).toBeGreaterThanOrEqual(0);
        expect(menuRect.top).toBeGreaterThanOrEqual(0);
        expect(menuRect.right).toBeLessThanOrEqual(ownerDocument.documentElement.clientWidth);
        expect(menuRect.bottom).toBeLessThanOrEqual(ownerDocument.documentElement.clientHeight);
        for (const point of triggerCorners) {
          expect(collisionItem.contains(ownerDocument.elementFromPoint(point.x, point.y))).toBe(
            true,
          );
        }
      };
      await waitFor(expectCollisionGeometry);

      Object.assign(collisionTrigger.style, { bottom: '40px', right: '40px' });
      ownerDocument.dispatchEvent(new Event('scroll'));
      await waitFor(expectCollisionGeometry);
      Object.assign(collisionTrigger.style, { bottom: '72px', right: '72px' });
      ownerWindow.dispatchEvent(new Event('resize'));
      await waitFor(expectCollisionGeometry);
      await userEvent.keyboard('{Escape}');
    });

    await step('끝 정렬 메뉴의 화면 경계 보정 확인', async () => {
      const endAlignedFixture = within(canvas.getByLabelText('end-aligned menu fixture'));
      const endAlignedTrigger = endAlignedFixture.getByRole('button', { name: '재게시' });
      Object.assign(endAlignedTrigger.style, {
        bottom: '160px',
        position: 'fixed',
        right: '160px',
      });
      await userEvent.click(endAlignedTrigger);
      const endAlignedMenu = await screen.findByRole('menu', { name: '재게시 메뉴' });
      const endAlignedItem = within(endAlignedMenu).getByRole('menuitem', { name: '재게시' });
      const expectEndAlignedGeometry = () => {
        const menuRect = endAlignedMenu.getBoundingClientRect();
        const triggerRect = endAlignedTrigger.getBoundingClientRect();

        expect(menuRect.left).toBeGreaterThanOrEqual(0);
        expect(menuRect.right).toBeLessThanOrEqual(ownerDocument.documentElement.clientWidth);
        for (const point of [
          { x: triggerRect.left + 1, y: triggerRect.top + 1 },
          { x: triggerRect.right - 1, y: triggerRect.bottom - 1 },
        ]) {
          expect(endAlignedItem.contains(ownerDocument.elementFromPoint(point.x, point.y))).toBe(
            true,
          );
        }
      };
      await waitFor(expectEndAlignedGeometry);
      expect(endAlignedMenu.getBoundingClientRect().left).toBeLessThan(
        endAlignedTrigger.getBoundingClientRect().left,
      );

      Object.assign(endAlignedTrigger.style, { left: '8px', right: 'auto' });
      ownerDocument.dispatchEvent(new Event('scroll'));
      await waitFor(expectEndAlignedGeometry);
      await userEvent.keyboard('{Escape}');
    });

    await step('trigger 오른쪽 바깥에 위로 열림', async () => {
      const afterEndFixture = within(canvas.getByLabelText('after-end menu fixture'));
      const afterEndTrigger = afterEndFixture.getByRole('button', { name: '재게시' });
      Object.assign(afterEndTrigger.style, {
        left: '160px',
        position: 'fixed',
        top: '160px',
      });
      await userEvent.click(afterEndTrigger);
      const afterEndMenu = await screen.findByRole('menu', { name: '재게시 메뉴' });

      await waitFor(() => {
        const menuRect = afterEndMenu.getBoundingClientRect();
        const triggerRect = afterEndTrigger.getBoundingClientRect();
        expect(menuRect.left).toBeGreaterThanOrEqual(triggerRect.right);
        expect(menuRect.bottom).toBeLessThanOrEqual(triggerRect.bottom + 1);
      });
      await userEvent.keyboard('{Escape}');
    });
  },
};

export const LongMenuWithError: Story = {
  render: (args) => (
    <ActionMenu
      accessibilityLabel="긴 작업 메뉴"
      error="작업을 완료하지 못했습니다. 다시 시도해 주세요."
      items={Array.from({ length: 24 }, (_, index) => ({
        key: `long-${index}`,
        label: `작업 ${index + 1}`,
        onSelect: () => args.onSelect?.(`long-${index}`),
      }))}
      renderTrigger={({ onPress, ref, expanded }) => (
        <Pressable
          ref={ref}
          onPress={onPress}
          aria-expanded={expanded}
          accessibilityRole="button"
          accessibilityLabel="긴 작업 열기"
          style={styles.trigger}
        >
          <Text>긴 작업 열기</Text>
        </Pressable>
      )}
    />
  ),
  play: async ({ args, canvasElement }) => {
    args.onSelect?.mockClear();
    const trigger = within(canvasElement).getByRole('button', { name: '긴 작업 열기' });
    await userEvent.click(trigger);
    const menu = await screen.findByRole('menu', { name: '긴 작업 메뉴' });
    const error = screen.getByRole('alert');
    const last = within(menu).getByRole('menuitem', { name: '작업 24' });
    await userEvent.keyboard('{End}');
    expect(last).toHaveFocus();
    error.scrollIntoView({ block: 'nearest' });
    await waitFor(() => {
      for (const element of [last, error]) {
        const bounds = element.getBoundingClientRect();
        expect(bounds.top).toBeGreaterThanOrEqual(0);
        expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight);
      }
    });
    await userEvent.click(last);
    await waitFor(() => expect(args.onSelect).toHaveBeenCalledWith('long-23'));
    await waitFor(() =>
      expect(screen.queryByRole('menu', { name: '긴 작업 메뉴' })).not.toBeInTheDocument(),
    );
    expect(trigger).toHaveFocus();
  },
};

const styles = StyleSheet.create({
  compactTrigger: { height: 28, minHeight: 28, padding: 0, width: 50 },
  fixture: { gap: spacing.md },
  trigger: { alignSelf: 'flex-start', minHeight: 44, padding: spacing.md },
});
