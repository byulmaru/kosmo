import { useState } from 'react';
import { View } from 'react-native';
import { DrawerLayout } from '@/components/ui/DrawerLayout';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import type { Meta, StoryObj } from '@storybook/react-vite';

function DrawerLayoutFixture({ initialOpen }: { initialOpen: boolean }) {
  const [open, setOpen] = useState(initialOpen);

  return (
    <View style={{ height: 360, width: 360 }}>
      <DrawerLayout
        drawerPosition="left"
        drawerType="front"
        drawerWidth={240}
        onClose={() => setOpen(false)}
        onOpen={() => setOpen(true)}
        open={open}
        overlayAccessibilityLabel="서랍 닫기"
        renderDrawerContent={() => (
          <View style={{ padding: space[16] }}>
            <Text variant="labelM">서랍 안의 내용</Text>
          </View>
        )}
      >
        <View style={{ padding: space[16] }}>
          <Text>서랍 뒤의 화면</Text>
        </View>
      </DrawerLayout>
    </View>
  );
}

const meta = {
  args: { initialOpen: true },
  component: DrawerLayoutFixture,
  title: 'KOSMO/Components/Drawer Layout',
} satisfies Meta<typeof DrawerLayoutFixture>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};
