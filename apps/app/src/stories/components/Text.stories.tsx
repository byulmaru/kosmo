import { View } from 'react-native';
import { expect, within } from 'storybook/test';
import { Text } from '@/components/ui/Text';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { PropsWithChildren } from 'react';
import type { TextTone, TextVariant } from '@/components/ui/Text';

const variants = [
  'headingM',
  'headingS',
  'copyL',
  'copyM',
  'copyS',
  'labelL',
  'labelM',
  'labelS',
  'contentM',
  'contentL',
] as const satisfies readonly TextVariant[];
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

const longSentence =
  '별마루는 서로 다른 서버의 사람들이 한 타임라인에서 만나는 공간입니다. 문장이 길어져 여러 줄로 줄바꿈되어도 줄 간격과 글자 크기가 유지되어야 합니다.';
const longToken =
  'https://kosmo.example/very/long/path/that/does/not/break/on/spaces/at/all/0123456789';

// tone="inverse"와 "onMedia"는 어두운 바탕에서만 읽히므로 비교용 바탕만 story에서 둔다. onMedia는 사진 위
// 글자라 테마를 따르지 않는 검은색 위에서 확인한다.
function InverseBackground({ children, fixed = false }: PropsWithChildren<{ fixed?: boolean }>) {
  const theme = useTheme();
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        backgroundColor: fixed ? theme.fixedBlack : theme.backgroundInverse,
        padding: space[8],
      }}
    >
      {children}
    </View>
  );
}

const meta = {
  args: { children: '별마루에서 모두의 이야기를 읽어요', tone: 'default', variant: 'copyL' },
  argTypes: {
    tone: { control: 'select', options: tones },
    variant: { control: 'select', options: variants },
  },
  component: Text,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Text',
} satisfies Meta<typeof Text>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: { controls: { disable: false, include: ['children', 'tone', 'variant'] } },
  render: (args) => <Text {...args} />,
};

export const Variants: Story = {
  render: () => (
    <Catalog>
      <Section title="Variants">
        {variants.map((variant) => (
          <Text key={variant} variant={variant}>
            {variant} 별마루에서 모두의 이야기를 읽어요
          </Text>
        ))}
      </Section>
    </Catalog>
  ),
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getAllByRole('heading')).toHaveLength(2);
    expect(canvas.getByRole('heading', { name: /^headingM/ })).toBeVisible();
    expect(canvas.getByRole('heading', { name: /^headingS/ })).toBeVisible();
  },
};

export const Tones: Story = {
  render: () => (
    <Catalog>
      <Section title="Tones">
        {tones.map((tone) =>
          tone === 'inverse' || tone === 'onMedia' ? (
            <InverseBackground fixed={tone === 'onMedia'} key={tone}>
              <Text tone={tone}>{tone} 별마루에서 모두의 이야기를 읽어요</Text>
            </InverseBackground>
          ) : (
            <Text key={tone} tone={tone}>
              {tone} 별마루에서 모두의 이야기를 읽어요
            </Text>
          ),
        )}
      </Section>
    </Catalog>
  ),
};

export const NestedInheritance: Story = {
  render: () => (
    <Catalog>
      <Section title="Nested Text inherits unspecified variant and tone">
        <Text tone="secondary" variant="copyL">
          부모의 variant와 tone을 따르는 문장 안에서 <Text>아무것도 지정하지 않은 중첩</Text>은
          그대로 이어받고, <Text tone="danger">tone만 지정한 중첩</Text>은 색만 바뀌며,{' '}
          <Text variant="labelL">variant만 지정한 중첩</Text>은 글꼴만 바뀝니다.
        </Text>
      </Section>
    </Catalog>
  ),
};

export const LongContent: Story = {
  render: () => (
    <View style={{ gap: space[16], maxWidth: 240, width: '100%' }}>
      <Text variant="headingS">{longSentence}</Text>
      <Text>{longSentence}</Text>
      <Text numberOfLines={2}>{longSentence}</Text>
      <Text variant="contentM">{longToken}</Text>
    </View>
  ),
};
