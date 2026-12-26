import baseMeta, {
  DisabledContract as disabledContract,
  ExternalChangeDuringDragContract as externalChangeDuringDragContract,
  HexDraftContract as hexDraftContract,
  InteractionContract as interactionContract,
  MidpointPointerNoOp as midpointPointerNoOp,
  PointerCancelContract as pointerCancelContract,
  SaturationBoundary as saturationBoundary,
} from './ColorPickerPanel.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/Color Picker Panel/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const SaturationBoundary: Story = saturationBoundary;
export const MidpointPointerNoOp: Story = midpointPointerNoOp;
export const InteractionContract: Story = interactionContract;
export const ExternalChangeDuringDragContract: Story = externalChangeDuringDragContract;
export const HexDraftContract: Story = hexDraftContract;
export const PointerCancelContract: Story = pointerCancelContract;
export const DisabledContract: Story = disabledContract;
