import { StyleSheet, View } from 'react-native';
import { fn } from 'storybook/test';
import { TextInput } from '@/components/ui/TextInput';
import { space } from '@/theme/tokens';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ComponentProps } from 'react';

type TextInputStoryArgs = ComponentProps<typeof TextInput> & {
  containerWidth?: number;
};

const meta = {
  args: {
    editable: true,
    onBlur: fn(),
    onChangeText: fn(),
    onFocus: fn(),
    placeholder: '내용을 입력하세요',
    tone: 'default',
    variant: 'copyL',
  },
  component: TextInput,
  parameters: { controls: { disable: true } },
  render: ({ containerWidth, ...args }: TextInputStoryArgs) => (
    <View style={[styles.playground, { width: containerWidth }]}>
      <TextInput {...args} />
    </View>
  ),
  title: 'KOSMO/Components/Text Input',
} satisfies Meta<TextInputStoryArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  args: { containerWidth: 480 },
  argTypes: {
    containerWidth: {
      control: { max: 720, min: 240, step: 40, type: 'range' },
      description: 'Storybook fixture width in pixels',
    },
    tone: { control: 'inline-radio', options: ['default', 'muted'] },
    variant: {
      control: 'select',
      options: [
        'headingM',
        'headingS',
        'copyL',
        'copyM',
        'copyS',
        'labelL',
        'labelM',
        'labelS',
        'contentM',
      ],
    },
  },
  parameters: {
    controls: {
      disable: false,
      include: ['containerWidth', 'editable', 'placeholder', 'tone', 'variant'],
    },
  },
};

export const RepresentativeStates: Story = {
  render: () => (
    <View style={styles.catalog}>
      <TextInput accessibilityLabel="기본" defaultValue="기본 값" />
      <TextInput accessibilityLabel="흐린 색" defaultValue="흐린 색 값" tone="muted" />
      <TextInput accessibilityLabel="비활성" editable={false} value="수정할 수 없는 값" />
      <TextInput
        accessibilityLabel="여러 줄"
        multiline
        placeholder="여러 줄 본문"
        style={styles.multiline}
        variant="contentM"
      />
    </View>
  ),
};

const styles = StyleSheet.create({
  catalog: { gap: space[16], maxWidth: 480 },
  multiline: { minHeight: 120 },
  playground: { maxWidth: '100%' },
});
