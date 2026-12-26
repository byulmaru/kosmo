import baseMeta, {
  DisabledContract as disabledContract,
  InteractionContract as interactionContract,
  LoadingContract as loadingContract,
  ReducedMotionLoadingContract as reducedMotionLoadingContract,
} from './Button.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/Button/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const InteractionContract: Story = interactionContract;
export const DisabledContract: Story = disabledContract;
export const LoadingContract: Story = loadingContract;
export const ReducedMotionLoadingContract: Story = reducedMotionLoadingContract;
