import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it, mock } from 'node:test';
import vm from 'node:vm';
import { createElement } from 'react';
import { act, create } from 'react-test-renderer';
import { isLocale, matchLocale, resolveLocale } from './locales';
import type { ReactTestRenderer } from 'react-test-renderer';
import type * as LocaleProviderModule from './LocaleProvider';
import type { Locale } from './locales';

describe('matchLocale', () => {
  it('matches by language and ignores region, script and case', () => {
    assert.equal(matchLocale('ko-KR'), 'ko');
    assert.equal(matchLocale('en_GB'), 'en');
    assert.equal(matchLocale('JA'), 'ja');
    assert.equal(matchLocale('ja-Hira-JP'), 'ja');
  });

  it('rejects unsupported and malformed tags', () => {
    assert.equal(matchLocale('zh-Hant'), undefined);
    assert.equal(matchLocale(''), undefined);
    assert.equal(matchLocale('korean'), undefined);
  });
});

describe('resolveLocale', () => {
  it('uses the first supported device language in preference order', () => {
    assert.equal(resolveLocale({ device: ['fr-FR', 'ja-JP', 'ko-KR'] }), 'ja');
  });

  it('prefers a supported account locale over the device', () => {
    assert.equal(resolveLocale({ account: 'en', device: ['ko-KR'] }), 'en');
  });

  it('falls through an unsupported account locale to the device list', () => {
    assert.equal(resolveLocale({ account: 'fr', device: ['ko-KR'] }), 'ko');
  });

  it('falls back to en when nothing matches or the device list is empty', () => {
    assert.equal(resolveLocale({ device: ['fr-FR', 'zh-CN'] }), 'en');
    assert.equal(resolveLocale({ device: [] }), 'en');
  });
});

describe('isLocale', () => {
  it('accepts only supported locale codes', () => {
    assert.equal(isLocale('ko'), true);
    assert.equal(isLocale('ko-KR'), false);
    assert.equal(isLocale(null), false);
  });
});

const html = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
const bootstrapSource = /<script id="locale-bootstrap">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';

const channelScript = readFileSync(new URL('../../public/channel.js', import.meta.url), 'utf8');
const documentScripts = [
  ...html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g),
];

function runDocumentScripts({
  channelSource,
  language,
}: {
  channelSource: string;
  language: string;
}) {
  const document = { documentElement: { lang: 'ko' } };
  const context = vm.createContext({
    document,
    localStorage: { getItem: () => null },
    navigator: { language, languages: [language] },
  });
  for (const [, attributes, inline] of documentScripts) {
    if (/\bsrc="\/channel\.js"/.test(attributes) && !/\b(async|defer)\b/.test(attributes)) {
      vm.runInContext(channelSource, context);
    } else if (attributes.includes('id="locale-bootstrap"')) {
      vm.runInContext(inline, context);
    }
  }
  return document.documentElement.lang;
}

function runBootstrap({
  channel,
  languages,
  stored,
  storageThrows = false,
}: {
  channel: unknown;
  languages: string[];
  stored?: string;
  storageThrows?: boolean;
}) {
  const document = { documentElement: { lang: 'ko' } };
  const localStorage = {
    getItem: (key: string) => {
      if (storageThrows) {
        throw new Error('blocked');
      }
      return key === 'kosmo.locale' ? (stored ?? null) : null;
    },
  };
  vm.runInNewContext(bootstrapSource, {
    __KOSMO_CHANNEL__: channel,
    document,
    localStorage,
    navigator: { language: languages[0], languages },
  });
  return document.documentElement.lang;
}

const channels: unknown[] = ['dev', 'prod', undefined, '', 'staging', 'DEV'];
const globals = globalThis as typeof globalThis & {
  __DEV__?: unknown;
  __KOSMO_CHANNEL__?: unknown;
  IS_REACT_ACT_ENVIRONMENT?: boolean;
};
let storedLocale: string | null = null;
const getItem = mock.fn(async () => storedLocale);
const setItem = mock.fn(async () => undefined);
mock.module('@react-native-async-storage/async-storage', {
  exports: { default: { getItem, setItem } },
} as unknown as Parameters<typeof mock.module>[1]);
// expo-localization은 Node에서 불러오지 못해 러너 locale을 따르므로 기기 언어를 고정한다.
mock.module('@/i18n/deviceLocales', {
  exports: { getDeviceLocaleTags: () => ['en-US'] },
} as unknown as Parameters<typeof mock.module>[1]);

let isLocaleSwitchingEnabled: typeof LocaleProviderModule.isLocaleSwitchingEnabled;
let LocaleProvider: typeof LocaleProviderModule.LocaleProvider;
let useLocale: typeof LocaleProviderModule.useLocale;
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalChannel = globals.__KOSMO_CHANNEL__;
const webDocument = { documentElement: { lang: 'ko' } };

