import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useArgs } from 'storybook/preview-api';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Checkbox } from '@/components/ui/Checkbox';
import { Field } from '@/components/ui/Field';
import { Switch } from '@/components/ui/Switch';
import { space } from '@/theme/tokens';
import type { Meta, StoryObj } from '@storybook/react-vite';

const defaultLabel = '팔로우 요청 자동 승인';
const defaultDescription = '설정을 끄면 팔로우 요청을 확인하고 원하는 사람만 수락할 수 있어요.';

type FieldCatalogProps = {
  controlPosition?: 'start' | 'end';
  description?: string;
  disabled?: boolean;
  error?: string;
  label?: string;
  onValueChange?: (value: boolean) => void;
  updateArgs?: (update: { value: boolean }) => void;
  value?: boolean;
};

function FieldCatalog({
  controlPosition = 'end',
  description,
  disabled = false,
  error,
  label = defaultLabel,
  onValueChange,
  updateArgs,
  value: initialValue = false,
}: FieldCatalogProps) {
  const [value, setValue] = useState(initialValue);

  useEffect(() => setValue(initialValue), [initialValue]);

  return (
    <View style={{ maxWidth: 360, width: '100%' }}>
      <Field
        controlPosition={controlPosition}
        description={description}
        disabled={disabled}
        error={error}
        label={label}
      >
        <Switch
          onValueChange={(nextValue) => {
            setValue(nextValue);
            onValueChange?.(nextValue);
            updateArgs?.({ value: nextValue });
          }}
          value={value}
        />
      </Field>
    </View>
  );
}

type CheckboxFieldCatalogProps = {
  description?: string;
  disabled?: boolean;
  error?: string;
  label?: string;
  labelVariant?: 'label' | 'body';
  onValueChange?: (value: boolean) => void;
};

// Checkbox는 접근성 이름을 생략해 Field 라벨을 쓴다. 라벨 누르기 계약을 Switch와 같은 방식으로 검증한다.
function CheckboxFieldCatalog({
  description,
  disabled = false,
  error,
  label = defaultLabel,
  labelVariant = 'label',
  onValueChange,
}: CheckboxFieldCatalogProps) {
  const [checked, setChecked] = useState(false);

  return (
    <View style={{ maxWidth: 360, width: '100%' }}>
      <Field
        controlPosition="start"
        description={description}
        disabled={disabled}
        error={error}
        label={label}
        labelVariant={labelVariant}
      >
        <Checkbox
          checked={checked}
          disabled={disabled}
          onCheckedChange={(nextChecked) => {
            setChecked(nextChecked);
            onValueChange?.(nextChecked);
          }}
        />
      </Field>
    </View>
  );
}

const meta = {
  args: {
    controlPosition: 'end',
    description: defaultDescription,
    disabled: false,
    label: defaultLabel,
    onValueChange: fn(),
    value: false,
  },
  argTypes: {
    controlPosition: { control: 'inline-radio', options: ['start', 'end'] },
    description: { control: 'text' },
    disabled: { control: 'boolean' },
    error: { control: 'text' },
    label: { control: 'text' },
    value: { control: 'boolean' },
  },
  component: FieldCatalog,
  excludeStories: [
    'InteractionContract',
    'DisabledInteractionContract',
    'CheckboxInteractionContract',
    'CheckboxDisabledInteractionContract',
    'BodyCheckboxInteractionContract',
    'SwitchDescriptionLinkContract',
    'SwitchErrorLinkContract',
    'SwitchNoHelpLinkContract',
    'CheckboxDescriptionLinkContract',
    'CheckboxErrorLinkContract',
    'CheckboxNoHelpLinkContract',
  ],
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Field',
} satisfies Meta<typeof FieldCatalog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => {
    const [, updateArgs] = useArgs();
    return <FieldCatalog {...args} updateArgs={updateArgs} />;
  },
  parameters: {
    controls: {
      disable: false,
      include: ['label', 'description', 'error', 'disabled', 'value', 'controlPosition'],
    },
  },
};

export const InteractionContract: Story = {
  args: {
    disabled: false,
    label: defaultLabel,
    value: false,
  },
  play: async ({ args, canvasElement }) => {
    args.onValueChange?.mockClear();
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole('switch', { name: args.label ?? defaultLabel });

    expect(toggle).not.toBeChecked();
    await userEvent.click(canvas.getByText(args.label ?? defaultLabel));
    expect(toggle).toBeChecked();
    expect(args.onValueChange).toHaveBeenLastCalledWith(true);
  },
};

