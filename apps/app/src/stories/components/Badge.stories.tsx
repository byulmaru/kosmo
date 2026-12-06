import { View } from 'react-native';
import { expect, within } from 'storybook/test';
import { Badge } from '@/components/ui/Badge';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  argTypes: {
    tone: { control: 'inline-radio', options: ['primary', 'inverse', 'danger'] },
  },
  component: Badge,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Badge',
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  args: { count: 3, tone: 'primary' },
  parameters: { controls: { disable: false, include: ['tone'] } },
  render: ({ tone }) => (
    <Catalog>
      <Badge count={3} tone={tone} />
    </Catalog>
  ),
};

export const Count: Story = {
  args: { count: 1, tone: 'primary' },
  render: () => (
    <Catalog>
      <Section title="숫자">
        <View style={{ flexDirection: 'row', gap: space[12] }}>
          <Badge count={1} tone="primary" />
          <Badge count={9} tone="primary" />
          <Badge count={10} tone="primary" />
          <Badge count={99} tone="inverse" />
        </View>
      </Section>
    </Catalog>
  ),
};

export const CountOverflow: Story = {
  args: { count: 10, tone: 'primary' },
  parameters: { controls: { disable: true } },
  render: () => (
    <Catalog>
      <Badge count={10} tone="primary" />
    </Catalog>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('9+')).toBeVisible();
    await expect(canvas.queryByText('10')).toBeNull();
  },
};

export const Dots: Story = {
  args: { dot: true, tone: 'primary' },
  render: () => (
    <Catalog>
      <Section title="점">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[16] }}>
          <Badge dot size={8} tone="primary" />
          <Badge dot size={12} ring tone="primary" />
          <Badge dot size={8} tone="inverse" />
          <Badge dot size={8} tone="danger" />
        </View>
      </Section>
    </Catalog>
  ),
};

export const Labels: Story = {
  args: { label: '공개', tone: 'primary' },
  render: () => (
    <Catalog>
      <Section title="라벨">
        <View style={{ alignItems: 'flex-start', gap: space[8] }}>
          <Badge label="업로드 실패" tone="danger" />
          <Badge label="원본 다시 선택 필요" tone="danger" />
          <Badge label="공개" tone="primary" />
          <Badge label="임시" tone="inverse" />
          <Text>라벨은 글자로 읽힌다</Text>
        </View>
      </Section>
    </Catalog>
  ),
};
