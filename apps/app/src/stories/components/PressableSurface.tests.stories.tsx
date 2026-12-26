import baseMeta, {
  DisabledContract as disabledContract,
  InteractionContract as interactionContract,
  KeyboardFocusContract as keyboardFocusContract,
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
