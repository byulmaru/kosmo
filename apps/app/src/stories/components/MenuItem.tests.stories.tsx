import { View } from 'react-native';
import { expect, fn, userEvent, within } from 'storybook/test';
import { MenuItem } from '@/components/ui/MenuItem';
import baseMeta from './MenuItem.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/MenuItem/Tests',
} satisfies Meta<typeof MenuItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MenuItemRolePress: Story = {
  args: { title: '메뉴 누르기', onPress: fn() },
  render: (args) => (
    <View role="menu">
      <MenuItem {...args} />
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('menuitem', { name: '메뉴 누르기' }));
    await expect(args.onPress).toHaveBeenCalledTimes(1);
  },
};

// 위쪽 구분선은 테두리로 그려야 항목 높이와 글자 위치가 이전 구현과 같다. 포커스 링도 브라우저 기본값을 쓴다.
export const MenuItemTopDividerAndFocus: Story = {
  args: { title: '첫째' },
  render: () => (
    <View role="menu">
      <MenuItem title="첫째" onPress={fn()} />
      <MenuItem divider title="둘째" onPress={fn()} />
    </View>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const second = canvas.getByRole('menuitem', { name: '둘째' });
    await expect(getComputedStyle(second).borderTopWidth).toBe('1px');
    await userEvent.tab();
    const first = canvas.getByRole('menuitem', { name: '첫째' });
    await expect(first).toHaveFocus();
    await expect(getComputedStyle(first).outlineStyle).not.toBe('solid');
  },
};

export const SelectedOptionState: Story = {
  args: { role: 'option', selected: true, title: '선택 항목', onPress: fn() },
  render: (args) => (
    // RN Role 타입에 listbox가 없어 웹 role을 직접 넘긴다.
    <View aria-label="선택 목록" {...({ role: 'listbox' } as Record<string, unknown>)}>
      <MenuItem {...args} />
    </View>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('option', { selected: true })).toBeVisible();
  },
};
