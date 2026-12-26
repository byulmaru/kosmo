import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { RouteTabList } from '@/components/ui/RouteTabList';
import { Tab } from '@/components/ui/Tabs';
import type { Meta, StoryObj } from '@storybook/react-vite';

const onNavigate = fn();

function RouteTabListFixture({
  onReselect,
  webAction,
}: {
  onReselect: () => void;
  webAction: 'push' | 'replace';
}) {
  const [value, setValue] = useState<'home' | 'local'>('home');
  return (
    <RouteTabList
      accessibilityLabel="타임라인"
      href={(next) => `/${next}`}
      onReselect={onReselect}
      onValueChange={setValue}
      param="timeline"
      value={value}
      variant="underline"
      webAction={webAction}
    >
      <Tab option={{ label: '홈', value: 'home' }} />
      <Tab option={{ label: '로컬', value: 'local' }} />
    </RouteTabList>
  );
}

const meta = {
  args: { onReselect: fn(), webAction: 'push' },
  argTypes: { webAction: { control: 'inline-radio', options: ['push', 'replace'] } },
  component: RouteTabListFixture,
  parameters: { router: { onNavigate } },
  title: 'KOSMO/Components/Route Tab List',
} satisfies Meta<typeof RouteTabListFixture>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Navigation: Story = {
  play: async ({ args, canvasElement }) => {
    const onReselect = args.onReselect as ReturnType<typeof fn>;
    onReselect.mockClear();
    onNavigate.mockClear();
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('tab', { name: '홈' }));
    expect(onReselect).toHaveBeenCalledOnce();
    expect(onNavigate).not.toHaveBeenCalled();

    await userEvent.click(canvas.getByRole('tab', { name: '로컬' }));
    expect(onReselect).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenLastCalledWith('/local');
    expect(canvas.getByRole('tab', { name: '로컬' })).toHaveAttribute('aria-selected', 'true');
  },
};
