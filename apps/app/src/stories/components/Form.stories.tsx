import { expect, fireEvent, fn, userEvent, within } from 'storybook/test';
import { Form } from '@/components/ui/Form';
import { TextField } from '@/components/ui/TextField';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  args: { accessibilityLabel: '소개 작성', children: null, onSubmit: fn(), submitOnModEnter: true },
  argTypes: { children: { control: false } },
  component: Form,
  render: (args) => (
    <Form {...args}>
      <TextField label="소개" multiline />
    </Form>
  ),
  title: 'KOSMO/Components/Form',
} satisfies Meta<typeof Form>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SubmitShortcut: Story = {
  play: async ({ args, canvasElement }) => {
    const onSubmit = args.onSubmit as ReturnType<typeof fn>;
    onSubmit.mockClear();
    const input = within(canvasElement).getByRole('textbox', { name: '소개' });
    await userEvent.type(input, '안녕하세요{Enter}');
    fireEvent.keyDown(input, { ctrlKey: true, isComposing: true, key: 'Enter' });
    fireEvent.keyDown(input, { ctrlKey: true, key: 'Enter', keyCode: 229 });
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await userEvent.keyboard('{Meta>}{Enter}{/Meta}');
    expect(onSubmit).toHaveBeenCalledTimes(2);
  },
};

export const ShortcutOff: Story = {
  args: { submitOnModEnter: false },
  play: async ({ args, canvasElement }) => {
    const onSubmit = args.onSubmit as ReturnType<typeof fn>;
    onSubmit.mockClear();
    await userEvent.click(within(canvasElement).getByRole('textbox', { name: '소개' }));
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(onSubmit).not.toHaveBeenCalled();
  },
};
