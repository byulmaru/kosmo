import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useArgs } from 'storybook/preview-api';
import { expect, fireEvent, fn, userEvent, within } from 'storybook/test';
import { Button } from '@/components/ui/Button';
import { ColorPickerPanel } from '@/components/ui/ColorPickerPanel';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ColorPickerPanelProps, ColorPickerValue } from '@/components/ui/ColorPickerPanel';

const initialValue: ColorPickerValue = { brightness: 76, hue: 210, saturation: 64 };

type ColorPickerPanelCatalogProps = ColorPickerPanelProps & {
  updateArgs?: (update: Partial<Pick<ColorPickerPanelProps, 'value'>>) => void;
};

function ColorPickerPanelCatalog({ updateArgs, ...props }: ColorPickerPanelCatalogProps) {
  const [value, setValue] = useState(props.value);
  useEffect(() => setValue(props.value), [props.value]);

  return (
    <ColorPickerPanel
      {...props}
      onChange={(nextValue) => {
        setValue(nextValue);
        props.onChange(nextValue);
        updateArgs?.({ value: nextValue });
      }}
      value={value}
    />
  );
}

const renderControlled = (args: ColorPickerPanelProps) => <ColorPickerPanelCatalog {...args} />;

function RepresentativeStatesStory() {
  const callbacks = {
    onCancel: fn(),
    onChange: fn(),
    onCommit: fn(),
  };

  return (
    <View style={{ gap: 16, width: 360 }}>
      <ColorPickerPanel
        {...callbacks}
        surfaceAccessibilityLabel="경고 없는 채도 및 밝기"
        title="색상 선택"
        value={initialValue}
      />
      <ColorPickerPanel
        {...callbacks}
        contrastWarning="이 색상은 일부 텍스트에서 대비가 낮을 수 있어요."
        disabled={false}
        title="대비 확인"
        value={{ brightness: 100, hue: 45, saturation: 100 }}
      />
      <ColorPickerPanel
        {...callbacks}
        disabled
        title="비활성 상태"
        value={{ brightness: 54.12, hue: 0, saturation: 0 }}
      />
    </View>
  );
}

const meta = {
  args: {
    contrastWarning: undefined,
    disabled: false,
    hexAccessibilityLabel: 'HEX 색상',
    hueAccessibilityLabel: '색상 색조',
    onCancel: fn(),
    onChange: fn(),
    onCommit: fn(),
    surfaceAccessibilityLabel: '채도 및 밝기',
    title: '색상 선택',
    value: initialValue,
  },
  argTypes: {
    contrastWarning: { control: 'text' },
    disabled: { control: 'boolean' },
    hexAccessibilityLabel: { control: 'text' },
    hueAccessibilityLabel: { control: 'text' },
    surfaceAccessibilityLabel: { control: 'text' },
    title: { control: 'text' },
    value: { control: 'object' },
  },
  component: ColorPickerPanel,
  decorators: [
    (Story) => (
      <View style={{ width: 360 }}>
        <Story />
      </View>
    ),
  ],
  excludeStories: [
    'DisabledContract',
    'ExternalChangeDuringDragContract',
    'HexDraftContract',
    'InteractionContract',
    'MidpointPointerNoOp',
    'PointerCancelContract',
    'SaturationBoundary',
  ],
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Color Picker Panel',
} satisfies Meta<typeof ColorPickerPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

