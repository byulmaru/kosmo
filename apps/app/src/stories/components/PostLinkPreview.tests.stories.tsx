import { expect, within } from 'storybook/test';
import baseMeta, {
  InteractionContract as interactionContract,
  LongContent,
} from './PostLinkPreview.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { PostLinkPreviewData } from '@/components/post/PostLinkPreview';

type Args = Readonly<{ interactive: boolean; preview: PostLinkPreviewData }>;

const meta = {
  ...baseMeta,
  excludeStories: [],
  parameters: { ...baseMeta.parameters, controls: { disable: true } },
  title: 'KOSMO/Components/Post Link Preview/Tests',
} satisfies Meta<Args>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InteractionContract: Story = interactionContract;

export const NonInteractive: Story = {
  args: { interactive: false },
  play: ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(args.preview.title)).toBeVisible();
    expect(canvas.queryByRole('link')).not.toBeInTheDocument();
  },
};

export const LongContentStaysShort: Story = {
  ...LongContent,
  play: ({ args, canvasElement }) => {
    const description = within(canvasElement).getByText(args.preview.description!);
    expect(description).toBeVisible();
    expect(description.scrollHeight).toBeGreaterThan(description.clientHeight);
    expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth);
  },
};
