import { useState } from 'react';
import { View } from 'react-native';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '@/components/ui/Button';
import { DrawerLayout } from '@/components/ui/DrawerLayout';
import { Text } from '@/components/ui/Text';
import { space } from '@/theme/tokens';
import type { Meta, StoryObj } from '@storybook/react-vite';

function DrawerLayoutFixture({ initialOpen }: { initialOpen: boolean }) {
  const [open, setOpen] = useState(initialOpen);

  return (
    <View style={{ height: 360, width: 360 }}>
      <Button onPress={() => setOpen(true)}>서랍 열기</Button>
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

export const Open: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const content = canvas.getByText('서랍 안의 내용');
    const expectOpen = () =>
      waitFor(() =>
        expect(content.getBoundingClientRect().left).toBeGreaterThanOrEqual(
          canvasElement.getBoundingClientRect().left,
        ),
      );
    await expectOpen();
    await userEvent.click(canvas.getByRole('button', { name: '서랍 닫기' }));
    await waitFor(() =>
      expect(content.getBoundingClientRect().right).toBeLessThanOrEqual(
        canvasElement.getBoundingClientRect().left,
      ),
    );
    await userEvent.click(canvas.getByRole('button', { name: '서랍 열기' }));
    await expectOpen();
  },
};
