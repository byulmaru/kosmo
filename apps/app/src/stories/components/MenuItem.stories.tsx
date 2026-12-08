import { View } from 'react-native';
import { fn } from 'storybook/test';
import { MenuItem } from '@/components/ui/MenuItem';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  component: MenuItem,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/MenuItem',
} satisfies Meta<typeof MenuItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MenuItems: Story = {
  args: { title: '메뉴 항목' },
  render: () => (
    <Catalog>
      <Section title="시트 메뉴 항목">
        <View role="menu">
          <MenuItem title="기본" onPress={fn()} />
          <MenuItem divider title="삭제" tone="danger" onPress={fn()} />
          <MenuItem divider disabled title="비활성" onPress={fn()} />
          <MenuItem busy divider title="처리 중" onPress={fn()} />
        </View>
      </Section>
      <Section title="팝오버 메뉴 항목">
        <View role="menu">
          <MenuItem presentation="popover" title="기본" onPress={fn()} />
          <MenuItem divider presentation="popover" title="삭제" tone="danger" onPress={fn()} />
        </View>
      </Section>
    </Catalog>
  ),
};

export const Options: Story = {
  args: { title: '옵션' },
  render: () => (
    <Catalog>
      <Section title="목록 상자 옵션">
        {/* RN Role 타입에 listbox가 없어 웹 role을 직접 넘긴다. */}
        <View aria-label="공개 이름" {...({ role: 'listbox' } as Record<string, unknown>)}>
          <MenuItem
            description="계정에 표시할 이름을 선택하세요."
            radius={12}
            role="option"
            selected
            title="선택됨"
            onPress={fn()}
          />
          <MenuItem highlighted radius={12} role="option" title="강조됨" onPress={fn()} />
          <MenuItem disabled radius={12} role="option" title="비활성" onPress={fn()} />
          <MenuItem radius={12} role="option" title="기본" onPress={fn()} />
        </View>
      </Section>
    </Catalog>
  ),
};
