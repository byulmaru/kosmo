import assert from 'node:assert/strict';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { colors, elevations } from '@/theme/tokens';
import type { ComponentType, ReactNode } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { PostLinkPreviewData } from './PostLinkPreview';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockModule = (specifier: string | URL, exports: object) =>
  mock.module(specifier, {
    exports,
  } as unknown as Parameters<typeof mock.module>[1]);
const openedURLs: string[] = [];

mockModule('react-native', {
  Linking: {
    openURL: async (url: string) => {
      openedURLs.push(url);
    },
  },
  Platform: { OS: 'web' },
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  View: 'View',
});
mockModule('@/lib/RemoteImage', { Image: 'Image' });
mockModule('@/components/shell/NavigationLink', {
  NavigationLink: ({ children, href }: { children: ReactNode; href: unknown }) =>
    createElement('NavigationLink', { href }, children),
});
mockModule('@/theme/ThemeProvider', {
  useElevation: () => elevations.light,
  useTheme: () => colors.light,
  useThemeMode: () => 'light',
  useReducedMotion: () => false,
});
mockModule('@/components/ui/PressableSurface', { PressableSurface: 'PressableSurface' });
let PostLinkPreviewCard: ComponentType<{
  interactive?: boolean;
  preview: PostLinkPreviewData;
}>;
let renderer: ReactTestRenderer | null = null;

before(async () => {
  ({ PostLinkPreviewCard } = await import('./PostLinkPreview'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
  mock.restoreAll();
  openedURLs.length = 0;
});

describe('PostLinkPreviewCard', () => {
  it('links a KOSMO preview to its app route and stops the parent post press', async () => {
    await render({
      preview: {
        description: null,
        imageUrl: null,
        title: 'KOSMO 게시글',
        url: 'https://kos.moe/@alice/post-id?source=preview#latest',
      },
    });

    const [appLink] = rendered('NavigationLink');
    assert.equal(appLink?.props.href, '/@alice/post-id?source=preview#latest');
    const [card] = rendered('PressableSurface');
    assert.ok(card);
    let stopped = false;
    await act(async () =>
      card.props.onPress({
        preventDefault: () => assert.fail('앱 경로 이동을 취소하면 안 된다'),
        stopPropagation: () => {
          stopped = true;
        },
      }),
    );
    assert.equal(stopped, true);
    assert.deepEqual(openedURLs, []);
  });

  it('puts only a wide enough image before the copy as the preview changes', async () => {
    const preview: PostLinkPreviewData = {
      description: null,
      imageHeight: 400,
      imageUrl: null,
      imageWidth: 600,
      title: '제목',
      url: 'https://example.com/article',
    };
    await render({ preview });
    assert.equal(rendered('Image').length, 0);

    const imageUrl = 'https://cdn.example.com/preview.webp';
    await update({ ...preview, imageUrl, imageWidth: 599, imageHeight: 399 });
    assertCompactImage();

    await update({ ...preview, imageUrl });
    assertLargeImage();

    await update({ ...preview, imageUrl, imageHeight: 401 });
    assertCompactImage();

    await update({ ...preview, imageUrl, imageHeight: null });
    assertCompactImage();

    await update({ ...preview, imageUrl, imageHeight: 0 });
    assertCompactImage();

    await update({ ...preview, imageUrl, imageWidth: undefined, imageHeight: undefined });
    assertCompactImage();

    await update({ ...preview, imageWidth: 600, imageHeight: 400 });
    assert.equal(rendered('Image').length, 0);
  });
});

async function render(props: { interactive?: boolean; preview: PostLinkPreviewData }) {
  await act(async () => {
    renderer = create(createElement(PostLinkPreviewCard, props));
  });
}

async function update(preview: PostLinkPreviewData) {
  await act(async () => {
    renderer?.update(createElement(PostLinkPreviewCard, { preview }));
  });
}

function rendered(type: string): ReactTestInstance[] {
  return renderer?.root.findAll((node) => node.type === type) ?? [];
}

function assertLargeImage() {
  assert.equal(visualOrder()[0], 'Image');
}

function assertCompactImage() {
  assert.equal(visualOrder()[0], 'Text');
  assert.equal(rendered('Image').length, 1);
}

function visualOrder(): string[] {
  return (
    renderer?.root
      .findAll((node) => String(node.type) === 'Image' || String(node.type) === 'Text')
      .map(({ type }) => String(type)) ?? []
  );
}
