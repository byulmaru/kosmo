import { useMemo, useState } from 'react';
import { Text } from 'react-native';
import { RelayEnvironmentProvider } from 'react-relay';
import { Environment, Network, RecordSource, Store } from 'relay-runtime';
import { expect, screen, within } from 'storybook/test';
import { ComposerSurfaceShell } from '@/components/post/ComposerSurfaceShell';
import { Catalog } from '../StoryFrame';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { GraphQLResponse } from 'relay-runtime';

const meta = {
  component: ComposerSurfaceShell,
  title: 'KOSMO/Components/Composer Surface Shell',
} satisfies Meta;

export default meta;

function ComposerSurfaceShellStoryHost() {
  const environment = useMemo(
    () =>
      new Environment({
        network: Network.create(() => Promise.resolve({ data: {} } as GraphQLResponse)),
        store: new Store(new RecordSource()),
      }),
    [],
  );
  const [open, setOpen] = useState(true);

  return (
    <RelayEnvironmentProvider environment={environment}>
      <Catalog>
        <ComposerSurfaceShell
          backdropTestID="composer-surface-shell-backdrop"
          dialogLabel="게시글 수정 쓰기"
          dialogTestID="composer-surface-shell-dialog"
          discardDescription="작성 중인 내용이 사라집니다."
          discardTitle="수정을 취소할까요?"
          identity="composer-surface-shell-story"
          onRequestClose={() => setOpen(false)}
          open={open}
          title="게시글 수정"
        >
          {({ renderSurface }) =>
            renderSurface({ form: <Text>수정할 내용</Text>, mediaEditorOpen: false })
          }
        </ComposerSurfaceShell>
      </Catalog>
    </RelayEnvironmentProvider>
  );
}

type Story = StoryObj<typeof ComposerSurfaceShellStoryHost>;

export const Open: Story = {
  globals: { viewport: { isRotated: false, value: 'kosmoFull' } },
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: '게시글 수정 쓰기' });
    const dialogScope = within(dialog);

    expect(dialogScope.getByText('수정할 내용')).toBeVisible();
    expect(dialogScope.getByRole('button', { name: '닫기' })).toBeVisible();
  },
  render: () => <ComposerSurfaceShellStoryHost />,
};
