import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '@/components/ui/Button';
import { FormOverlay } from '@/components/ui/FormOverlay';
import { TextField } from '@/components/ui/TextField';
import { space } from '@/theme/tokens';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FormOverlayState } from '@/components/ui/FormOverlay';

function ReportForm({
  onStateChange,
  submitting,
}: {
  onStateChange: (state: FormOverlayState) => void;
  submitting: boolean;
}) {
  const [value, setValue] = useState('');
  useEffect(
    () => onStateChange({ dirty: value !== '', submitting }),
    [onStateChange, submitting, value],
  );
  return <TextField label="신고 내용" multiline onChangeText={setValue} value={value} />;
}

function FormOverlayFixture({
  onRequestClose,
  submitting,
}: {
  onRequestClose: () => void;
  submitting: boolean;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <View style={{ padding: space[16] }}>
      <Button onPress={() => setVisible(true)}>신고 작성</Button>
      <FormOverlay
        discardConfirmLabel="신고 버리기"
        discardTitle="작성 중인 신고를 버릴까요?"
        onRequestClose={() => {
          onRequestClose();
          setVisible(false);
        }}
        renderForm={({ onStateChange }) => (
          <ReportForm onStateChange={onStateChange} submitting={submitting} />
        )}
        testIDPrefix="report"
        title="게시물 신고"
        visible={visible}
      />
    </View>
  );
}

const meta = {
  args: { onRequestClose: fn(), submitting: false },
  component: FormOverlayFixture,
  title: 'KOSMO/Components/Form Overlay',
} satisfies Meta<typeof FormOverlayFixture>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DiscardContract: Story = {
  play: async ({ args, canvasElement, step }) => {
    const onRequestClose = args.onRequestClose as ReturnType<typeof fn>;
    onRequestClose.mockClear();
    const page = within(canvasElement.ownerDocument.body);
    const trigger = within(canvasElement).getByRole('button', { name: '신고 작성' });
    const close = () => page.findByRole('button', { name: '게시물 신고 닫기' });

    await step('작성하지 않은 폼은 바로 닫힘', async () => {
      await userEvent.click(trigger);
      await waitFor(async () => expect(await close()).toHaveFocus());
      await userEvent.click(await close());
      expect(onRequestClose).toHaveBeenCalledOnce();
      await waitFor(() => expect(trigger).toHaveFocus());
    });

    await step('작성 중이면 확인을 거치고 계속 작성할 수 있음', async () => {
      onRequestClose.mockClear();
      await userEvent.click(trigger);
      await userEvent.type(await page.findByRole('textbox', { name: '신고 내용' }), '내용');
      await userEvent.click(await close());
      const confirm = await page.findByRole('alertdialog', { name: '작성 중인 신고를 버릴까요?' });
      expect(onRequestClose).not.toHaveBeenCalled();
      await userEvent.click(within(confirm).getByRole('button', { name: '계속 작성' }));
      const field = page.getByRole('textbox', { name: '신고 내용' });
      await waitFor(() => expect(field).toHaveFocus());
      expect(field).toHaveValue('내용');
    });

    await step('버리면 닫히고 다음에는 빈 폼으로 열림', async () => {
      await userEvent.click(await close());
      const confirm = await page.findByRole('alertdialog', { name: '작성 중인 신고를 버릴까요?' });
      await userEvent.click(within(confirm).getByRole('button', { name: '신고 버리기' }));
      expect(onRequestClose).toHaveBeenCalledOnce();
      await waitFor(() => expect(trigger).toHaveFocus());
      await userEvent.click(trigger);
      const dialog = await page.findByRole('dialog', { name: '게시물 신고' });
      expect(within(dialog).getByRole('textbox', { name: '신고 내용' })).toHaveValue('');
    });
  },
};

export const SubmittingContract: Story = {
  args: { submitting: true },
  play: async ({ args, canvasElement }) => {
    const onRequestClose = args.onRequestClose as ReturnType<typeof fn>;
    onRequestClose.mockClear();
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(within(canvasElement).getByRole('button', { name: '신고 작성' }));
    const dialog = await page.findByRole('dialog', { name: '게시물 신고' });
    const close = within(dialog).getByRole('button', { name: '게시물 신고 닫기' });
    await waitFor(() => expect(close).toBeDisabled());
    await userEvent.keyboard('{Escape}');
    expect(onRequestClose).not.toHaveBeenCalled();
    expect(page.getByRole('textbox', { name: '신고 내용' })).toBeVisible();
  },
};
