import { expect, fn, userEvent, within } from 'storybook/test';
import { Button } from '@/components/ui/Button';
import { Catalog, Row, Section } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta = {
  args: {
    children: '버튼',
    disabled: false,
    loading: false,
    loadingText: '처리 중',
    onPress: fn(),
    size: 'default',
    tone: 'primary',
  },
  argTypes: {
    size: {
      control: 'select',
      description: '`compact`는 Web Post Composer footer 전용이며 Native에서는 사용하지 않습니다.',
      options: ['default', 'compact'],
    },
    tone: { control: 'select', options: ['primary', 'secondary', 'danger', 'ghost'] },
  },
  component: Button,
  excludeStories: [
    'InteractionContract',
    'DisabledContract',
    'LoadingContract',
    'ReducedMotionLoadingContract',
  ],
  parameters: { controls: { disable: true } },
  title: 'KOSMO/Components/Button',
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  parameters: {
    controls: {
      disable: false,
      include: ['children', 'disabled', 'loading', 'loadingText', 'size', 'tone'],
    },
  },
  render: (args) => <Button {...args} style={{ alignSelf: 'flex-start' }} />,
};

export const InteractionContract: Story = {
  play: async ({ args, canvasElement }) => {
    args.onPress?.mockClear();
    const button = within(canvasElement).getByRole('button', { name: '버튼' });
    await userEvent.tab();
    expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(args.onPress).toHaveBeenCalledTimes(1);
    await userEvent.click(button);
    expect(args.onPress).toHaveBeenCalledTimes(2);
  },
};

export const DisabledContract: Story = {
  args: { disabled: true },
  play: async ({ args, canvasElement }) => {
    args.onPress?.mockClear();
    const button = within(canvasElement).getByRole('button', { name: '버튼' });
    expect(button).toBeDisabled();
    button.click();
    expect(args.onPress).not.toHaveBeenCalled();
  },
};

export const LoadingContract: Story = {
  args: {
    accessibilityLabel: '게시글 저장',
    children: '저장',
    loading: true,
    loadingText: '저장 중',
  },
  play: async ({ args, canvasElement }) => {
    args.onPress?.mockClear();
    const button = within(canvasElement).getByRole('button', { name: '게시글 저장' });
    expect(button).toBeDisabled();
    expect(within(button).getByText('저장 중')).toBeVisible();
    expect(within(button).getByLabelText('게시글 저장 처리 중')).toBeVisible();
    expect(within(button).queryByText('게시글 저장')).not.toBeInTheDocument();
    button.click();
    expect(args.onPress).not.toHaveBeenCalled();
  },
};

export const ReducedMotionLoadingContract: Story = {
  args: { ...LoadingContract.args, loadingText: '' },
  globals: { reduceMotion: true },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: '게시글 저장' });
    expect(within(button).getByLabelText('게시글 저장 처리 중')).toHaveTextContent('···');
    expect(within(button).queryByText('게시글 저장')).not.toBeInTheDocument();
  },
};

export const RepresentativeStates: Story = {
  render: () => (
    <Catalog>
      <Section title="Sizes and tones">
        <Row>
          <Button>기본</Button>
          <Button tone="secondary">보조</Button>
          <Button tone="danger">위험</Button>
          <Button tone="ghost">고스트</Button>
          <Button size="compact">기본 Compact</Button>
          <Button size="compact" tone="secondary">
            보조 Compact
          </Button>
          <Button size="compact" tone="danger">
            위험 Compact
          </Button>
        </Row>
      </Section>
      <Section title="Shape and attachment">
        <Row>
          <Button shape="pill">필</Button>
          <Button shape="pill" tone="secondary">
            보조 필
          </Button>
          <Button attached="start" tone="primary">
            앞
          </Button>
          <Button attached="end" tone="primary">
            뒤
          </Button>
        </Row>
      </Section>
      <Section title="Static states">
        <Row>
          <Button disabled>비활성</Button>
          <Button loading loadingText="처리 중">
            저장
          </Button>
          <Button disabled loading loadingText="처리 중">
            저장 비활성
          </Button>
          <Button disabled size="compact">
            비활성 Compact
          </Button>
          <Button loading loadingText="처리 중" size="compact">
            저장 Compact
          </Button>
          <Button disabled loading loadingText="처리 중" size="compact">
            저장 비활성 Compact
          </Button>
        </Row>
      </Section>
    </Catalog>
  ),
};
