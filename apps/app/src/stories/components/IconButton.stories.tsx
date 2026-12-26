import { XIcon } from 'lucide-react-native';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Row } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  args: {
    accessibilityLabel: '닫기',
    children: <Icon icon={XIcon} size={20} />,
    onBlur: fn(),
    onFocus: fn(),
    onPress: fn(),
  },
  argTypes: {
    children: { control: false },
    size: { control: 'select', options: [32, 36, 40, 44, 48] },
    tone: { control: 'inline-radio', options: ['default', 'scrim', 'inverse', 'overlay'] },
  },
  component: IconButton,
  title: 'KOSMO/Components/Icon Button',
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Interaction: Story = {
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: '닫기' });
    for (const callback of [args.onBlur, args.onFocus, args.onPress]) {
      (callback as ReturnType<typeof fn>).mockClear();
    }
    await userEvent.tab();
    expect(button).toHaveFocus();
    expect(args.onFocus).toHaveBeenCalledOnce();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(button);
    expect(args.onPress).toHaveBeenCalledTimes(2);
    await userEvent.tab();
    expect(args.onBlur).toHaveBeenCalledOnce();
  },
};

export const Disabled: Story = {
  args: { accessibilityState: { busy: true, expanded: true }, disabled: true },
  play: async ({ args, canvasElement }) => {
    const onPress = args.onPress as ReturnType<typeof fn>;
    onPress.mockClear();
    const button = within(canvasElement).getByRole('button', { name: '닫기' });
    expect(button).toBeDisabled();
    button.click();
    expect(onPress).not.toHaveBeenCalled();
  },
};

export const TouchTarget: Story = {
  render: ({ children, ...args }) => (
    <Row>
      <IconButton {...args} accessibilityLabel="기본 크기" style={{ width: 12 }}>
        {children}
      </IconButton>
      <IconButton {...args} accessibilityLabel="넓은 입력 영역" size={32} touchTarget={48}>
        {children}
      </IconButton>
    </Row>
  ),
  play: async ({ canvasElement }) => {
    for (const [name, minimum] of [
      ['기본 크기', 32],
      ['넓은 입력 영역', 48],
    ] as const) {
      const rect = within(canvasElement).getByRole('button', { name }).getBoundingClientRect();
      expect(rect.width).toBeGreaterThanOrEqual(minimum);
      expect(rect.height).toBeGreaterThanOrEqual(minimum);
    }
  },
};

export const Link: Story = {
  args: { accessibilityLabel: '뒤로', accessibilityRole: 'link' },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).getByRole('link', { name: '뒤로' })).toBeVisible();
  },
};
