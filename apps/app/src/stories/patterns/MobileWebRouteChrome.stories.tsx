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

    // 뷰포트 변경이 resize 이벤트로 늦게 전달되면 이전 스토리의 너비로 먼저 그려지고, 모바일 크롬이 붙는 순간
    // 헤더가 다시 마운트된다. 그 전에 잡은 눌림 영역은 DOM에서 떨어져 클릭이 닿지 않으므로 전환이 끝난 뒤에 찾는다.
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
