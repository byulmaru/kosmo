import baseMeta, {
  BodyCheckboxInteractionContract as bodyCheckboxInteractionContract,
  CheckboxDisabledInteractionContract as checkboxDisabledInteractionContract,
  CheckboxInteractionContract as checkboxInteractionContract,
  DisabledInteractionContract as disabledInteractionContract,
  InteractionContract as interactionContract,
} from './Field.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/Field/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const InteractionContract: Story = interactionContract;
export const DisabledInteractionContract: Story = disabledInteractionContract;
export const CheckboxInteractionContract: Story = checkboxInteractionContract;
export const CheckboxDisabledInteractionContract: Story = checkboxDisabledInteractionContract;
export const BodyCheckboxInteractionContract: Story = bodyCheckboxInteractionContract;
