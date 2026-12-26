import assert from 'node:assert/strict';
import { before, beforeEach, mock, test } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ElementType, ReactNode } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as MultiSelectComboboxModule from './MultiSelectCombobox';

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HostProps = {
  children?: ReactNode;
  style?: unknown;
};

const host = (name: string) => (props: HostProps) =>
  createElement(name as unknown as ElementType, props, props.children);

const IconButtonHost = host('IconButton');
const ListboxOptionHost = host('ListboxOption');
const ProfileTagChipHost = host('ProfileTagChip');
const TextFieldHost = host('TextField');
const PressableHost = host('Pressable');
const TextHost = 'Text' as unknown as ElementType;
const ViewHost = 'View' as unknown as ElementType;
const TextInputHost = 'TextInput' as unknown as ElementType;

let platformOS: 'android' | 'ios' | 'web' = 'web';

mockModule('react-native', {
  Platform: {
    get OS() {
      return platformOS;
    },
  },
  Pressable: PressableHost,
  StyleSheet: { create: <T>(styles: T) => styles },
  Text: TextHost,
  TextInput: TextInputHost,
  View: ViewHost,
});
mockModule(require.resolve('lucide-react-native'), {
  Search: host('Search'),
  X: host('X'),
});
mockModule('@/theme/ThemeProvider', {
  useTheme: () => ({
    backgroundElevated: 'elevated',
    backgroundSurface: 'surface',
    borderDefault: 'border',
    borderSubtle: 'subtle-border',
    foregroundPrimary: 'primary',
    foregroundSecondary: 'secondary',
    foregroundMuted: 'muted',
    stateDisabledForeground: 'disabled-foreground',
    stateDisabledSurface: 'disabled-surface',
    stateFocusRing: 'focus-ring',
    stateHover: 'hover',
    statePressed: 'pressed',
  }),
});
mockModule('@/theme/tokens', {
  borderWidths: { 1: 1, 2: 2 },
  iconSizes: { 20: 20 },
  radius: { 8: 8, 12: 12, full: 999 },
  space: { 0: 0, 4: 4, 8: 8, 12: 12, 16: 16, 48: 48 },
  textStyles: {
    uiCopyM: {},
    uiLabelM: {},
    uiLabelL: {},
  },
});
mockModule('@/components/profile/ProfileTagChip', {
  ProfileTagChip: ProfileTagChipHost,
});
mockModule('@/components/ui/IconButton', {
  ICON_BUTTON_TARGET_SIZE: 32,
  IconButton: IconButtonHost,
});
mockModule('@/components/ui/ListboxOption', {
  ListboxOption: ListboxOptionHost,
});
mockModule('@/components/ui/TextField', {
  TextField: TextFieldHost,
});

let multiSelectComboboxModule: typeof MultiSelectComboboxModule | undefined;

before(async () => {
  multiSelectComboboxModule = await import('./MultiSelectCombobox');
});

beforeEach(() => {
  platformOS = 'web';
});

type Option = MultiSelectComboboxModule.MultiSelectOption;

const options: Option[] = [
  { label: '공개 이름', value: 'public' },
  { disabled: true, label: '사용 중지됨', value: 'disabled' },
  { label: '프로필 소개', value: 'bio' },
];

function renderCombobox(
  overrides: Partial<MultiSelectComboboxModule.MultiSelectComboboxProps> = {},
) {
  assert.ok(multiSelectComboboxModule);
  const props: MultiSelectComboboxModule.MultiSelectComboboxProps = {
    emptyMessage: '일치하는 항목이 없습니다.',
    onQueryChange: () => undefined,
    onSelectedOptionsChange: () => undefined,
    options,
    placeholder: '검색어를 입력하세요',
    query: '',
    searchLabel: '항목 검색',
    selectedLabel: '선택된 항목',
    selectedOptions: [options[0]],
    ...overrides,
  };
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(multiSelectComboboxModule!.MultiSelectCombobox, props));
  });
  assert.ok(renderer);
  return renderer;
}

function inputNode(renderer: ReactTestRenderer) {
  return renderer.root.findByType(TextFieldHost);
}

function optionNodes(renderer: ReactTestRenderer) {
  return renderer.root.findAllByType(ListboxOptionHost);
}

test('opens native results without unsupported listbox roles and preserves selection', () => {
  for (const platform of ['android', 'ios'] as const) {
    platformOS = platform;
    let selectedOptions: readonly Option[] | undefined;
    const renderer = renderCombobox({
      onSelectedOptionsChange: (next) => {
        selectedOptions = next;
      },
    });
    act(() => inputNode(renderer).props.onFocus({}));
    const results = renderer.root.findByProps({ accessibilityLabel: '항목 검색 결과' });

    assert.equal(results.props.accessibilityRole, undefined);
    assert.equal(results.props.role, undefined);
    assert.equal(results.props['aria-multiselectable'], undefined);
    assert.equal(optionNodes(renderer)[0].props.selected, true);
    assert.equal(optionNodes(renderer)[1].props.disabled, true);
    assert.equal(optionNodes(renderer)[2].props.selected, false);
    act(() => optionNodes(renderer)[2].props.onSelect());
    assert.deepEqual(selectedOptions, [options[0], options[2]]);
    act(() => renderer.unmount());
  }
});
