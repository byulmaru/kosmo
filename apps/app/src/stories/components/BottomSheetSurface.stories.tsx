import { Text, View } from 'react-native';
import { expect, fn, userEvent, within } from 'storybook/test';
import { BottomSheetSurface } from '@/components/ui/BottomSheetSurface';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  args: { children: null, closeDisabled: false, onClose: fn() },
  argTypes: { children: { control: false } },
  component: BottomSheetSurface,
  render: (args) => (
    <View style={{ height: 640, justifyContent: 'flex-end' }}>
      <BottomSheetSurface {...args}>
        <Text>시트 안의 내용</Text>
      </BottomSheetSurface>
    </View>
  ),
  title: 'KOSMO/Components/Bottom Sheet Surface',
} satisfies Meta<typeof BottomSheetSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Expandable: Story = {
  args: { initialHeight: 240 },
  play: async ({ args, canvasElement }) => {
    const onClose = args.onClose as ReturnType<typeof fn>;
    onClose.mockClear();
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: '시트 펼치기' }));
    await userEvent.click(canvas.getByRole('button', { name: '시트 접기' }));
    expect(canvas.getByRole('button', { name: '시트 펼치기' })).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
  },
};

export const FitContent: Story = {
  play: async ({ args, canvasElement }) => {
    const onClose = args.onClose as ReturnType<typeof fn>;
    onClose.mockClear();
    await userEvent.click(within(canvasElement).getByRole('button', { name: '시트 닫기' }));
    expect(onClose).toHaveBeenCalledOnce();
  },
};

export const CloseDisabled: Story = {
  args: { closeDisabled: true },
  play: async ({ args, canvasElement }) => {
    const onClose = args.onClose as ReturnType<typeof fn>;
    onClose.mockClear();
    const handle = within(canvasElement).getByRole('button', { name: '시트 닫기' });
    expect(handle).toBeDisabled();
    handle.click();
    expect(onClose).not.toHaveBeenCalled();
  },
};
