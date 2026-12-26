import { useState } from 'react';
import { Text, View } from 'react-native';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '@/components/ui/Button';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { useTheme } from '@/theme/ThemeProvider';
import { space, textStyles } from '@/theme/tokens';
import type { Meta, StoryObj } from '@storybook/react-vite';

type FixtureProps = {
  dismissDisabled: boolean;
  onClose: () => void;
  role: 'dialog' | 'alertdialog';
};

function ModalSheetFixture({ dismissDisabled, onClose, role }: FixtureProps) {
  const [visible, setVisible] = useState(false);
  const theme = useTheme();

  return (
    <View style={{ padding: space[16] }}>
      <Button onPress={() => setVisible(true)}>시트 열기</Button>
      <ModalSheet
        dismissDisabled={dismissDisabled}
        onClose={() => {
          onClose();
          setVisible(false);
        }}
        role={role}
        title="프로필 확인"
        visible={visible}
      >
        <Text style={[textStyles.uiCopyM, { color: theme.foregroundSecondary }]}>
          공개 프로필의 정보를 확인해 주세요.
        </Text>
      </ModalSheet>
    </View>
  );
}

const meta = {
  args: { dismissDisabled: false, onClose: fn(), role: 'dialog' },
  argTypes: { role: { control: 'inline-radio', options: ['dialog', 'alertdialog'] } },
  component: ModalSheetFixture,
  title: 'KOSMO/Components/Modal Sheet',
} satisfies Meta<typeof ModalSheetFixture>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Dialog: Story = {
  play: async ({ args, canvasElement }) => {
    const onClose = args.onClose as ReturnType<typeof fn>;
    onClose.mockClear();
    const page = within(canvasElement.ownerDocument.body);
    const trigger = within(canvasElement).getByRole('button', { name: '시트 열기' });
    const open = async () => {
      await userEvent.click(trigger);
      const dialog = await page.findByRole(args.role, { name: '프로필 확인' });
      await waitFor(() =>
        expect(dialog).toContainElement(document.activeElement as HTMLElement | null),
      );
      return dialog;
    };
    const expectClosed = async (calls: number) => {
      await waitFor(() =>
        expect(page.queryByRole(args.role, { name: '프로필 확인' })).not.toBeInTheDocument(),
      );
      expect(onClose).toHaveBeenCalledTimes(calls);
      await waitFor(() => expect(trigger).toHaveFocus());
    };

    let dialog = await open();
    await userEvent.click(within(dialog).getByText('공개 프로필의 정보를 확인해 주세요.'));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    await expectClosed(1);

    dialog = await open();
    await userEvent.click(within(dialog).getByRole('button', { name: '프로필 확인 닫기' }));
    await expectClosed(2);
  },
};

export const AlertDialog: Story = { args: { role: 'alertdialog' }, play: Dialog.play };

export const DismissDisabled: Story = {
  args: { dismissDisabled: true },
  play: async ({ args, canvasElement }) => {
    const onClose = args.onClose as ReturnType<typeof fn>;
    onClose.mockClear();
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(within(canvasElement).getByRole('button', { name: '시트 열기' }));
    const dialog = await page.findByRole('dialog', { name: '프로필 확인' });
    const close = within(dialog).getByRole('button', { name: '닫기' });
    expect(close).toBeDisabled();
    close.click();
    within(dialog).getByRole('button', { name: '프로필 확인 닫기' }).click();
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog).toBeVisible();
  },
};
