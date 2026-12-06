import { View } from 'react-native';
import { Progress } from '@/components/ui/Progress';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  argTypes: {
    total: { control: { max: 8, min: 1, step: 1, type: 'range' } },
    value: { control: { max: 8, min: 1, step: 1, type: 'range' } },
  },
  component: Progress,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Progress',
} satisfies Meta<typeof Progress>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  args: { accessibilityLabel: '진행률', total: 5, value: 2 },
  parameters: { controls: { disable: false, include: ['total', 'value'] } },
  render: ({ total, value }) => (
    <Catalog>
      <Progress accessibilityLabel="진행률" total={total} value={value} />
    </Catalog>
  ),
};

export const Steps: Story = {
  args: { accessibilityLabel: '진행률', total: 5, value: 1 },
  render: () => (
    <Catalog>
      <Section title="단계">
        <View style={{ gap: space[12] }}>
          <View style={{ gap: space[4] }}>
            <Text tone="secondary">1 / 5</Text>
            <Progress accessibilityLabel="1 / 5단계" total={5} value={1} />
          </View>
          <View style={{ gap: space[4] }}>
            <Text tone="secondary">3 / 5</Text>
            <Progress accessibilityLabel="3 / 5단계" total={5} value={3} />
          </View>
          <View style={{ gap: space[4] }}>
            <Text tone="secondary">5 / 5</Text>
            <Progress accessibilityLabel="5 / 5단계" total={5} value={5} />
          </View>
          <View style={{ gap: space[4] }}>
            <Text tone="secondary">1 / 3</Text>
            <Progress accessibilityLabel="1 / 3단계" total={3} value={1} />
          </View>
        </View>
      </Section>
    </Catalog>
  ),
};
