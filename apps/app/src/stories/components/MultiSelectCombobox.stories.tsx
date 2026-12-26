import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useArgs } from 'storybook/preview-api';
import { expect, fireEvent, fn, userEvent, within } from 'storybook/test';
import { MultiSelectCombobox } from '@/components/ui/MultiSelectCombobox';
import { space } from '@/theme/tokens';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type {
  MultiSelectComboboxProps,
  MultiSelectOption,
} from '@/components/ui/MultiSelectCombobox';

const catalogOptions: MultiSelectOption[] = [
  { label: '마스토돈', value: 'mastodon' },
  { label: '블루스카이', value: 'bluesky' },
  { label: '마이크로블로그', value: 'microblog' },
  { label: '마이크로포스트', value: 'micropost' },
];

type StoryArgs = MultiSelectComboboxProps;
type MultiSelectStoryProps = StoryArgs & {
  updateArgs?: (update: Partial<Pick<StoryArgs, 'query' | 'selectedOptions'>>) => void;
};

function MultiSelectStory({ updateArgs, ...args }: MultiSelectStoryProps) {
  const [query, setQuery] = useState(args.query);
  const [selectedOptions, setSelectedOptions] = useState(args.selectedOptions);
  useEffect(() => setQuery(args.query), [args.query]);
  useEffect(() => setSelectedOptions(args.selectedOptions), [args.selectedOptions]);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const options = normalizedQuery
    ? args.options.filter((option) => option.label.toLocaleLowerCase().includes(normalizedQuery))
    : args.options;

  return (
    <View style={styles.frame}>
      <MultiSelectCombobox
        {...args}
        onCreateOption={(nextQuery) => {
          args.onCreateOption?.(nextQuery);
        }}
        onQueryChange={(nextQuery) => {
          setQuery(nextQuery);
          args.onQueryChange(nextQuery);
          updateArgs?.({ query: nextQuery });
        }}
        onSelectedOptionsChange={(nextOptions) => {
          setSelectedOptions(nextOptions);
          args.onSelectedOptionsChange(nextOptions);
          updateArgs?.({ selectedOptions: nextOptions });
        }}
        options={options}
        query={query}
        selectedOptions={selectedOptions}
      />
    </View>
  );
}

const meta = {
  args: {
    createOptionLabel: '새 태그 추가',
    emptyMessage: '일치하는 태그가 없습니다.',
    onCreateOption: fn(),
    onQueryChange: fn(),
    onSelectedOptionsChange: fn(),
    options: catalogOptions,
    placeholder: '태그를 검색하세요',
    query: '',
    searchLabel: '태그 검색',
    selectedLabel: '선택된 태그',
    selectedOptions: [catalogOptions[0]],
  },
  component: MultiSelectCombobox,
  excludeStories: ['DisabledContract', 'InteractionContract'],
  parameters: { controls: { disable: true } },
  render: (args) => <MultiSelectStory {...args} />,
  title: 'KOSMO/Components/Multi Select Combobox',
} satisfies Meta<StoryArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  render: (args) => {
    const [, updateArgs] = useArgs<StoryArgs>();
    return <MultiSelectStory {...args} updateArgs={updateArgs} />;
  },
  args: {
    disabled: false,
    query: '',
  },
  argTypes: {
    createOptionLabel: { control: 'text' },
    disabled: { control: 'boolean' },
    emptyMessage: { control: 'text' },
    options: {
      control: 'object',
      description: '검색 결과에 표시할 전체 태그입니다.',
    },
    placeholder: { control: 'text' },
    query: { control: 'text', description: '현재 검색어입니다.' },
    searchLabel: { control: 'text' },
    selectedLabel: { control: 'text' },
    selectedOptions: {
      control: 'object',
      description: 'options의 value와 일치하면 선택 상태로 표시되는 태그입니다.',
    },
  },
  parameters: {
    controls: {
      disable: false,
      include: [
        'createOptionLabel',
        'disabled',
        'emptyMessage',
        'options',
        'placeholder',
        'query',
        'searchLabel',
        'selectedLabel',
        'selectedOptions',
      ],
    },
  },
};

