import { View } from 'react-native';
import { expect, within } from 'storybook/test';
import { TimestampText } from '@/components/ui/TimestampText';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  args: { children: '2026년 12월 26일 오후 4시 30분' },
  component: TimestampText,
  title: 'KOSMO/Components/Timestamp Text',
} satisfies Meta<typeof TimestampText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NarrowContainer: Story = {
  render: (args) => (
    <View accessibilityLabel="좁은 영역" role="group" style={{ width: 96 }}>
      <TimestampText>방금</TimestampText>
      <TimestampText {...args} />
    </View>
  ),
  play: async ({ canvasElement }) => {
    const container = within(canvasElement).getByRole('group', { name: '좁은 영역' });
    const short = within(container).getByText('방금');
    const long = within(container).getByText('2026년 12월 26일 오후 4시 30분');
    expect(long.getBoundingClientRect().height).toBeLessThanOrEqual(
      short.getBoundingClientRect().height,
    );
    expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth);
  },
};
