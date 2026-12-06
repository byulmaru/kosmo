import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useArgs } from 'storybook/preview-api';
import { expect, fn, userEvent, within } from 'storybook/test';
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
  excludeStories: ['InteractionContract', 'DisabledInteractionContract'],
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

export const RepresentativeStates: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <View style={{ gap: space[24], width: '100%' }}>
      <FieldCatalog description={defaultDescription} label={defaultLabel} />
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
