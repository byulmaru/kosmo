import { Search } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Icon } from '@/components/ui/Icon';
import { TextArea, TextField } from '@/components/ui/TextField';
import { space } from '@/theme/tokens';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ComponentProps } from 'react';

type TextFieldStoryArgs = ComponentProps<typeof TextField> & {
  containerWidth?: number;
};

const meta = {
  args: {
    editable: true,
    label: '이름',
    onBlur: fn(),
    onChangeText: fn(),
    onFocus: fn(),
    placeholder: '이름을 입력하세요',
  },
  component: TextField,
  excludeStories: ['TypingAndFocus'],
  parameters: { controls: { disable: true } },
  render: ({ containerWidth, ...args }: TextFieldStoryArgs) => (
    <View style={[styles.playground, { width: containerWidth }]}>
      <TextField key={args.defaultValue} {...args} />
    </View>
  ),
  title: 'KOSMO/Components/Text Field',
} satisfies Meta<TextFieldStoryArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  args: { containerWidth: 480 },
  argTypes: {
    containerWidth: {
      control: { max: 720, min: 240, step: 40, type: 'range' },
      description: 'Storybook fixture width in pixels',
    },
  },
  parameters: {
    controls: {
      disable: false,
      include: ['containerWidth', 'defaultValue', 'editable', 'error', 'label', 'placeholder'],
    },
  },
};

export const TypingAndFocus: Story = {
  args: {
    containerWidth: 480,
    defaultValue: '코스모',
    editable: true,
    error: '입력값을 확인해 주세요.',
    label: '이름',
    placeholder: '이름을 입력하세요',
  },
  play: async ({ args, canvasElement, step }) => {
    args.onBlur?.mockClear();
    args.onChangeText?.mockClear();
    args.onFocus?.mockClear();
    const input = within(canvasElement).getByRole('textbox', { name: args.label ?? '이름' });

    await step('오류 문구를 입력과 연결하고 알린다', async () => {
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveAccessibleDescription('입력값을 확인해 주세요.');
      expect(within(canvasElement).getByText('입력값을 확인해 주세요.')).toHaveAttribute(
        'aria-live',
        'polite',
      );
    });

    await step('입력 포커스와 값 변경', async () => {
      await userEvent.click(input);
      await userEvent.clear(input);
      await userEvent.type(input, '코스모');
      expect(input).toHaveValue('코스모');
      expect(args.onFocus).toHaveBeenCalledOnce();
      expect(args.onChangeText).toHaveBeenLastCalledWith('코스모');
    });

    await step('포커스 이동과 blur callback', async () => {
      await userEvent.tab();
      expect(args.onBlur).toHaveBeenCalledOnce();
    });
  },
};

export const RepresentativeStates: Story = {
  render: () => (
    <View style={styles.catalog}>
      <TextField defaultValue="입력된 값" label="입력 완료" />
      <TextField error="입력값을 확인해 주세요." label="오류" value="잘못된 값" />
      <TextField editable={false} label="비활성" value="수정할 수 없는 값" />
      <TextField label="보조 값" tone="muted" value="흐린 색 값" />
      <TextArea label="여러 줄 입력" placeholder="본문을 입력하세요." />
    </View>
  ),
};

export const LeadingSlot: Story = {
  render: () => (
    <View style={styles.catalog}>
      <TextField
        accessibilityLabel="반응 검색"
        leading={<Icon icon={Search} size={20} tone="secondary" />}
        placeholder="반응 검색"
      />
    </View>
  ),
};

const styles = StyleSheet.create({
  catalog: { gap: space[16], maxWidth: 480 },
  playground: { maxWidth: '100%' },
});
