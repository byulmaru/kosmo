import { expect, within } from 'storybook/test';
import { LoadingIndicator } from '@/components/ui/LoadingIndicator';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  args: { accessibilityLabel: '게시글을 불러오는 중' },
  component: LoadingIndicator,
  title: 'KOSMO/Components/Loading Indicator',
} satisfies Meta<typeof LoadingIndicator>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Spinner: Story = {
  play: async ({ canvasElement }) => {
    expect(
      within(canvasElement).getByRole('progressbar', { name: '게시글을 불러오는 중' }),
    ).toBeVisible();
  },
};

export const ReducedMotion: Story = {
  globals: { reduceMotion: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.queryByRole('progressbar')).not.toBeInTheDocument();
    const indicator = canvas.getByLabelText('게시글을 불러오는 중');
    expect(indicator).toBeVisible();
    expect(indicator).not.toHaveAttribute('aria-hidden');
  },
};

export const HiddenReducedMotion: Story = {
  ...ReducedMotion,
  args: { 'aria-hidden': true, testID: 'hidden-indicator' },
  play: async ({ canvasElement }) => {
    expect(within(canvasElement).getByTestId('hidden-indicator')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  },
};
