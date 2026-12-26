import { expect, userEvent, within } from 'storybook/test';
import baseMeta, {
  BoundaryContract as boundaryContract,
  InteractionContract as interactionContract,
} from './SettingsLinkRow.stories';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { fn } from 'storybook/test';

const meta = {
  ...baseMeta,
  excludeStories: [],
  title: 'KOSMO/Components/Settings Link Row/Tests',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const InteractionContract: Story = interactionContract;
export const CurrentPageContract: Story = {
  args: { currentPage: true, selected: true },
  play: ({ args, canvasElement }) => {
    const row = within(canvasElement).getByRole('link', {
      name: '게시물 기본 공개 범위 설정 열기',
    });
    expect(row).toHaveAttribute('aria-current', 'page');
    expect(within(row).getByText(args.description!)).toBeVisible();
  },
};

export const ExternalTargetContract: Story = {
  args: { external: true, href: 'https://id.byulmaru.co', target: '_blank' },
  play: async ({ args, canvasElement }) => {
    const onNavigate = args.onNavigate as ReturnType<typeof fn>;
    onNavigate.mockClear();
    const row = within(canvasElement).getByRole('link', {
      name: '게시물 기본 공개 범위 설정 열기',
    });
    expect(row).toHaveAttribute('target', '_blank');
    expect(row).toHaveAttribute('rel', 'noopener noreferrer');
    row.addEventListener('click', (event) => event.preventDefault());
    await userEvent.click(row);
    expect(onNavigate).toHaveBeenCalledOnce();
  },
};

export const BoundaryContract: Story = {
  ...boundaryContract,
  parameters: { controls: { disable: true } },
  play: ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('시스템')).toBeVisible();
    for (const row of canvas.getAllByRole('link')) {
      const { bottom, height, left, right, top } = row.getBoundingClientRect();
      expect(height).toBeGreaterThanOrEqual(40);
      for (const [x, y] of [
        [left + 1, top + height / 2],
        [right - 1, top + height / 2],
        [left + 1, bottom - 1],
      ]) {
        expect(row.contains(row.ownerDocument.elementFromPoint(x!, y!))).toBe(true);
      }
    }
  },
};
