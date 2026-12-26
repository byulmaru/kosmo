import baseMeta, {
  DismissContract as dismissContract,
  InteractionContract as interactionContract,
  ItemStateContract as itemStateContract,
  SheetPresentationContract as sheetPresentationContract,
  ViewportCollision as viewportCollision,
} from './ActionMenu.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/Action Menu/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const DismissContract: Story = dismissContract;
export const ItemStateContract: Story = itemStateContract;
export const SheetPresentationContract: Story = sheetPresentationContract;
export const ViewportCollision: Story = viewportCollision;
export const InteractionContract: Story = interactionContract;
