import { useState } from 'react';
import { View } from 'react-native';
import { expect, fireEvent, fn, userEvent, within } from 'storybook/test';
import { RadioGroup, RadioOption } from '@/components/ui/RadioGroup';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { RadioOption as RadioOptionConfig } from '@/components/ui/RadioGroup';

type RadioValue = string;

const longLabel = '휴대전화 문자로 받는 아주 긴 알림 이름';
const longDescription = '중요한 소식과 보안 안내를 문자로 알려드려요.';
const defaultOptions = [
  { label: '이메일', value: 'email' },
  { disabled: true, label: '푸시 알림', value: 'push' },
  { description: longDescription, label: longLabel, value: 'sms' },
  { label: '앱 알림', value: 'inApp' },
] satisfies readonly RadioOptionConfig<RadioValue>[];

const defaultOptionLabels = defaultOptions.map((option) => option.label);
const defaultOptionDescriptions = defaultOptions.map((option) => option.description ?? '');

function RadioGroupCatalog({
  accessibilityLabel = '알림 방식',
  disabled = false,
  initialItem = 1,
  onChange,
  optionCount = 4,
  optionDescriptions = defaultOptionDescriptions,
  optionLabels = defaultOptionLabels,
}: {
  accessibilityLabel?: string;
  disabled?: boolean;
  initialItem?: number;
  onChange?: (value: RadioValue) => void;
  optionCount?: number;
  optionDescriptions?: string[];
  optionLabels?: string[];
}) {
  const visibleOptions = Array.from(
    { length: Math.max(1, Math.min(8, optionCount)) },
    (_, index): RadioOptionConfig<RadioValue> => ({
      ...defaultOptions[index],
      description: optionDescriptions[index]?.trim() || undefined,
      label: optionLabels[index]?.trim() || defaultOptions[index]?.label || `항목 ${index + 1}`,
      value: defaultOptions[index]?.value ?? `option-${index + 1}`,
    }),
  );
  const initialValue =
    visibleOptions[Math.max(0, Math.min(initialItem - 1, optionCount - 1))].value;
  const [value, setValue] = useState<RadioValue>(initialValue);
  const handleChange = (nextValue: RadioValue) => {
    setValue(nextValue);
    onChange?.(nextValue);
  };

  return (
    <View>
      <RadioGroup
        accessibilityLabel={accessibilityLabel}
        disabled={disabled}
        onChange={handleChange}
        value={value}
      >
        {visibleOptions.map((option) => (
          <RadioOption key={option.value} option={option} />
        ))}
      </RadioGroup>
    </View>
  );
}

const visualOptions = [
  { label: '기본', value: 'default' },
  { description: '선택 상태 설명', label: '선택됨', value: 'selected' },
  { disabled: true, label: '비활성', value: 'disabled' },
] as const;

function RadioGroupVisualStates() {
  return (
    <View style={{ gap: 12 }}>
      <RadioGroup accessibilityLabel="라디오 시각 상태" onChange={() => undefined} value="selected">
        {visualOptions.map((option) => (
          <RadioOption key={option.value} option={option} />
        ))}
      </RadioGroup>
      <RadioGroup
        accessibilityLabel="비활성 라디오 시각 상태"
        disabled
        onChange={() => undefined}
        value="selected"
      >
        {visualOptions.map((option) => (
          <RadioOption key={option.value} option={option} />
        ))}
      </RadioGroup>
    </View>
  );
}

const meta = {
  args: {
    accessibilityLabel: '알림 방식',
    disabled: false,
    initialItem: 1,
    onChange: fn(),
    optionCount: 4,
    optionDescriptions: defaultOptionDescriptions,
    optionLabels: defaultOptionLabels,
  },
  argTypes: {
    accessibilityLabel: { control: 'text' },
    initialItem: { control: { max: 8, min: 1, step: 1, type: 'number' } },
    optionCount: { control: { max: 8, min: 1, step: 1, type: 'range' } },
    optionDescriptions: { control: 'object' },
    optionLabels: { control: 'object' },
  },
  component: RadioGroupCatalog,
  excludeStories: ['DisabledContract', 'FallbackTabStop', 'InteractionContract'],
  parameters: { controls: { disable: true } },
  render: (args) => (
    <RadioGroupCatalog
      key={JSON.stringify([
        args.initialItem,
        args.optionCount,
        args.optionDescriptions,
        args.optionLabels,
      ])}
      {...args}
    />
  ),
  title: 'KOSMO/Components/Radio Group',
} satisfies Meta<typeof RadioGroupCatalog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: {
    controls: {
      disable: false,
      include: [
        'accessibilityLabel',
        'disabled',
        'initialItem',
        'optionCount',
        'optionDescriptions',
        'optionLabels',
      ],
    },
  },
};

export const InteractionContract: Story = {
  play: async ({ args, canvasElement, step }) => {
    args.onChange?.mockClear();
    const group = within(canvasElement).getByRole('radiogroup', { name: '알림 방식' });
    const email = within(group).getByRole('radio', { name: '이메일' });
    const push = within(group).getByRole('radio', { name: '푸시 알림' });
    const sms = within(group).getByRole('radio', { name: `${longLabel}: ${longDescription}` });
    const inApp = within(group).getByRole('radio', { name: '앱 알림' });

    await step('선택한 항목으로 초점이 들어간다', async () => {
      expect(email).toBeChecked();
      await userEvent.tab();
      expect(email).toHaveFocus();
    });

    await step('방향키는 비활성 항목을 건너뛰고 순환하며 선택한다', async () => {
      for (const [key, target] of [
        ['ArrowRight', sms],
        ['ArrowDown', inApp],
        ['ArrowRight', email],
        ['ArrowLeft', inApp],
        ['ArrowUp', sms],
      ] as const) {
        await userEvent.keyboard(`{${key}}`);
        expect(target).toHaveFocus();
        expect(target).toBeChecked();
      }
      expect(args.onChange).toHaveBeenCalledTimes(5);
    });

    await step('클릭은 선택하고 비활성 항목은 선택하지 않는다', async () => {
      await userEvent.click(email);
      expect(email).toBeChecked();
      expect(args.onChange).toHaveBeenLastCalledWith('email');
      expect(push).toHaveAttribute('aria-disabled', 'true');
      push.click();
      expect(push).not.toBeChecked();
      expect(args.onChange).toHaveBeenCalledTimes(6);
    });

    await step('방향키가 페이지를 스크롤하지 않는다', async () => {
      const scrolled = fireEvent.keyDown(email, { key: 'ArrowDown' });
      expect(scrolled).toBe(false);
    });
  },
};

export const FallbackTabStop: Story = {
  args: { initialItem: 2 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByRole('radio', { name: '푸시 알림' })).toBeChecked();
    await userEvent.tab();
    expect(canvas.getByRole('radio', { name: '이메일' })).toHaveFocus();
  },
};

export const DisabledContract: Story = {
  args: { disabled: true },
  play: async ({ args, canvasElement }) => {
    args.onChange?.mockClear();
    for (const radio of within(canvasElement).getAllByRole('radio')) {
      expect(radio).toHaveAttribute('aria-disabled', 'true');
      expect(radio).toHaveAttribute('tabindex', '-1');
      radio.click();
    }
    expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const VisualStates: Story = {
  render: () => <RadioGroupVisualStates />,
};