const colorPickerPlay: Story['play'] = async ({ args, canvasElement, step }) => {
  args.onChange.mockClear();
  args.onCancel.mockClear();
  args.onCommit.mockClear();
  const canvas = within(canvasElement);
  const surface = canvas.getByRole('slider', {
    name: args.surfaceAccessibilityLabel ?? '채도 및 밝기',
  });
  const hue = canvas.getByRole('slider', { name: args.hueAccessibilityLabel ?? '색상 색조' });
  const input = canvas.getByRole('textbox', { name: args.hexAccessibilityLabel ?? 'HEX 색상' });
  const value = args.value ?? initialValue;
  let expectedControlledValue = { ...value };

  await step('색상 표면과 색조의 접근성 값 확인', async () => {
    await expect(surface).toHaveAttribute('aria-valuemin', '0');
    await expect(surface).toHaveAttribute('aria-valuemax', '100');
    await expect(surface).toHaveAttribute(
      'aria-valuetext',
      `채도 ${value.saturation}, 밝기 ${value.brightness}`,
    );
    await expect(hue).toHaveAttribute('aria-valuemin', '0');
    await expect(hue).toHaveAttribute('aria-valuemax', '360');
    await expect(hue).toHaveAttribute('aria-valuenow', String(value.hue));
    await expect(surface).toHaveAttribute('tabindex', args.disabled ? '-1' : '0');
    await expect(hue).toHaveAttribute('tabindex', args.disabled ? '-1' : '0');
    if (
      value.brightness === initialValue.brightness &&
      value.hue === initialValue.hue &&
      value.saturation === initialValue.saturation
    ) {
      await expect(input).toHaveValue('#4684C2');
    }
  });

  if (args.disabled) {
    return;
  }

  await step('키보드로 채도 값을 변경', async () => {
    await userEvent.tab();
    await expect(surface).toHaveFocus();
    const keyboardValue = {
      ...expectedControlledValue,
      saturation: Math.min(100, expectedControlledValue.saturation + 1),
    };
    await userEvent.keyboard('{ArrowRight}');
    await expect(surface).toHaveAttribute('aria-valuenow', String(keyboardValue.saturation));
    if (keyboardValue.saturation !== expectedControlledValue.saturation) {
      await expect(args.onChange).toHaveBeenLastCalledWith(keyboardValue);
      expectedControlledValue = keyboardValue;
    } else {
      await expect(args.onChange).not.toHaveBeenCalled();
    }
  });

  await step('포인터 drag로 채도와 밝기를 변경', async () => {
    args.onChange.mockClear();
    args.onCommit.mockClear();
    const surfaceRect = surface.getBoundingClientRect();
    const pointAt = (saturationRatio: number, brightnessRatio: number) => ({
      x: surfaceRect.left + surfaceRect.width * saturationRatio,
      y: surfaceRect.top + surfaceRect.height * (1 - brightnessRatio),
    });
    const pointerStartValue = {
      brightness: 25,
      hue: expectedControlledValue.hue,
      saturation: 25,
    };
    const pointerEndValue = {
      brightness: 75,
      hue: expectedControlledValue.hue,
      saturation: 75,
    };

    await userEvent.pointer({
      coords: pointAt(0.25, 0.25),
      keys: '[MouseLeft>]',
      target: surface,
    });
    await expect(args.onChange).toHaveBeenLastCalledWith(pointerStartValue);
    await expect(args.onCommit).not.toHaveBeenCalled();

    await userEvent.pointer({ coords: pointAt(0.75, 0.75), target: surface });
    fireEvent.pointerUp(surface);
    await expect(args.onChange).toHaveBeenLastCalledWith(pointerEndValue);
    await expect(surface).toHaveAttribute('aria-valuenow', String(pointerEndValue.saturation));
    await expect(surface).toHaveAttribute(
      'aria-valuetext',
      `채도 ${pointerEndValue.saturation}, 밝기 ${pointerEndValue.brightness}`,
    );
    await expect(args.onCommit).not.toHaveBeenCalled();
    expectedControlledValue = pointerEndValue;
  });

  await step('포인터 drag로 색조를 변경', async () => {
    args.onChange.mockClear();
    args.onCommit.mockClear();
    const hueRect = hue.getBoundingClientRect();
    const pointAt = (ratio: number) => ({
      x: hueRect.left + hueRect.width * ratio,
      y: hueRect.top + hueRect.height / 2,
    });
    const pointerStartValue = { ...expectedControlledValue, hue: 90 };
    const pointerEndValue = { ...expectedControlledValue, hue: 270 };

    await userEvent.pointer({
      coords: pointAt(0.25),
      keys: '[MouseLeft>]',
      target: hue,
    });
    await expect(args.onChange).toHaveBeenLastCalledWith(pointerStartValue);
    await userEvent.pointer({ coords: pointAt(0.75), target: hue });
    fireEvent.pointerUp(hue);
    await expect(args.onChange).toHaveBeenLastCalledWith(pointerEndValue);
    await expect(hue).toHaveAttribute('aria-valuenow', String(pointerEndValue.hue));
    await expect(args.onCommit).not.toHaveBeenCalled();
    expectedControlledValue = pointerEndValue;
  });

  await step('HEX 입력을 같은 controlled value와 Actions에 반영', async () => {
    await userEvent.clear(input);
    await userEvent.type(input, '#123456');
    expectedControlledValue = { brightness: 33.73, hue: 210, saturation: 79.07 };
    await expect(args.onChange).toHaveBeenLastCalledWith(expectedControlledValue);
    await expect(input).toHaveValue('#123456');

    await userEvent.click(canvas.getByRole('button', { name: '취소' }));
    await expect(args.onCancel).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole('button', { name: '적용' }));
    await expect(args.onCommit).toHaveBeenLastCalledWith(expectedControlledValue);
  });
};

export const Playground: Story = {
  render: (args) => {
    const [, updateArgs] = useArgs<ColorPickerPanelProps>();
    return <ColorPickerPanelCatalog {...args} updateArgs={updateArgs} />;
  },
  parameters: {
    controls: {
      disable: false,
      include: [
        'title',
        'value',
        'contrastWarning',
        'disabled',
        'surfaceAccessibilityLabel',
        'hueAccessibilityLabel',
        'hexAccessibilityLabel',
      ],
    },
  },
};

export const InteractionContract: Story = {
  parameters: { controls: { disable: true } },
  render: renderControlled,
  play: colorPickerPlay,
};

export const SaturationBoundary: Story = {
  args: {
    value: { brightness: 50, hue: 210, saturation: 100 },
  },
  render: renderControlled,
  play: colorPickerPlay,
};

export const MidpointPointerNoOp: Story = {
  args: {
    value: { brightness: 50, hue: 210, saturation: 49 },
  },
  render: renderControlled,
  play: colorPickerPlay,
};