export const InteractionContract: Story = {
  args: {
    options: [
      { disabled: true, label: '보관된 태그', value: 'archived' },
      ...catalogOptions.slice(0, 1),
      { disabled: true, label: '사용 중지된 태그', value: 'disabled' },
      ...catalogOptions.slice(1),
    ],
  },
  play: async ({ args, canvasElement, step }) => {
    args.onCreateOption?.mockClear();
    args.onQueryChange.mockClear();
    args.onSelectedOptionsChange.mockClear();
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox', { name: '태그 검색' });
    const option = (name: string) => canvas.getByRole('option', { name });
    const expectActive = (name: string) =>
      expect(input).toHaveAttribute('aria-activedescendant', option(name).id);

    await step('초점을 받으면 목록을 열고 선택 상태를 알린다', async () => {
      expect(input).toHaveAttribute('aria-expanded', 'false');
      await userEvent.click(input);
      expect(input).toHaveAttribute('aria-expanded', 'true');
      const listbox = canvas.getByRole('listbox', { name: '태그 검색 결과' });
      expect(input).toHaveAttribute('aria-controls', listbox.id);
      expect(input).toHaveAttribute('aria-autocomplete', 'list');
      expectActive('마스토돈');
      expect(listbox).toHaveAttribute('aria-multiselectable', 'true');
      expect(option('마스토돈')).toHaveAttribute('aria-selected', 'true');
      expect(option('블루스카이')).toHaveAttribute('aria-selected', 'false');
    });

    await step('방향키는 비활성 항목을 건너뛰고 Enter로 선택한다', async () => {
      await userEvent.keyboard('{ArrowDown}');
      expectActive('블루스카이');
      fireEvent.keyDown(input, { isComposing: true, key: 'Enter' });
      expect(args.onSelectedOptionsChange).not.toHaveBeenCalled();
      await userEvent.keyboard('{Enter}');
      expect(args.onSelectedOptionsChange).toHaveBeenLastCalledWith([
        catalogOptions[0],
        catalogOptions[1],
      ]);
      expect(input).toHaveAttribute('aria-expanded', 'false');
    });

    await step('Escape로 닫고 ArrowUp으로 마지막 항목부터 다시 연다', async () => {
      await userEvent.keyboard('{ArrowUp}');
      expectActive('마이크로포스트');
      await userEvent.keyboard('{Escape}');
      expect(input).toHaveAttribute('aria-expanded', 'false');
      expect(input).not.toHaveAttribute('aria-activedescendant');
    });

    await step('선택한 태그를 제거한다', async () => {
      await userEvent.click(canvas.getByRole('button', { name: '블루스카이 제거' }));
      expect(args.onSelectedOptionsChange).toHaveBeenLastCalledWith([catalogOptions[0]]);
    });

    await step('검색 결과가 바뀌면 첫 결과부터 가리킨다', async () => {
      await userEvent.click(input);
      await userEvent.keyboard('마이크로{ArrowDown}');
      expectActive('마이크로포스트');
      await userEvent.keyboard('블');
      expectActive('마이크로블로그');
      await userEvent.click(canvas.getByRole('button', { name: '검색어 지우기' }));
      expect(args.onQueryChange).toHaveBeenLastCalledWith('');
    });

    await step('결과가 없으면 안내하고 Enter로 현재 검색어를 만든다', async () => {
      await userEvent.type(input, '새 태그');
      expect(canvas.getByText('일치하는 태그가 없습니다.')).toBeVisible();
      expectActive('새 태그 추가');
      await userEvent.keyboard('{Enter}');
      expect(args.onCreateOption).toHaveBeenLastCalledWith('새 태그');
      expect(input).toHaveAttribute('aria-expanded', 'false');
    });
  },
};

export const DisabledContract: Story = {
  args: { disabled: true, query: '블루' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('combobox', { name: '태그 검색' });
    expect(input).toHaveAttribute('aria-disabled', 'true');
    expect(input).toHaveAttribute('readonly');
    expect(canvas.getByRole('button', { name: '검색어 지우기' })).toBeDisabled();
    expect(canvas.getByRole('button', { name: '마스토돈 제거' })).toBeDisabled();
    await userEvent.click(input);
    expect(canvas.queryByRole('listbox')).not.toBeInTheDocument();
  },
};

export const RepresentativeStates: Story = {
  render: (args) => (
    <View style={styles.catalog}>
      <MultiSelectStory
        {...args}
        options={catalogOptions}
        query=""
        selectedOptions={[catalogOptions[0], catalogOptions[1]]}
      />
      <MultiSelectStory {...args} options={[]} query="새 태그" selectedOptions={[]} />
      <MultiSelectStory
        {...args}
        options={[
          {
            label: '분산형 소셜 네트워크에서 사용하는 이름이 아주 긴 태그 예시',
            value: 'long',
          },
        ]}
        query=""
        selectedOptions={[
          {
            label: '분산형 소셜 네트워크에서 사용하는 이름이 아주 긴 태그 예시',
            value: 'long',
          },
        ]}
      />
      <MultiSelectStory {...args} disabled options={catalogOptions} query="" selectedOptions={[]} />
    </View>
  ),
};

const styles = StyleSheet.create({
  catalog: { gap: space[24], maxWidth: 560, padding: space[16] },
  frame: { maxWidth: 560, padding: space[16], width: '100%' },
});
