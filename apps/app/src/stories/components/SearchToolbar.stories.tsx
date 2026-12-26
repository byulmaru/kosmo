import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useArgs } from 'storybook/preview-api';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { SearchToolbar } from '@/components/ui/SearchToolbar';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { SearchToolbarLeadingAction, SearchToolbarProps } from '@/components/ui/SearchToolbar';

type CatalogProps = SearchToolbarProps;

function SearchToolbarCatalog({
  disabled = false,
  focused: initialFocused = false,
  leadingAction = 'menu',
  leadingControlAriaControls,
  leadingControlExpanded = false,
  leadingControlRef,
  onBackPress,
  onBlur,
  onClear,
  onFocus,
  onMenuPress,
  onSubmit,
  placeholder = '검색어를 입력하세요',
  query: initialQuery = '',
  renderLeadingControl,
}: CatalogProps) {
  const [focused, setFocused] = useState(initialFocused);
  const [query, setQuery] = useState(initialQuery);

  useEffect(() => setFocused(initialFocused), [initialFocused]);
  useEffect(() => setQuery(initialQuery), [initialQuery]);

  return (
    <View style={{ width: 390 }}>
      <SearchToolbar
        disabled={disabled}
        focused={focused}
        leadingAction={leadingAction}
        leadingControlAriaControls={leadingControlAriaControls}
        leadingControlExpanded={leadingControlExpanded}
        leadingControlRef={leadingControlRef}
        onBackPress={() => {
          setQuery('');
          setFocused(false);
          onBackPress?.();
        }}
        onBlur={() => {
          setFocused(false);
          onBlur();
        }}
        onClear={() => {
          setQuery('');
          onClear();
        }}
        onFocus={() => {
          setFocused(true);
          onFocus();
        }}
        onMenuPress={onMenuPress}
        onSubmit={(text) => {
          setQuery(text);
          setFocused(false);
          onSubmit(text);
        }}
        placeholder={placeholder}
        query={query}
        renderLeadingControl={renderLeadingControl}
      />
    </View>
  );
}

const meta = {
  args: {
    disabled: false,
    focused: false,
    leadingAction: 'menu',
    onBackPress: fn(),
    onBlur: fn(),
    onClear: fn(),
    onFocus: fn(),
    onMenuPress: fn(),
    onSubmit: fn(),
    placeholder: '검색어를 입력하세요',
    query: '',
  },
  argTypes: {
    disabled: { control: 'boolean' },
    focused: { control: 'boolean' },
    leadingAction: {
      control: 'inline-radio',
      options: ['back', 'menu', 'none'] satisfies SearchToolbarLeadingAction[],
    },
    placeholder: { control: 'text' },
    query: { control: 'text' },
  },
  component: SearchToolbarCatalog,
  excludeStories: [
    'BackInteractionContract',
    'ClearHoldInteractionContract',
    'DisabledInteractionContract',
    'InteractionContract',
    'KeyboardOrderContract',
  ],
  parameters: { controls: { disable: true }, layout: 'fullscreen' },
  title: 'KOSMO/Components/Search Toolbar',
} satisfies Meta<typeof SearchToolbarCatalog>;

export default meta;
type Story = StoryObj<typeof meta>;

function getInput(canvasElement: HTMLElement) {
  return within(canvasElement).getByRole('textbox', { name: '검색어' });
}

function getButton(canvasElement: HTMLElement, name: string) {
  return within(canvasElement).getByRole('button', { name });
}

function expectTouchTarget(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  expect(rect.width).toBeGreaterThanOrEqual(44);
  expect(rect.height).toBeGreaterThanOrEqual(44);
}

export const Playground: Story = {
  render: (args) => {
    const [, updateArgs] = useArgs<SearchToolbarProps>();
    return (
      <SearchToolbarCatalog
        {...args}
        onBackPress={() => {
          args.onBackPress?.();
          updateArgs({ focused: false, query: '' });
        }}
        onBlur={() => {
          args.onBlur();
          updateArgs({ focused: false });
        }}
        onClear={() => {
          args.onClear();
          updateArgs({ query: '' });
        }}
        onFocus={() => {
          args.onFocus();
          updateArgs({ focused: true });
        }}
        onSubmit={(text) => {
          args.onSubmit(text);
          updateArgs({ focused: false, query: text });
        }}
      />
    );
  },
  args: { query: '코스모' },
  parameters: {
    controls: {
      disable: false,
      include: ['disabled', 'focused', 'leadingAction', 'placeholder', 'query'],
    },
  },
  play: async ({ canvasElement }) => {
    expect(getInput(canvasElement)).toHaveValue('코스모');
    for (const name of ['메뉴 열기', '검색 지우기']) {
      const button = getButton(canvasElement, name);
      expect(button).toBeEnabled();
      expectTouchTarget(button);
    }
    expect(within(canvasElement).queryByRole('button', { name: '뒤로' })).not.toBeInTheDocument();
  },
};

