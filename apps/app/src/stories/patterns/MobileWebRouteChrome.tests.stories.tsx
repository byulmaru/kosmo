import baseMeta, {
  ScrollToTopContract as scrollToTopContract,
} from './MobileWebRouteChrome.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Patterns/Shell/Mobile Web Route Chrome/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const ScrollToTopContract: Story = scrollToTopContract;
