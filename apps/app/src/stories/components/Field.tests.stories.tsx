import baseMeta, {
  BodyCheckboxInteractionContract as bodyCheckboxInteractionContract,
  CheckboxDescriptionLinkContract as checkboxDescriptionLinkContract,
  CheckboxDisabledInteractionContract as checkboxDisabledInteractionContract,
  CheckboxErrorLinkContract as checkboxErrorLinkContract,
  CheckboxInteractionContract as checkboxInteractionContract,
  CheckboxNoHelpLinkContract as checkboxNoHelpLinkContract,
  DisabledInteractionContract as disabledInteractionContract,
  InteractionContract as interactionContract,
  SwitchDescriptionLinkContract as switchDescriptionLinkContract,
  SwitchErrorLinkContract as switchErrorLinkContract,
  SwitchNoHelpLinkContract as switchNoHelpLinkContract,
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
export const SwitchDescriptionLinkContract: Story = switchDescriptionLinkContract;
export const SwitchErrorLinkContract: Story = switchErrorLinkContract;
export const SwitchNoHelpLinkContract: Story = switchNoHelpLinkContract;
export const CheckboxDescriptionLinkContract: Story = checkboxDescriptionLinkContract;
export const CheckboxErrorLinkContract: Story = checkboxErrorLinkContract;
export const CheckboxNoHelpLinkContract: Story = checkboxNoHelpLinkContract;
