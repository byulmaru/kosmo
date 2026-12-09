import { View } from 'react-native';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
import { PressableSurface } from '@/components/ui/PressableSurface';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import { Catalog, Row, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';

const radii = [0, 4, 8, 12, 16, 20, 24, 'full'] as const;

const meta = {
  args: {
    accessibilityLabel: '항목 열기',
    accessibilityRole: 'button',
    disabled: false,
    children: '항목 열기',
    onPress: fn(),
    radius: 8,
  },
  argTypes: {
    radius: { control: 'select', options: radii },
  },
  component: PressableSurface,
  excludeStories: [
    'DisabledContract',
    'DimDisabledContract',
    'InsetFocusContract',
    'InteractionContract',
    'KeyboardFocusContract',
    'NonFocusableContract',
  ],
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/PressableSurface',
} satisfies Meta<typeof PressableSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

const surfaceLayout = {
  alignSelf: 'flex-start',
  justifyContent: 'center',
  minHeight: 48,
  paddingHorizontal: space[16],
} as const;

export const Playground: Story = {
  parameters: {
    controls: {
      disable: false,
      include: ['accessibilityLabel', 'children', 'disabled', 'radius'],
    },
  },
  render: ({ children, ...args }) => (
    <PressableSurface {...args} style={surfaceLayout}>
      <Text variant="labelM">{typeof children === 'string' ? children : ''}</Text>
    </PressableSurface>
  ),
};

export const InteractionContract: Story = {
  render: ({ children, ...args }) => (
    <PressableSurface {...args} style={surfaceLayout}>
      <Text variant="labelM">{typeof children === 'string' ? children : ''}</Text>
    </PressableSurface>
  ),
  play: async ({ args, canvasElement }) => {
    args.onPress?.mockClear();
    const surface = within(canvasElement).getByRole('button', { name: '항목 열기' });
    await userEvent.click(surface);
    expect(args.onPress).toHaveBeenCalledOnce();
  },
};

export const DisabledContract: Story = {
  args: { disabled: true },
  render: InteractionContract.render,
  play: async ({ args, canvasElement }) => {
    args.onPress?.mockClear();
    const surface = within(canvasElement).getByRole('button', { name: '항목 열기' });
    expect(surface).toBeDisabled();
    expect(getComputedStyle(surface).pointerEvents).toBe('none');
    fireEvent.click(surface);
    expect(args.onPress).not.toHaveBeenCalled();
  },
};

export const KeyboardFocusContract: Story = {
  render: InteractionContract.render,
  play: async ({ canvasElement }) => {
    const surface = within(canvasElement).getByRole('button', { name: '항목 열기' });
    await userEvent.tab();
    await waitFor(() => expect(surface).toHaveFocus());
    await waitFor(() => {
      const style = getComputedStyle(surface);
      expect(style.outlineStyle).toBe('solid');
      expect(style.outlineWidth).toBe('2px');
    });
  },
};

export const InsetFocusContract: Story = {
  args: { focusIndicator: 'inset' },
  render: InteractionContract.render,
  play: async ({ canvasElement }) => {
    const surface = within(canvasElement).getByRole('button', { name: '항목 열기' });
    await userEvent.tab();
    await waitFor(() => expect(surface).toHaveFocus());
    await waitFor(() => {
      const style = getComputedStyle(surface);
      expect(style.outlineStyle).toBe('solid');
      expect(style.outlineWidth).toBe('2px');
      expect(style.outlineOffset).toBe('-2px');
    });
  },
};

export const NonFocusableContract: Story = {
  args: { focusable: false },
  render: InteractionContract.render,
  play: async ({ canvasElement }) => {
    const surface = within(canvasElement).getByRole('button', { name: '항목 열기' });
    surface.focus();
    await waitFor(() => expect(surface).toHaveFocus());
    await waitFor(() => {
      const style = getComputedStyle(surface);
      expect(style.outlineStyle).toBe('none');
      expect(style.outlineWidth).toBe('0px');
    });
  },
};

export const DimDisabledContract: Story = {
  args: { disabled: true, disabledAppearance: 'dim' },
  render: InteractionContract.render,
  play: async ({ canvasElement }) => {
    const surface = within(canvasElement).getByRole('button', { name: '항목 열기' });
    expect(surface).toBeDisabled();
    expect(getComputedStyle(surface).opacity).toBe('0.6');
  },
};

export const RepresentativeStates: Story = {
  render: () => (
    <Catalog>
      <Section title="Radius">
        <Row>
          {radii.map((radius) => (
            <PressableSurface
              accessibilityLabel={`radius ${radius}`}
              accessibilityRole="button"
              key={radius}
              onPress={() => undefined}
              radius={radius}
              style={surfaceLayout}
            >
              <Text variant="labelM">{String(radius)}</Text>
            </PressableSurface>
          ))}
        </Row>
      </Section>
      <Section title="Disabled and render state">
        <Row>
          <PressableSurface
            accessibilityLabel="비활성"
            accessibilityRole="button"
            disabled
            radius={8}
            style={surfaceLayout}
          >
            <Text tone="disabled" variant="labelM">
              비활성
            </Text>
          </PressableSurface>
          <PressableSurface
            accessibilityLabel="상태 표시"
            accessibilityRole="button"
            onPress={() => undefined}
            radius={8}
            style={surfaceLayout}
          >
            {({ focused, hovered, pressed }) => (
              <Text variant="labelM">
                {pressed ? '누름' : hovered ? '올림' : focused ? '포커스' : '기본'}
              </Text>
            )}
          </PressableSurface>
        </Row>
      </Section>
    </Catalog>
  ),
};

export const LongContent: Story = {
  render: () => (
    <View style={{ maxWidth: 240, width: '100%' }}>
      <PressableSurface
        accessibilityLabel="긴 항목"
        accessibilityRole="button"
        onPress={() => undefined}
        radius={12}
        style={{ paddingHorizontal: space[16], paddingVertical: space[12] }}
      >
        <Text variant="labelL">
          표면 안의 문구가 길어서 여러 줄로 줄바꿈되어도 눌림 표면이 내용 전체를 덮어야 합니다
        </Text>
      </PressableSurface>
    </View>
  ),
};
