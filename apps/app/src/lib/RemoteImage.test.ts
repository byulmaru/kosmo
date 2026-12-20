import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import type { ComponentType } from 'react';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const state = {
  cacheConfigs: [] as object[],
  hasModule: true,
  os: 'ios',
  sizeQueries: [] as string[],
};
const ExpoImageMock = Object.assign((props: object) => createElement('ExpoImage', props), {
  configureCache: (config: object) => state.cacheConfigs.push(config),
});

const mockModule = (specifier: string, exports: object) =>
  mock.module(specifier, { exports } as unknown as Parameters<typeof mock.module>[1]);
mockModule('expo', { requireOptionalNativeModule: () => (state.hasModule ? {} : null) });
mockModule('expo-image', { Image: ExpoImageMock });
mockModule('react-native', {
  Image: Object.assign((props: object) => createElement('RNImage', props), {
    getSize: (uri: string, done: (width: number, height: number) => void) => {
      state.sizeQueries.push(uri);
      done(1600, 900);
    },
  }),
  Platform: {
    get OS() {
      return state.os;
    },
  },
});

let loads = 0;
async function load() {
  loads += 1;
  const module = (await import(`./RemoteImage.tsx?case=${loads}`)) as {
    Image: ComponentType<Record<string, unknown>>;
  };
  return module.Image;
}

function render(Image: ComponentType<Record<string, unknown>>, props: Record<string, unknown>) {
  let renderer!: ReturnType<typeof create>;
  act(() => {
    renderer = create(createElement(Image, props));
  });
  return renderer.root;
}

beforeEach(() => {
  state.cacheConfigs = [];
  state.sizeQueries = [];
  state.hasModule = true;
  state.os = 'ios';
});

describe('RemoteImage', () => {
  it('ExpoImage 모듈이 있으면 expo-image를 쓰고 iOS 메모리 캐시 상한을 건다', async () => {
    const Image = await load();
    const root = render(Image, { source: { uri: 'a' } });

    assert.equal(root.findAllByType(ExpoImageMock as never).length, 1);
    assert.deepEqual(state.cacheConfigs, [{ maxMemoryCost: 32 * 1024 * 1024 }]);
  });

  it('iOS가 아니면 캐시 상한을 설정하지 않는다', async () => {
    state.os = 'android';
    await load();

    assert.deepEqual(state.cacheConfigs, []);
  });

  it('ExpoImage 모듈이 없으면 RN Image로 contentFit을 resizeMode로 옮겨 그린다', async () => {
    state.hasModule = false;
    const Image = await load();
    const root = render(Image, { contentFit: 'contain', source: { uri: 'a' } });

    const native = root.findByProps({ resizeMode: 'contain' });
    assert.equal(native.props.fadeDuration, 0);
    assert.equal(root.findAllByType(ExpoImageMock as never).length, 0);
    assert.deepEqual(state.cacheConfigs, []);
  });

  it('fallback은 load 이벤트의 크기를 expo-image 형태로 넘긴다', async () => {
    state.hasModule = false;
    const Image = await load();
    const loaded: unknown[] = [];
    const root = render(Image, {
      onLoad: (event: unknown) => loaded.push(event),
      source: { uri: 'a' },
    });

    act(() =>
      root.findByProps({ resizeMode: 'cover' }).props.onLoad({
        nativeEvent: { source: { height: 300, uri: 'a', width: 600 } },
      }),
    );

    assert.deepEqual(loaded, [
      { cacheType: 'none', source: { height: 300, mediaType: null, url: '', width: 600 } },
    ]);
  });

  it('fallback은 load 이벤트에 크기가 없으면 getSize로 보충한다', async () => {
    state.hasModule = false;
    const Image = await load();
    const loaded: unknown[] = [];
    const root = render(Image, {
      onLoad: (event: unknown) => loaded.push(event),
      source: { uri: 'a' },
    });

    act(() => root.findByProps({ resizeMode: 'cover' }).props.onLoad({ nativeEvent: {} }));

    assert.deepEqual(loaded, [
      { cacheType: 'none', source: { height: 900, mediaType: null, url: '', width: 1600 } },
    ]);
    assert.deepEqual(state.sizeQueries, ['a']);
  });
});
