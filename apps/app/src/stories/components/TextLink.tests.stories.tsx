import baseMeta, {
  InteractionContract as interactionContract,
  NavigationLinkContract as navigationLinkContract,
} from './TextLink.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/TextLink/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const InteractionContract: Story = interactionContract;
export const NavigationLinkContract: Story = navigationLinkContract;
