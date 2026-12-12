import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { isLocale, LOCALE_SWITCHING_ENABLED, matchLocale, resolveLocale } from './locales';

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

// 브라우저 대신 최소한의 전역만 주고 인라인 스크립트를 그대로 실행해, 첫 페인트 전에 정해지는 `lang`을 돌려준다.
function runBootstrap({
  languages,
  source = bootstrapSource,
  stored,
  storageThrows = false,
}: {
  languages: string[];
  source?: string;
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
  vm.runInNewContext(source, {
    document,
    localStorage,
    navigator: { language: languages[0], languages },
  });
  return document.documentElement.lang;
}

describe('locale switching gate', () => {
  it('keeps locale-bootstrap in sync with LOCALE_SWITCHING_ENABLED', () => {
    const enabled = /const enabled = (true|false);/.exec(html)?.[1];

    assert.equal(enabled, String(LOCALE_SWITCHING_ENABLED));
  });

  it('leaves lang as ko for any browser language or stored locale while switching is off', () => {
    assert.ok(bootstrapSource.length > 0);
    assert.equal(runBootstrap({ languages: ['en-US'] }), 'ko');
    assert.equal(runBootstrap({ languages: ['ja-JP'], stored: 'en' }), 'ko');
    assert.equal(runBootstrap({ languages: ['fr-FR'], storageThrows: true }), 'ko');
  });

  // 게이트 끄기 검사가 실제로 스크립트를 실행하는지 증명한다: 켜면 같은 입력에서 lang이 바뀌어야 한다.
  it('resolves the browser language the way resolveLocale does once switching is on', () => {
    const on = bootstrapSource.replace('const enabled = false;', 'const enabled = true;');
    assert.notEqual(on, bootstrapSource);

    assert.equal(runBootstrap({ languages: ['en-US'], source: on }), 'en');
    assert.equal(runBootstrap({ languages: ['fr-FR', 'ja-JP'], source: on }), 'ja');
    assert.equal(runBootstrap({ languages: ['fr-FR'], source: on }), 'en');
    assert.equal(runBootstrap({ languages: ['en-US'], stored: 'ja', source: on }), 'ja');
    assert.equal(runBootstrap({ languages: ['ko-KR'], storageThrows: true, source: on }), 'ko');
  });
});
