import { View } from 'react-native';
import { Emoji } from '@/components/ui/Emoji';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { EmojiSize } from '@/components/ui/Emoji';

const sizes = [20, 24] as const satisfies readonly EmojiSize[];

const meta = {
  args: { children: '❤️', size: 20 },
  argTypes: {
    children: { control: 'text' },
    size: { control: 'inline-radio', options: sizes },
  },
  component: Emoji,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Emoji',
} satisfies Meta<typeof Emoji>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: { controls: { disable: false, include: ['children', 'size'] } },
  render: ({ children, size }) => (
    <View style={{ padding: space[12] }}>
      <Emoji size={size}>{children}</Emoji>
    </View>
  ),
};

export const Sizes: Story = {
  render: () => (
    <Catalog>
      <Section title="Sizes">
        <View style={{ alignItems: 'flex-end', flexDirection: 'row', gap: space[12] }}>
          {sizes.map((size) => (
            <View key={size} style={{ alignItems: 'center', gap: space[4] }}>
              <Emoji size={size}>🎉</Emoji>
              <Text tone="muted" variant="labelS">
                {String(size)}
              </Text>
            </View>
          ))}
        </View>
      </Section>
    </Catalog>
  ),
};
