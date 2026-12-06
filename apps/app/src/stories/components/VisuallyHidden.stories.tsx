import { View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { VisuallyHidden } from '@/components/ui/VisuallyHidden';
import { space } from '@/theme/tokens';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  args: { children: '화면에는 보이지 않고 보조기술에만 읽히는 안내입니다.' },
  argTypes: {
    accessibilityLiveRegion: { control: 'inline-radio', options: ['none', 'polite', 'assertive'] },
    children: { control: 'text' },
  },
  component: VisuallyHidden,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/VisuallyHidden',
} satisfies Meta<typeof VisuallyHidden>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: {
    controls: { disable: false, include: ['children', 'accessibilityLiveRegion'] },
  },
  render: ({ accessibilityLiveRegion, ...args }) => (
    <View style={{ gap: space[12], width: 240 }}>
      <Text>이 아래의 글자는 화면에 보이지 않는다.</Text>
      <VisuallyHidden
        {...args}
        accessibilityLiveRegion={
          accessibilityLiveRegion === 'none' ? undefined : accessibilityLiveRegion
        }
      />
      <Text>위 문장은 보이는 본문이다.</Text>
    </View>
  ),
};

export const LiveStatus: Story = {
  render: () => (
    <Catalog>
      <Section title="Live status">
        <View style={{ gap: space[12], width: 240 }}>
          <Text>목록을 새로 불러왔다.</Text>
          <VisuallyHidden accessibilityLiveRegion="polite" role="status">
            게시글을 더 불러오는 중입니다.
          </VisuallyHidden>
        </View>
      </Section>
    </Catalog>
  ),
};
