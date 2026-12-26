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

export const ScrollToTopContract: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoMobile' } },
  play: async ({ canvasElement }) => {
    scrollToTop.mockClear();
    const canvas = within(canvasElement);

    const view = canvasElement.ownerDocument.defaultView!;
    view.scrollTo(0, 300);
    await waitFor(() => {
      const bounds = canvas.getByRole('button', { name: '맨 위로 이동' }).getBoundingClientRect();
      expect(view.scrollY).toBeGreaterThan(0);
      expect(bounds.top).toBeGreaterThanOrEqual(0);
      expect(bounds.bottom).toBeLessThanOrEqual(view.innerHeight);
    });
    const region = canvas.getByRole('button', { name: '맨 위로 이동' });

    expect(canvas.queryByRole('link')).toBeNull();
    expect(canvas.getByRole('heading', { name: '홈' })).toBeVisible();
    await userEvent.click(region);
    expect(scrollToTop).toHaveBeenCalledTimes(1);
    view.scrollTo(0, 0);
  },
  render: () => <ChromeStory onScrollToTop={scrollToTop} />,
};