export const HexDraftContract: Story = {
  render: renderControlled,
  play: async ({ args, canvasElement }) => {
    args.onChange.mockClear();
    const input = within(canvasElement).getByRole('textbox', { name: 'HEX 색상' });
    await userEvent.clear(input);
    await userEvent.type(input, '#12');
    expect(input).toHaveValue('#12');
    await userEvent.tab();
    expect(input).toHaveValue('#4684C2');
    expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const PointerCancelContract: Story = {
  render: renderControlled,
  play: async ({ args, canvasElement }) => {
    args.onChange.mockClear();
    for (const name of ['채도 및 밝기', '색상 색조']) {
      const slider = within(canvasElement).getByRole('slider', { name });
      const rect = slider.getBoundingClientRect();
      const at = (ratio: number) => ({
        clientX: rect.left + rect.width * ratio,
        clientY: rect.top + rect.height / 2,
      });
      const pointAt = (ratio: number) => ({ x: at(ratio).clientX, y: at(ratio).clientY });

      await userEvent.pointer({ coords: pointAt(0.2), keys: '[MouseRight]', target: slider });
      expect(args.onChange).not.toHaveBeenCalled();

      await userEvent.pointer({ coords: pointAt(0.25), keys: '[MouseLeft>]', target: slider });
      expect(args.onChange).toHaveBeenCalledOnce();
      fireEvent.pointerMove(slider, { ...at(0.9), pointerId: 99 });
      expect(args.onChange).toHaveBeenCalledOnce();
      await userEvent.pointer({ coords: pointAt(0.5), target: slider });
      expect(args.onChange).toHaveBeenCalledTimes(2);
      fireEvent.pointerCancel(slider, { pointerId: 1 });
      await userEvent.pointer({ coords: pointAt(0.75), target: slider });
      expect(args.onChange).toHaveBeenCalledTimes(2);
      await userEvent.pointer({
        coords: pointAt(0.75),
        keys: '[/MouseLeft]',
        target: canvasElement,
      });

      args.onChange.mockClear();
      const press = { ...at(0.3), button: 0, pointerId: 1 };
      fireEvent.pointerDown(slider, { ...press, isPrimary: false });
      expect(args.onChange).not.toHaveBeenCalled();
      fireEvent.pointerDown(slider, { ...press, isPrimary: true });
      expect(args.onChange).toHaveBeenCalledOnce();
      fireEvent.lostPointerCapture(slider, { pointerId: 1 });
      fireEvent.pointerMove(slider, { ...at(0.9), pointerId: 1 });
      expect(args.onChange).toHaveBeenCalledOnce();
      args.onChange.mockClear();
    }
  },
};

export const ExternalChangeDuringDragContract: Story = {
  render: (args) => {
    const [value, setValue] = useState(args.value);
    return (
      <View>
        <Button onPress={() => setValue({ ...value, hue: 300 })}>색조 바꾸기</Button>
        <ColorPickerPanel
          {...args}
          onChange={(next) => {
            setValue(next);
            args.onChange(next);
          }}
          value={value}
        />
      </View>
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const surface = canvas.getByRole('slider', { name: '채도 및 밝기' });
    const rect = surface.getBoundingClientRect();
    const pointAt = (ratio: number) => ({
      x: rect.left + rect.width * ratio,
      y: rect.top + rect.height / 2,
    });
    await userEvent.pointer({ coords: pointAt(0.25), keys: '[MouseLeft>]', target: surface });
    canvas.getByRole('button', { name: '색조 바꾸기' }).click();
    await userEvent.pointer({ coords: pointAt(0.75), target: surface });
    expect(args.onChange).toHaveBeenLastCalledWith({ brightness: 50, hue: 300, saturation: 75 });
    await userEvent.pointer({ keys: '[/MouseLeft]', target: surface });
  },
};

export const DisabledContract: Story = {
  args: { contrastWarning: '대비가 낮을 수 있어요.', disabled: true },
  render: renderControlled,
  play: async ({ args, canvasElement }) => {
    args.onCancel.mockClear();
    args.onChange.mockClear();
    args.onCommit.mockClear();
    const canvas = within(canvasElement);
    expect(canvas.getByText('대비가 낮을 수 있어요.')).toBeVisible();
    for (const slider of canvas.getAllByRole('slider')) {
      expect(slider).toHaveAttribute('aria-disabled', 'true');
      fireEvent.keyDown(slider, { key: 'ArrowRight' });
      fireEvent.pointerDown(slider, { button: 0, isPrimary: true, pointerId: 1 });
      slider.click();
    }
    await userEvent.type(canvas.getByRole('textbox', { name: 'HEX 색상' }), '#123456');
    for (const button of canvas.getAllByRole('button')) {
      expect(button).toBeDisabled();
      button.click();
    }
    expect(args.onCancel).not.toHaveBeenCalled();
    expect(args.onChange).not.toHaveBeenCalled();
    expect(args.onCommit).not.toHaveBeenCalled();
  },
};

export const RepresentativeStates: Story = {
  parameters: { controls: { disable: true } },
  render: () => <RepresentativeStatesStory />,
};