before(async () => {
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  ({ isLocaleSwitchingEnabled, LocaleProvider, useLocale } = await import('./LocaleProvider'));
});

after(() => {
  if (originalDocument) {
    Object.defineProperty(globalThis, 'document', originalDocument);
  } else {
    Reflect.deleteProperty(globalThis, 'document');
  }
  if (originalChannel === undefined) {
    delete globals.__KOSMO_CHANNEL__;
  } else {
    globals.__KOSMO_CHANNEL__ = originalChannel;
  }
});

function useWebChannel(channel: unknown) {
  Object.defineProperty(globalThis, 'document', { configurable: true, value: webDocument });
  webDocument.documentElement.lang = 'ko';
  globals.__KOSMO_CHANNEL__ = channel;
}

async function renderProvider(stored: string | null) {
  storedLocale = stored;
  getItem.mock.resetCalls();
  setItem.mock.resetCalls();
  let current: ReturnType<typeof useLocale> | undefined;
  const Probe = () => {
    current = useLocale();
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(createElement(LocaleProvider, null, createElement(Probe)));
  });
  return {
    get locale() {
      return current?.locale;
    },
    setLocale: async (next: Locale) => act(async () => current?.setLocale(next)),
    unmount: () => act(() => renderer?.unmount()),
  };
}

describe('locale switching gate', () => {
  it('reads the channel set by /channel.js, which runs before locale-bootstrap', () => {
    assert.equal(runDocumentScripts({ channelSource: channelScript, language: 'en-US' }), 'en');
    assert.equal(
      runDocumentScripts({
        channelSource: "globalThis.__KOSMO_CHANNEL__ = 'prod';",
        language: 'en-US',
      }),
      'ko',
    );
  });

  it('turns switching on only for the dev channel, in locale-bootstrap and LocaleProvider alike', () => {
    for (const channel of channels) {
      useWebChannel(channel);
      const bootstrapLang = runBootstrap({ channel, languages: ['en-US'], stored: 'ja' });

      assert.equal(isLocaleSwitchingEnabled(), channel === 'dev', String(channel));
      assert.equal(bootstrapLang, channel === 'dev' ? 'ja' : 'ko', String(channel));
    }
  });

  it('leaves lang as ko outside dev for any browser language or stored locale', () => {
    for (const channel of channels.filter((value) => value !== 'dev')) {
      assert.equal(runBootstrap({ channel, languages: ['en-US'] }), 'ko');
      assert.equal(runBootstrap({ channel, languages: ['ja-JP'], stored: 'en' }), 'ko');
      assert.equal(runBootstrap({ channel, languages: ['fr-FR'], storageThrows: true }), 'ko');
    }
  });

  it('resolves the browser language the way resolveLocale does on dev', () => {
    assert.equal(runBootstrap({ channel: 'dev', languages: ['en-US'] }), 'en');
    assert.equal(runBootstrap({ channel: 'dev', languages: ['fr-FR', 'ja-JP'] }), 'ja');
    assert.equal(runBootstrap({ channel: 'dev', languages: ['fr-FR'] }), 'en');
    assert.equal(runBootstrap({ channel: 'dev', languages: ['en-US'], stored: 'ja' }), 'ja');
    assert.equal(runBootstrap({ channel: 'dev', languages: ['ko-KR'], storageThrows: true }), 'ko');
  });

  it('keeps prod web on ko, ignores setLocale and skips storage', async () => {
    useWebChannel('prod');
    const provider = await renderProvider('en');
    await provider.setLocale('ja');

    assert.equal(provider.locale, 'ko');
    assert.equal(webDocument.documentElement.lang, 'ko');
    assert.equal(getItem.mock.callCount(), 0);
    assert.equal(setItem.mock.callCount(), 0);
    await provider.unmount();
  });

  it('keeps a native release build on ko', async () => {
    Reflect.deleteProperty(globalThis, 'document');
    delete globals.__DEV__;
    const provider = await renderProvider('en');

    assert.equal(provider.locale, 'ko');
    assert.equal(getItem.mock.callCount(), 0);
    await provider.unmount();
  });

  it('follows the device, the stored locale and setLocale on dev web', async () => {
    useWebChannel('dev');
    const fromDevice = await renderProvider(null);
    assert.equal(fromDevice.locale, 'en');
    assert.equal(webDocument.documentElement.lang, 'en');
    await fromDevice.unmount();

    const provider = await renderProvider('ja');
    assert.equal(provider.locale, 'ja');
    assert.equal(webDocument.documentElement.lang, 'ja');

    await provider.setLocale('en');
    assert.equal(provider.locale, 'en');
    assert.equal(webDocument.documentElement.lang, 'en');
    assert.deepEqual(setItem.mock.calls.at(-1)?.arguments, ['kosmo.locale', 'en']);
    await provider.unmount();
  });
});
