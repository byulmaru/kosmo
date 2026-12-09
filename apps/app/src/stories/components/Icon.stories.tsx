import { Bell } from 'lucide-react-native';
import { View } from 'react-native';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { IconSize } from '@/components/ui/Icon';
import type { TextTone } from '@/components/ui/Text';

const sizes = [16, 18, 20, 24, 48, 64] as const satisfies readonly IconSize[];
const tones = [
  'default',
  'secondary',
  'muted',
  'disabled',
  'inverse',
  'danger',
  'link',
  'onMedia',
] as const satisfies readonly TextTone[];

const meta = {
  args: { icon: Bell, size: 24, tone: 'default' },
  argTypes: {
    size: { control: 'inline-radio', options: sizes },
    tone: { control: 'select', options: tones },
  },
  component: Icon,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Icon',
} satisfies Meta<typeof Icon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: {
    controls: { disable: false, include: ['size', 'tone'] },
  },
  render: ({ icon, size, tone }) => (
    <View style={{ padding: space[12] }}>
      <Icon icon={icon} size={size} tone={tone} />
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
              <Icon icon={Bell} size={size} />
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

// onMedia는 사진 위 흰색 고정 아이콘이라 테마를 따르지 않는 검은 바탕에서 확인한다.
function ToneRow({ tone }: { tone: (typeof tones)[number] }) {
  const theme = useTheme();
  return (
    <View
      style={{
        alignItems: 'center',
        alignSelf: 'flex-start',
        backgroundColor: tone === 'onMedia' ? theme.fixedBlack : undefined,
        flexDirection: 'row',
        gap: space[8],
      }}
    >
      <Icon icon={Bell} size={20} tone={tone} />
      <Text tone={tone === 'onMedia' ? 'onMedia' : 'default'} variant="labelM">
        {tone}
      </Text>
    </View>
  );
}

export const Tones: Story = {
  render: () => (
    <Catalog>
      <Section title="Tones">
        <View style={{ gap: space[8] }}>
          {tones.map((tone) => (
            <ToneRow key={tone} tone={tone} />
          ))}
        </View>
      </Section>
    </Catalog>
  ),
};
