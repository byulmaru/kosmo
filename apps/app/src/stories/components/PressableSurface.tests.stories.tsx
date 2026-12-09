import baseMeta, {
  DimDisabledContract as dimDisabledContract,
  DisabledContract as disabledContract,
  InsetFocusContract as insetFocusContract,
  InteractionContract as interactionContract,
  KeyboardFocusContract as keyboardFocusContract,
  NonFocusableContract as nonFocusableContract,
} from './PressableSurface.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/PressableSurface/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const InteractionContract: Story = interactionContract;
export const DisabledContract: Story = disabledContract;
export const KeyboardFocusContract: Story = keyboardFocusContract;
export const DimDisabledContract: Story = dimDisabledContract;
export const InsetFocusContract: Story = insetFocusContract;
export const NonFocusableContract: Story = nonFocusableContract;
