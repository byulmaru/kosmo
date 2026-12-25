import assert from 'node:assert/strict';
import { afterEach, before, describe, it, mock } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { rgbaToThumbHash } from 'thumbhash';
import { colors, elevations } from '@/theme/tokens';
import type { ComponentType } from 'react';
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';
import type { PostMediaItem, PostMediaOpenHandler } from './PostMediaImage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ImageMock = (props: Record<string, unknown>) => createElement('Image', props);

mock.module('react-native', {
  exports: {
    StyleSheet: {
      absoluteFill: { bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 },
      create: <T>(styles: T) => styles,
    },
    Text: 'Text',
    View: 'View',
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('@/lib/RemoteImage', {
  exports: { Image: ImageMock },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('@/theme/ThemeProvider', {
  exports: {
    useElevation: () => elevations.light,
    useReducedMotion: () => false,
    useTheme: () => colors.light,
    useThemeMode: () => 'light',
  },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('@/components/ui/PressableSurface', {
  exports: { PressableSurface: 'PressableSurface' },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('@/components/ui/Button', {
  exports: { Button: 'Button' },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module(new URL('../ui/StateView.tsx', import.meta.url), {
  exports: { Skeleton: (props: object) => createElement('Skeleton', props) },
} as unknown as Parameters<typeof mock.module>[1]);
mock.module('./MediaProtectionBadge', {
  exports: { MediaProtectionBadge: () => createElement('MediaProtectionBadge') },
} as unknown as Parameters<typeof mock.module>[1]);

let PostMediaImage: ComponentType<{
  fill?: boolean;
  index: number;
  interactive?: boolean;
  item: PostMediaItem;
  onOpen?: PostMediaOpenHandler;
  uncropped?: boolean;
}>;
let renderer: ReactTestRenderer | null = null;

before(async () => {
  ({ PostMediaImage } = await import('./PostMediaImage'));
});

afterEach(async () => {
  if (renderer) {
    await act(async () => renderer?.unmount());
    renderer = null;
  }
});

describe('PostMediaImage', () => {
  it('처음에는 로딩을 표시하고 성공 뒤 오류는 fallback을 표시한다', async () => {
    await render(0, media('landscape', '가로 이미지'));
    assert.equal(rendered('Skeleton').length, 1);
    assert.equal(rendered('Skeleton')[0]?.props.height, '100%');
    assert.equal(rendered('Skeleton')[0]?.props.width, '100%');
    assert.equal(image('landscape').props.accessibilityState.busy, true);

    await act(async () => image('landscape').props.onLoad(loaded()));
    assert.equal(rendered('Skeleton').length, 0);
    assert.equal(image('landscape').props.accessibilityState.busy, false);

    await act(async () => image('landscape').props.onError());
    assert.equal(rendered('Skeleton').length, 0);
    assert.ok(byTestId('post-media-error-landscape'));
  });

  it('같은 Media ID의 새 URL은 다시 loading으로 시작하고 이전 source의 성공 이벤트는 무시한다', async () => {
    const original = media('same-id', '같은 이미지');
    await render(0, original);
    const previousLoad = image(original.id).props.onLoad;

    await act(async () => previousLoad(loaded()));
    assert.equal(rendered('Skeleton').length, 0);

    const updated = { ...original, url: 'https://media.example/delayed-same-id-updated.webp' };
    await render(0, updated);
    assert.equal(image(original.id).props.source.uri, updated.url);
    assert.equal(rendered('Skeleton').length, 1);
    assert.equal(image(original.id).props.accessibilityState.busy, true);
    assert.equal(frameAspectRatio(original.id), 1);

    await act(async () => previousLoad(loaded()));
    assert.equal(rendered('Skeleton').length, 1);
    assert.equal(image(original.id).props.accessibilityState.busy, true);

    await act(async () => image(original.id).props.onLoad(loaded()));
    assert.equal(rendered('Skeleton').length, 0);
    assert.equal(image(original.id).props.accessibilityState.busy, false);

    const newMedia = { ...media('new-media', '새 이미지'), url: updated.url };
    const previousMediaLoad = image(original.id).props.onLoad;
    await render(0, newMedia);
    assert.equal(rendered('Skeleton').length, 1);
    assert.equal(image('new-media').props.accessibilityState.busy, true);

    await act(async () => previousMediaLoad(loaded()));
    assert.equal(rendered('Skeleton').length, 1);
    assert.equal(image('new-media').props.accessibilityState.busy, true);
  });

  it('이전 URL의 load 이벤트는 새 URL의 비율을 바꾸지 못한다', async () => {
    const original = media('same-id', '가로 이미지');
    await render(0, original);
    const previousLoad = image(original.id).props.onLoad;

    await render(0, { ...original, url: 'https://media.example/same-id-updated.webp' });
    await act(async () => previousLoad(loaded(2400, 900)));
    assert.equal(frameAspectRatio(original.id), 1);

    await act(async () => image(original.id).props.onLoad(loaded(1600, 900)));
    assert.equal(frameAspectRatio(original.id), 1600 / 900);
  });

  it('nullable Alt Text fallback과 load 크기의 비율을 적용하되 세로 이미지는 정사각형으로 제한한다', async () => {
    await render(1, media('landscape', null));
    assert.equal(frameAspectRatio('landscape'), 1);
    await act(async () => image('landscape').props.onLoad(loaded(1600, 900)));

    assert.equal(image('landscape').props.accessibilityLabel, '2번째 첨부 이미지');
    assert.equal(frameAspectRatio('landscape'), 1600 / 900);

    await render(0, media('portrait', '세로 이미지'));
    await act(async () => image('portrait').props.onLoad(loaded(900, 1600)));
    assert.equal(frameAspectRatio('portrait'), 1);
  });

  it('크기가 없는 load 이벤트는 비율을 바꾸지 않고 로딩을 끝낸다', async () => {
    const item = media('landscape', '가로 이미지');
    await render(0, item);

    await act(async () => image(item.id).props.onLoad(loaded(0, 0)));

    assert.equal(frameAspectRatio(item.id), 1);
    assert.equal(rendered('Skeleton').length, 0);
  });

  it('interactive 정상 image tile은 viewer 목적을 알리고 선택 index만 연다', async () => {
    let openedIndex: number | null = null;
    let originControl: unknown;
    let stopped = false;
    await render(2, media('landscape', '가로 이미지'), true, true, (index, origin) => {
      openedIndex = index;
      originControl = origin;
    });

    const open = pressable('가로 이미지 크게 보기');
    assert.equal(open.props.accessibilityRole, 'button');
    await act(async () =>
      open.props.onPress({
        stopPropagation: () => {
          stopped = true;
        },
      }),
    );

    assert.equal(openedIndex, 2);
    assert.equal(stopped, true);
    assert.equal(typeof originControl, 'object');

    await render(2, media('landscape', '가로 이미지'), false, true, () => undefined);
    assert.equal(rendered('PressableSurface').length + rendered('Button').length, 0);
  });

  it('strictly filtered images show a passive badge and keep the image name and open action', async () => {
    let openedIndex: number | null = null;
    const filteredItem = { ...media('filtered', '원본 ALT'), aiProhibitFilterApplied: true };
    await render(1, filteredItem, true, false, (index) => {
      openedIndex = index;
    });

    assert.equal(rendered('MediaProtectionBadge').length, 1);
    assert.equal(image('filtered').props.accessibilityLabel, '원본 ALT, 학습방지 필터 적용됨');
    const filteredOpen = pressable('원본 ALT, 학습방지 필터 적용됨 크게 보기');
    await act(async () => filteredOpen.props.onPress({ stopPropagation: () => undefined }));
    assert.equal(openedIndex, 1);

    for (const aiProhibitFilterApplied of [false, null, undefined]) {
      const item = { ...media('unprotected', '원본 ALT'), aiProhibitFilterApplied };
      await render(1, item, true, false, () => undefined);
      assert.equal(rendered('MediaProtectionBadge').length, 0);
      assert.equal(image('unprotected').props.accessibilityLabel, '원본 ALT');
      assert.equal(pressable('원본 ALT 크게 보기').props.accessibilityRole, 'button');
    }
  });

  it('단일 이미지 오류에서 action만 표시하고 같은 URL로 Image를 다시 mount한다', async () => {
    await render(0, media('landscape', '가로 이미지'));
    const source = image('landscape').props.source;
    await act(async () => image('landscape').props.onLoad(loaded(1600, 900)));

    await act(async () => image('landscape').props.onError());
    assert.equal(rendered('Image').length, 0);

    await act(async () => pressable('가로 이미지 다시 시도').props.onPress());
    assert.deepEqual(image('landscape').props.source, source);
    assert.equal(rendered('Skeleton').length, 1);
    assert.equal(image('landscape').props.accessibilityState.busy, true);
    assert.equal(frameAspectRatio('landscape'), 1600 / 900);

    await act(async () => image('landscape').props.onLoad(loaded()));
    assert.equal(rendered('Skeleton').length, 0);
    assert.equal(image('landscape').props.accessibilityState.busy, false);

    await act(async () => image('landscape').props.onError());

    assert.equal(pressable('가로 이미지 다시 시도').type, 'Button');
  });

  it('URL이 없으면 재시도 없이 fallback을 표시한다', async () => {
    await render(0, { ...media('missing', null), url: null }, true, true);

    assert.ok(byTestId('post-media-error-missing'));
    assert.equal(rendered('PressableSurface').length + rendered('Button').length, 0);
    assert.equal(textContents().includes('1번째 첨부 이미지을 불러오지 못했습니다.'), true);
  });

  it('비대화형 이미지 오류에서는 재시도 control을 표시하지 않는다', async () => {
    await render(0, media('landscape', '가로 이미지'), false, true);

    await act(async () => image('landscape').props.onError());
    assert.ok(byTestId('post-media-error-landscape'));
    assert.equal(rendered('PressableSurface').length + rendered('Button').length, 0);
    assert.equal(textContents().includes('가로 이미지을 불러오지 못했습니다.'), true);
  });

  it('uncropped 이미지는 load된 원본 비율과 contain 표시를 사용한다', async () => {
    await render(0, media('tall', '세로 긴 이미지'), true, false, undefined, true);
    assert.equal(image('tall').props.contentFit, 'contain');

    await act(async () => image('tall').props.onLoad(loaded(600, 1800)));
    assert.equal(frameAspectRatio('tall'), 1 / 3);
  });

  it('기본 표시는 contain 없이 cover를 쓰고 세로 이미지를 정사각형으로 제한한다', async () => {
    await render(0, media('tall', '세로 긴 이미지'));
    assert.equal(image('tall').props.contentFit, 'cover');

    await act(async () => image('tall').props.onLoad(loaded(600, 1800)));
    assert.equal(frameAspectRatio('tall'), 1);
  });

  it('uncropped 이미지는 thumbhash의 근사 비율을 load 전 초기 비율로 쓴다', async () => {
    const thumbhash = thumbhashFor(30, 90);
    await render(0, { ...media('hashed', '해시 이미지'), thumbhash }, true, false, undefined, true);

    const ratio = frameAspectRatio('hashed');
    assert.ok(ratio !== undefined);
    assert.ok(Math.abs(ratio - 1 / 3) < 0.05, `expected about 1/3, got ${ratio}`);
    assert.equal(rendered('Skeleton').length, 1);
  });

  it('유효하지 않은 thumbhash는 1:1 초기 비율로 대체한다', async () => {
    await render(
      0,
      { ...media('broken-hash', '깨진 해시'), thumbhash: 'not-a-thumbhash!' },
      true,
      false,
      undefined,
      true,
    );
    assert.equal(frameAspectRatio('broken-hash'), 1);
  });

  it('thumbhash 근사 비율은 load된 실제 비율로 바뀐다', async () => {
    const thumbhash = thumbhashFor(30, 90);
    await render(
      0,
      { ...media('corrected', '보정 이미지'), thumbhash },
      true,
      false,
      undefined,
      true,
    );
    await act(async () => image('corrected').props.onLoad(loaded(1600, 900)));
    assert.equal(frameAspectRatio('corrected'), 1600 / 900);
  });

  it('tile 경계에서는 measured aspect ratio 대신 frame을 채우고 fallback도 같은 경계를 채운다', async () => {
    await render(0, media('landscape', '가로 이미지'), true, true);

    const frameStyle = flattenStyle(byTestId('post-media-frame-landscape').props.style);
    assert.equal(frameStyle.height, '100%');
    assert.equal(frameStyle.aspectRatio, undefined);
    assert.equal(flattenStyle(image('landscape').props.style).height, '100%');

    await act(async () => image('landscape').props.onError());
    const fallbackStyle = flattenStyle(byTestId('post-media-error-landscape').props.style);
    assert.equal(fallbackStyle.height, '100%');
    assert.equal(fallbackStyle.minHeight, 0);
    const retry = pressable('가로 이미지 다시 시도');
    assert.equal(retry.props.size, 'large');
    assert.equal(retry.props.shape, 'pill');
    assert.equal(retry.props.tone, 'secondary');
    const retryStyle = flattenStyle(retry.props.style);
    assert.equal(retryStyle.minWidth, 0);
    assert.equal(retryStyle.width, '100%');
  });
});

function loaded(width = 1600, height = 900) {
  return { cacheType: 'none', source: { height, mediaType: null, url: '', width } };
}

function media(id: string, altText: string | null): PostMediaItem {
  return { altText, id, url: `https://media.example/${id}.webp` };
}

async function render(
  index: number,
  item: PostMediaItem,
  interactive = true,
  fill = false,
  onOpen?: PostMediaOpenHandler,
  uncropped = false,
) {
  await act(async () => {
    const props = { fill, index, interactive, item, onOpen, uncropped };
    if (renderer) {
      renderer.update(createElement(PostMediaImage, props));
    } else {
      renderer = create(createElement(PostMediaImage, props));
    }
  });
  assert.ok(renderer);
}

function thumbhashFor(width: number, height: number): string {
  const rgba = new Uint8Array(width * height * 4).fill(255);
  return Buffer.from(rgbaToThumbHash(width, height, rgba)).toString('base64');
}

function rendered(type: string): ReactTestInstance[] {
  assert.ok(renderer);
  return renderer.root.findAll((node) => node.type === type);
}

function pressable(accessibilityLabel: string): ReactTestInstance {
  const result = [...rendered('PressableSurface'), ...rendered('Button')].find(
    (node) => node.props.accessibilityLabel === accessibilityLabel,
  );
  assert.ok(result);
  return result;
}

function image(id: string): ReactTestInstance {
  return byTestId(`post-media-image-${id}`);
}

function frameAspectRatio(id: string): number | undefined {
  const style = byTestId(`post-media-frame-${id}`).props.style as ReadonlyArray<{
    aspectRatio?: number;
  }>;
  return style.find(({ aspectRatio }) => aspectRatio !== undefined)?.aspectRatio;
}

function byTestId(testID: string): ReactTestInstance {
  assert.ok(renderer);
  return renderer.root.findByProps({ testID });
}

function textContents(): string[] {
  return rendered('Text').map(renderedText);
}

function flattenStyle(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) {
    return style.reduce<Record<string, unknown>>(
      (result, value) => ({ ...result, ...flattenStyle(value) }),
      {},
    );
  }
  return (style ?? {}) as Record<string, unknown>;
}

function renderedText(instance: ReactTestInstance): string {
  return instance.children
    .map((child) => (typeof child === 'string' ? child : renderedText(child)))
    .join('');
}
