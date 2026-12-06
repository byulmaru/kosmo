import { View } from 'react-native';
import { Separator } from '@/components/ui/Separator';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  args: { orientation: 'horizontal', tone: 'subtle' },
  argTypes: {
    orientation: { control: 'inline-radio', options: ['horizontal', 'vertical'] },
    tone: { control: 'inline-radio', options: ['subtle', 'default'] },
  },
  component: Separator,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Separator',
} satisfies Meta<typeof Separator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: { controls: { disable: false, include: ['orientation', 'tone'] } },
  render: ({ orientation, ...args }) =>
    orientation === 'vertical' ? (
      <View style={{ flexDirection: 'row', gap: space[12], height: 48 }}>
        <Text>왼쪽</Text>
        <Separator {...args} orientation={orientation} />
        <Text>오른쪽</Text>
      </View>
    ) : (
      <View style={{ gap: space[12], width: 240 }}>
        <Text>위</Text>
        <Separator {...args} orientation={orientation} />
        <Text>아래</Text>
      </View>
    ),
};

export const Orientations: Story = {
  render: () => (
    <Catalog>
      <Section title="Horizontal">
        <View style={{ gap: space[12] }}>
          <Text>subtle</Text>
          <Separator tone="subtle" />
          <Text>default</Text>
          <Separator tone="default" />
          <Text>margin은 style로 준다</Text>
          <Separator style={{ marginVertical: space[8] }} />
          <Text>끝</Text>
        </View>
      </Section>
      <Section title="Vertical">
        <View style={{ flexDirection: 'row', gap: space[12], height: 48 }}>
          <Text>subtle</Text>
          <Separator orientation="vertical" tone="subtle" />
          <Text>default</Text>
          <Separator orientation="vertical" tone="default" />
          <Text>끝</Text>
        </View>
      </Section>
    </Catalog>
  ),
};