export const InteractionContract: Story = {
  ...Playground,
  args: { ...Playground.args, query: '기존 검색어' },
  render: (args) => <SearchToolbarCatalog {...args} />,
  parameters: { controls: { disable: true } },
  play: async ({ args, canvasElement, step }) => {
    args.onBackPress?.mockClear();
    args.onBlur.mockClear();
    args.onClear.mockClear();
    args.onFocus.mockClear();
    args.onMenuPress?.mockClear();
    args.onSubmit.mockClear();
    const canvas = within(canvasElement);
    const input = getInput(canvasElement);

    await step('입력 이벤트 원문과 leading callback 확인', async () => {
      await userEvent.clear(input);
      await userEvent.type(input, '한글 검색');
      expect(input).toHaveValue('한글 검색');

      await userEvent.keyboard('{Enter}');
      expect(args.onSubmit).toHaveBeenLastCalledWith('한글 검색');

      await userEvent.click(getButton(canvasElement, '메뉴 열기'));
      expect(args.onMenuPress).toHaveBeenCalledOnce();
      expect(args.onBackPress).not.toHaveBeenCalled();
    });

    await step('지우기 뒤 입력을 비우고 포커스를 유지', async () => {
      const clear = getButton(canvasElement, '검색 지우기');
      await userEvent.click(clear);
      expect(args.onClear).toHaveBeenCalledOnce();
      await waitFor(() => {
        expect(input).toHaveValue('');
        expect(input).toHaveFocus();
      });
      expect(canvas.queryByRole('button', { name: '검색 지우기' })).toBeNull();
    });
  },
};

export const KeyboardOrderContract: Story = {
  args: { query: '코스모' },
  parameters: { controls: { disable: true } },
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    expect(getButton(canvasElement, '메뉴 열기')).toHaveFocus();
    await userEvent.tab();
    expect(getInput(canvasElement)).toHaveFocus();
    await userEvent.tab();
    expect(getButton(canvasElement, '검색 지우기')).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(getInput(canvasElement)).toHaveFocus();
  },
};

export const BackInteractionContract: Story = {
  args: { leadingAction: 'back', query: '코스모', focused: true },
  parameters: { controls: { disable: true } },
  render: (args) => (
    <View style={{ width: 390 }}>
      <SearchToolbar {...args} />
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    const input = getInput(canvasElement);
    await userEvent.click(getButton(canvasElement, '뒤로'));
    expect(args.onBackPress).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(input).toHaveValue('');
      expect(within(canvasElement).queryByRole('button', { name: '검색 지우기' })).toBeNull();
    });
  },
};

export const ClearHoldInteractionContract: Story = {
  args: { focused: true, leadingAction: 'none', query: '코스모' },
  parameters: { controls: { disable: true } },
  render: (args) => (
    <View style={{ width: 390 }}>
      <SearchToolbar {...args} />
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    const user = userEvent.setup();
    const input = getInput(canvasElement);
    await user.click(input);
    await user.type(input, ' 검색');
    const clear = getButton(canvasElement, '검색 지우기');

    await user.pointer({ keys: '[MouseLeft>]', target: clear });
    expect(input).toHaveValue('코스모 검색');
    expect(args.onClear).not.toHaveBeenCalled();

    await user.pointer({
      keys: '[/MouseLeft]',
      target: getButton(canvasElement, '검색 지우기'),
    });
    expect(args.onClear).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(input).toHaveValue('');
      expect(input).toHaveFocus();
    });
  },
};

export const LeadingActionUnavailable: Story = {
  args: { leadingAction: 'menu', onMenuPress: undefined },
  play: async ({ canvasElement }) => {
    expect(getButton(canvasElement, '메뉴 열기')).toBeDisabled();
    expect(getInput(canvasElement)).toBeEnabled();
  },
};

export const Disabled: Story = {
  args: { disabled: true, query: '비활성 검색어' },
  play: async ({ canvasElement }) => {
    const input = getInput(canvasElement);
    const menu = getButton(canvasElement, '메뉴 열기');
    const clear = getButton(canvasElement, '검색 지우기');

    expect(input).toHaveAttribute('readonly');
    expect(input).toHaveAttribute('aria-disabled', 'true');
    expect(menu).toBeDisabled();
    expect(clear).toBeDisabled();
  },
};

export const ReducedMotion: Story = {
  args: { query: '코스모' },
  globals: { reduceMotion: true },
};

export const DisabledInteractionContract: Story = {
  args: { disabled: true, query: '비활성 검색어' },
  parameters: { controls: { disable: true } },
  play: async ({ args, canvasElement }) => {
    const input = getInput(canvasElement);
    const menu = getButton(canvasElement, '메뉴 열기');
    const clear = getButton(canvasElement, '검색 지우기');

    await userEvent.type(input, '변경');
    await userEvent.keyboard('{Enter}');
    menu.click();
    clear.click();
    expect(input).toHaveValue('비활성 검색어');
    expect(args.onFocus).not.toHaveBeenCalled();
    expect(args.onSubmit).not.toHaveBeenCalled();
    expect(args.onMenuPress).not.toHaveBeenCalled();
    expect(args.onClear).not.toHaveBeenCalled();
  },
};
