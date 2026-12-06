import { View } from 'react-native';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ListItem } from '@/components/ui/ListItem';
import baseMeta from './ListItem.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/ListItem/Tests',
} satisfies Meta<typeof ListItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PressCallsHandler: Story = {
  args: { title: '누르기', onPress: fn() },
  render: (args) => <ListItem {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText('누르기'));
    await expect(args.onPress).toHaveBeenCalledTimes(1);
  },
};

export const DisabledDoesNotPress: Story = {
  args: { disabled: true, title: '비활성', onPress: fn() },
  render: (args) => <ListItem {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText('비활성'));
    await expect(args.onPress).not.toHaveBeenCalled();
  },
};

export const MenuItemRolePress: Story = {
  args: { title: '메뉴 누르기', variant: 'menuitem', onPress: fn() },
  render: (args) => (
    <View role="menu">
      <ListItem {...args} />
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('menuitem', { name: '메뉴 누르기' }));
    await expect(args.onPress).toHaveBeenCalledTimes(1);
  },
};

export const SelectedOptionState: Story = {
  args: { itemRole: 'option', selected: true, title: '선택 항목', onPress: fn() },
  render: (args) => (
    // RN Role 타입에 listbox가 없어 웹 role을 직접 넘긴다.
    <View aria-label="선택 목록" {...({ role: 'listbox' } as Record<string, unknown>)}>
      <ListItem {...args} />
    </View>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('option', { selected: true })).toBeVisible();
  },
};
