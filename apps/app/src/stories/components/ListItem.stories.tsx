import { View } from 'react-native';
import { fn } from 'storybook/test';
import { ListItem } from '@/components/ui/ListItem';
import { Catalog, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  argTypes: {
    density: { control: 'inline-radio', options: ['default', 'compact'] },
  },
  component: ListItem,
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/ListItem',
} satisfies Meta<typeof ListItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  args: {
    description: '계정에 표시할 이름을 선택하세요.',
    density: 'default',
    disabled: false,
    divider: true,
    selected: false,
    title: '공개 이름',
  },
  parameters: { controls: { disable: false, include: ['density', 'disabled', 'selected'] } },
  render: (args) => (
    <Catalog>
      <ListItem {...args} />
    </Catalog>
  ),
};

export const Slots: Story = {
  args: { title: '알림', onPress: fn() },
  render: () => (
    <Catalog>
      <Section title="앞뒤 요소">
        <ListItem
          description="앞에 아이콘, 뒤에 값이 있는 행"
          divider
          leading={<View style={{ width: 24, height: 24, backgroundColor: '#ddd' }} />}
          title="알림"
          trailing={<View style={{ width: 16, height: 16, backgroundColor: '#999' }} />}
          onPress={fn()}
        />
      </Section>
    </Catalog>
  ),
};

export const Density: Story = {
  args: { title: '화면' },
  render: () => (
    <Catalog>
      <Section title="밀도">
        <ListItem density="default" divider title="기본 밀도" onPress={fn()} />
        <ListItem density="compact" title="compact 밀도" onPress={fn()} />
      </Section>
    </Catalog>
  ),
};

export const States: Story = {
  args: { title: '상태' },
  render: () => (
    <Catalog>
      <Section title="상태">
        {/* RN Role 타입에 listbox가 없어 웹 role을 직접 넘긴다. */}
        <View aria-label="상태 선택" {...({ role: 'listbox' } as Record<string, unknown>)}>
          <ListItem divider selected itemRole="option" title="선택됨" onPress={fn()} />
        </View>
        <ListItem divider highlighted title="강조됨" onPress={fn()} />
        <ListItem divider disabled title="비활성" onPress={fn()} />
        <ListItem title="기본" onPress={fn()} />
      </Section>
    </Catalog>
  ),
};

export const MenuItems: Story = {
  args: { title: '메뉴 항목', variant: 'menuitem' },
  render: () => (
    <Catalog>
      <Section title="메뉴 항목">
        <View role="menu">
          <ListItem divider dividerEdge="top" title="기본" variant="menuitem" onPress={fn()} />
          <ListItem
            divider
            dividerEdge="top"
            title="삭제"
            tone="danger"
            variant="menuitem"
            onPress={fn()}
          />
          <ListItem
            divider
            dividerEdge="top"
            disabled
            title="비활성"
            variant="menuitem"
            onPress={fn()}
          />
          <ListItem busy dividerEdge="top" title="처리 중" variant="menuitem" onPress={fn()} />
        </View>
      </Section>
    </Catalog>
  ),
};

export const LongTitle: Story = {
  args: { title: '아주 긴 항목 이름도 줄바꿈되며 행 밖으로 넘치지 않아야 합니다' },
  render: () => (
    <Catalog>
      <Section title="긴 제목">
        <ListItem
          description="설명도 길게 이어져도 trailing 요소와 겹치지 않고 여러 줄로 흐릅니다."
          title="아주 긴 항목 이름도 줄바꿈되며 행 밖으로 넘치지 않아야 합니다"
          trailing={<View style={{ width: 16, height: 16, backgroundColor: '#999' }} />}
          onPress={fn()}
        />
      </Section>
    </Catalog>
  ),
};