export const DisabledInteractionContract: Story = {
  args: {
    disabled: true,
    label: defaultLabel,
    value: false,
  },
  play: async ({ args, canvasElement }) => {
    args.onValueChange?.mockClear();
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole('switch', { name: args.label ?? defaultLabel });

    expect(toggle).toBeDisabled();
    await userEvent.click(canvas.getByText(args.label ?? defaultLabel));
    expect(toggle).not.toBeChecked();
    expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

export const CheckboxInteractionContract: Story = {
  args: { disabled: false, label: defaultLabel, value: false },
  render: (args) => <CheckboxFieldCatalog {...args} />,
  play: async ({ args, canvasElement }) => {
    args.onValueChange?.mockClear();
    const canvas = within(canvasElement);
    const checkbox = canvas.getByRole('checkbox', { name: args.label ?? defaultLabel });

    expect(checkbox).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(canvas.getByText(args.label ?? defaultLabel));
    expect(checkbox).toHaveAttribute('aria-checked', 'true');
    expect(args.onValueChange).toHaveBeenLastCalledWith(true);
  },
};

export const CheckboxDisabledInteractionContract: Story = {
  args: { disabled: true, label: defaultLabel, value: false },
  render: (args) => <CheckboxFieldCatalog {...args} />,
  play: async ({ args, canvasElement }) => {
    args.onValueChange?.mockClear();
    const canvas = within(canvasElement);
    const checkbox = canvas.getByRole('checkbox', { name: args.label ?? defaultLabel });

    expect(checkbox).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(canvas.getByText(args.label ?? defaultLabel));
    expect(checkbox).toHaveAttribute('aria-checked', 'false');
    expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

export const BodyCheckboxInteractionContract: Story = {
  args: { disabled: false, label: defaultLabel, value: false },
  render: (args) => <CheckboxFieldCatalog {...args} labelVariant="body" />,
  play: async ({ args, canvasElement }) => {
    args.onValueChange?.mockClear();
    const canvas = within(canvasElement);
    const checkbox = canvas.getByRole('checkbox', { name: args.label ?? defaultLabel });

    expect(checkbox).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(canvas.getByText(args.label ?? defaultLabel));
    expect(checkbox).toHaveAttribute('aria-checked', 'true');
    expect(args.onValueChange).toHaveBeenLastCalledWith(true);
  },
};

const errorText = '설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.';

// aria-describedby가 가리키는 id마다 실제 텍스트 노드가 있어야 스크린리더가 읽는다.
function describedTexts(control: HTMLElement) {
  const ids = (control.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent);
}

export const SwitchDescriptionLinkContract: Story = {
  args: { description: defaultDescription, label: defaultLabel, value: false },
  play: async ({ canvasElement }) => {
    const toggle = within(canvasElement).getByRole('switch', { name: defaultLabel });

    expect(describedTexts(toggle)).toEqual([defaultDescription]);
    expect(toggle).not.toHaveAttribute('aria-invalid');
  },
};

export const SwitchErrorLinkContract: Story = {
  args: { description: defaultDescription, error: errorText, label: defaultLabel, value: false },
  play: async ({ canvasElement }) => {
    const toggle = within(canvasElement).getByRole('switch', { name: defaultLabel });

    expect(describedTexts(toggle)).toEqual([defaultDescription, errorText]);
    expect(toggle).toHaveAttribute('aria-invalid', 'true');
  },
};

export const SwitchNoHelpLinkContract: Story = {
  args: { description: undefined, error: undefined, label: defaultLabel, value: false },
  play: async ({ canvasElement }) => {
    const toggle = within(canvasElement).getByRole('switch', { name: defaultLabel });

    expect(toggle).not.toHaveAttribute('aria-describedby');
    expect(toggle).not.toHaveAttribute('aria-invalid');
  },
};

export const CheckboxDescriptionLinkContract: Story = {
  args: { label: defaultLabel },
  render: () => <CheckboxFieldCatalog description={defaultDescription} />,
  play: async ({ canvasElement }) => {
    const checkbox = within(canvasElement).getByRole('checkbox', { name: defaultLabel });

    expect(describedTexts(checkbox)).toEqual([defaultDescription]);
    expect(checkbox).not.toHaveAttribute('aria-invalid');
  },
};

export const CheckboxErrorLinkContract: Story = {
  args: { label: defaultLabel },
  render: () => <CheckboxFieldCatalog description={defaultDescription} error={errorText} />,
  play: async ({ canvasElement }) => {
    const checkbox = within(canvasElement).getByRole('checkbox', { name: defaultLabel });

    expect(describedTexts(checkbox)).toEqual([defaultDescription, errorText]);
    expect(checkbox).toHaveAttribute('aria-invalid', 'true');
  },
};

export const CheckboxNoHelpLinkContract: Story = {
  args: { label: defaultLabel },
  render: () => <CheckboxFieldCatalog />,
  play: async ({ canvasElement }) => {
    const checkbox = within(canvasElement).getByRole('checkbox', { name: defaultLabel });

    expect(checkbox).not.toHaveAttribute('aria-describedby');
    expect(checkbox).not.toHaveAttribute('aria-invalid');
  },
};

export const RepresentativeStates: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <View style={{ gap: space[24], width: '100%' }}>
      <FieldCatalog description={defaultDescription} label={defaultLabel} />
      <CheckboxFieldCatalog label="모든 처리 내용을 확인했습니다." labelVariant="body" />
      <FieldCatalog
        error="설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요."
        description={defaultDescription}
        label={defaultLabel}
        value
      />
      <FieldCatalog
        controlPosition="start"
        description={defaultDescription}
        label={defaultLabel}
        value
      />
      <FieldCatalog disabled description={defaultDescription} label={defaultLabel} />
    </View>
  ),
};
