import { useState } from 'react';
import { useArgs } from 'storybook/preview-api';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Tab, TabList } from '@/components/ui/Tabs';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { TabOption, TabVariant } from '@/components/ui/Tabs';

type TabValue = 'latest' | 'media' | 'popular';

type TabsStoryArgs = {
  latestLabel?: string;
  mediaLabel?: string;
  onValueChange?: (value: TabValue) => void;
  popularLabel?: string;
  value: TabValue;
  variant?: TabVariant;
};

type TabsCatalogProps = TabsStoryArgs & {
  updateArgs?: (update: Partial<TabsStoryArgs>) => void;
};

function TabsCatalog({
  latestLabel = '최신',
  mediaLabel = '미디어',
  onValueChange,
  popularLabel = '인기',
  updateArgs,
  value: initialValue,
  variant = 'underline',
}: TabsCatalogProps) {
  const [localValue, setLocalValue] = useState(initialValue);
  const value = updateArgs ? initialValue : localValue;
  const options = [
    { label: popularLabel, value: 'popular' },
    { disabled: true, label: latestLabel, value: 'latest' },
    { label: mediaLabel, value: 'media' },
  ] satisfies readonly TabOption<TabValue>[];

  return (
    <TabList
      accessibilityLabel="검색 결과 유형"
      onValueChange={(nextValue) => {
        onValueChange?.(nextValue);
        if (!updateArgs) {
          setLocalValue(nextValue);
        }
        updateArgs?.({ value: nextValue });
      }}
      value={value}
      variant={variant}
    >
      {options.map((option) => (
        <Tab key={option.value} option={option} />
      ))}
    </TabList>
  );
}

const meta = {
  args: {
    latestLabel: '최신',
    mediaLabel: '미디어',
    onValueChange: fn(),
    popularLabel: '인기',
    value: 'popular',
  },
  argTypes: {
    value: { control: 'select', options: ['popular', 'media'] satisfies TabValue[] },
    variant: { control: 'select', options: ['underline', 'pill'] },
  },
  component: TabsCatalog,
  excludeStories: ['PillInteractionContract', 'UnderlineInteractionContract'],
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Tabs',
} satisfies Meta<typeof TabsCatalog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: {
    controls: {
      disable: false,
      include: ['popularLabel', 'latestLabel', 'mediaLabel', 'value', 'variant'],
    },
  },
  render: (args) => {
    const [, updateArgs] = useArgs();
    return <TabsCatalog {...args} updateArgs={updateArgs} />;
  },
};

export const UnderlineInteractionContract: Story = {
  args: { variant: 'underline' },
  play: async ({ args, canvasElement, step }) => {
    args.onValueChange?.mockClear();
    const group = within(canvasElement).getByRole('tablist', { name: '검색 결과 유형' });
    const popular = within(group).getByRole('tab', { name: '인기' });
    const latest = within(group).getByRole('tab', { name: '최신' });
    const media = within(group).getByRole('tab', { name: '미디어' });

    await step('방향키는 비활성 탭을 건너뛰고 초점만 옮긴다', async () => {
      expect(popular).toHaveAttribute('aria-selected', 'true');
      await userEvent.tab();
      expect(popular).toHaveFocus();
      await userEvent.keyboard('{ArrowRight}');
      expect(media).toHaveFocus();
      await userEvent.keyboard('{ArrowRight}');
      expect(popular).toHaveFocus();
      await userEvent.keyboard('{ArrowLeft}');
      expect(media).toHaveFocus();
      await userEvent.keyboard('{Home}');
      expect(popular).toHaveFocus();
      await userEvent.keyboard('{End}');
      expect(media).toHaveFocus();
      expect(popular).toHaveAttribute('aria-selected', 'true');
      expect(args.onValueChange).not.toHaveBeenCalled();
    });

    await step('Space, Enter와 클릭은 탭을 선택한다', async () => {
      await userEvent.keyboard(' ');
      expect(media).toHaveAttribute('aria-selected', 'true');
      expect(popular).toHaveAttribute('aria-selected', 'false');
      expect(args.onValueChange).toHaveBeenLastCalledWith('media');
      await userEvent.keyboard('{Home}{Enter}');
      expect(popular).toHaveAttribute('aria-selected', 'true');
      expect(args.onValueChange).toHaveBeenLastCalledWith('popular');
      await userEvent.click(media);
      expect(media).toHaveAttribute('aria-selected', 'true');
      expect(args.onValueChange).toHaveBeenCalledTimes(3);
    });

    await step('비활성 탭은 선택되지 않는다', async () => {
      expect(latest).toHaveAttribute('aria-disabled', 'true');
      latest.click();
      expect(media).toHaveAttribute('aria-selected', 'true');
      expect(args.onValueChange).toHaveBeenCalledTimes(3);
    });
  },
};

export const PillVariant: Story = {
  args: { variant: 'pill' },
};

export const PillInteractionContract: Story = {
  ...UnderlineInteractionContract,
  args: { variant: 'pill' },
};
