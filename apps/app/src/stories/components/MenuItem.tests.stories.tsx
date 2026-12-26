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

export const DisabledMenuItem: Story = {
  ...MenuItemRolePress,
  args: { disabled: true, title: '비활성 메뉴', onPress: fn() },
  play: async ({ args, canvasElement }) => {
    const item = within(canvasElement).getByRole('menuitem', { name: '비활성 메뉴' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    item.click();
    expect(args.onPress).not.toHaveBeenCalled();
  },
};

export const SelectedOptionState: Story = {
  args: { role: 'option', title: '선택 항목' },
  render: () => (
    <View aria-label="선택 목록" {...({ role: 'listbox' } as Record<string, unknown>)}>
      <MenuItem role="option" selected title="선택됨" onPress={fn()} />
      <MenuItem aria-selected role="option" title="키보드로 가리킴" onPress={fn()} />
      <MenuItem role="option" title="기본" onPress={fn()} />
    </View>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('option', { name: '선택됨' })).toHaveAttribute('aria-selected', 'true');
    expect(canvas.getByRole('option', { name: '키보드로 가리킴' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(canvas.getByRole('option', { name: '기본' })).toHaveAttribute('aria-selected', 'false');
  },
};

export const TruncatedTitle: Story = {
  args: { title: '짧은 이름' },
  render: (args) => (
    <View role="menu" style={{ width: 160 }}>
      <MenuItem {...args} onPress={fn()} />
      <MenuItem title="한 줄에 다 들어가지 않는 아주 긴 메뉴 이름" truncate onPress={fn()} />
    </View>
  ),
  play: async ({ canvasElement }) => {
    const [short, long] = within(canvasElement).getAllByRole('menuitem');
    expect(long.getBoundingClientRect().height).toBeLessThanOrEqual(
      short.getBoundingClientRect().height,
    );
  },
};
