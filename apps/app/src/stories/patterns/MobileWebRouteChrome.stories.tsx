import { View } from 'react-native';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { PageHeader } from '@/components/PageHeader';
import { MobileWebRouteChrome } from '@/components/shell/MobileWebRouteChrome';
import type { Meta, StoryObj } from '@storybook/react-vite';

function ChromeStory({ onScrollToTop }: { onScrollToTop?: () => void }) {
  return (
    <View style={{ minHeight: 1200, width: '100%' }}>
      <MobileWebRouteChrome>
        <PageHeader accessibilityLabel="홈" onScrollToTop={onScrollToTop} variant="brand" />
      </MobileWebRouteChrome>
    </View>
  );
}

const meta = {
  component: MobileWebRouteChrome,
  parameters: { layout: 'fullscreen' },
  title: 'KOSMO/Patterns/Shell/Mobile Web Route Chrome',
} satisfies Meta<typeof MobileWebRouteChrome>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  render: () => <ChromeStory />,
};

export const CompactPassThrough: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoCompact' } },
  render: () => <ChromeStory />,
};

export const FullPassThrough: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  render: () => <ChromeStory />,
};

const scrollToTop = fn();

function hasStickyAncestor(element: HTMLElement) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (getComputedStyle(node).position === 'sticky') {
      return true;
    }
  }
  return false;
}

export const ScrollToTopContract: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() =>
      expect(hasStickyAncestor(canvas.getByRole('heading', { name: '홈' }))).toBe(true),
    );
    const region = canvas.getByRole('button', { name: '맨 위로 이동' });

    expect(canvas.queryByRole('link')).toBeNull();
    expect(canvas.getByRole('heading', { name: '홈' })).toBeInTheDocument();
    await userEvent.click(region);
    expect(scrollToTop).toHaveBeenCalledTimes(1);
  },
  render: () => <ChromeStory onScrollToTop={scrollToTop} />,
};
