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
mockModule('@/components/ui/RemoteImage', { Image: 'Image' });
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
  it('opens the original URL and stops the parent post press', async () => {
    const url = 'https://example.com/articles/first-link';
    await render({
      preview: {
        description: null,
        imageUrl: null,
        title: '원문 페이지 제목',
        url,
      },
    });

    const card = rendered('PressableSurface')[0];
    assert.ok(card);
    assert.equal(card.props.accessibilityRole, 'link');
    assert.equal(card.props.accessibilityLabel, '원문 페이지 제목, example.com');
    assert.equal(rendered('Image').length, 0);
    assert.deepEqual(rendered('Text').map(renderedText), ['example.com', '원문 페이지 제목']);

    let prevented = false;
    let stopped = false;
    await act(async () =>
      card.props.onPress({
        preventDefault: () => {
          prevented = true;
        },
        stopPropagation: () => {
          stopped = true;
        },
      }),
    );
    assert.equal(prevented, true);
    assert.equal(stopped, true);
    assert.deepEqual(openedURLs, [url]);
  });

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

  it('shows an image and long text without making a noninteractive preview a link', async () => {
    const preview: PostLinkPreviewData = {
      description: '긴 설명 '.repeat(30),
      imageUrl: 'https://cdn.example.com/preview.webp',
      title: '긴 제목 '.repeat(30),
      url: 'https://example.com/a/long/path',
    };
    await render({ interactive: false, preview });

    assert.equal(rendered('PressableSurface').length, 0);
    assert.equal(rendered('Image').length, 1);
    assert.deepEqual(rendered('Image')[0]?.props.source, { uri: preview.imageUrl });
    const [hostname, title, description] = rendered('Text');
    assert.equal(hostname?.props.numberOfLines, 1);
    assert.equal(title?.props.numberOfLines, 2);
    assert.equal(description?.props.numberOfLines, 2);
  });

  it('renders a qualifying image above the copy in a 16:9 frame on first render', async () => {
    const preview: PostLinkPreviewData = {
      description: '설명',
      imageHeight: 400,
      imageUrl: 'https://cdn.example.com/preview.webp',
      imageWidth: 600,
      title: '제목',
      url: 'https://example.com/article',
    };
    await render({ preview });

    const image = rendered('Image')[0];
    assert.ok(image);
    assert.equal(image.props.contentFit, 'cover');
    assert.deepEqual(image.props.source, { uri: preview.imageUrl });
    assertLargeImage();

    await update({ ...preview, imageHeight: 401 });
    assertCompactImage();
  });

  it('derives image layout immediately from the current URL and dimensions', async () => {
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
  const image = rendered('Image')[0];
  assert.ok(image);
  const style = flattenStyle(image.parent?.props.style);
  assert.equal(style.aspectRatio, 16 / 9);
  assert.equal(style.width, '100%');
  assert.equal(style.height, undefined);
  assert.equal(visualOrder()[0], 'Image');
}

function assertCompactImage() {
  const image = rendered('Image')[0];
  assert.ok(image);
  const style = flattenStyle(image.parent?.props.style);
  assert.equal(style.width, 96);
  assert.equal(style.height, 96);
  assert.equal(style.aspectRatio, undefined);
  assert.equal(visualOrder()[0], 'Text');
}

function flattenStyle(style: unknown): Record<string, unknown> {
  if (!Array.isArray(style)) {
    return style && typeof style === 'object' ? (style as Record<string, unknown>) : {};
  }
  return Object.assign({}, ...style.flat(Infinity).filter(Boolean));
}

function renderedText(instance: ReactTestInstance): string {
  return instance.children
    .map((child) => (typeof child === 'string' ? child : renderedText(child)))
    .join('');
}

function visualOrder(): string[] {
  return (
    renderer?.root
      .findAll((node) => String(node.type) === 'Image' || String(node.type) === 'Text')
      .map(({ type }) => String(type)) ?? []
  );
}
