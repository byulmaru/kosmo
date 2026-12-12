import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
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

describe('locale switching gate', () => {
  it('keeps locale-bootstrap in sync with LOCALE_SWITCHING_ENABLED', () => {
    const html = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
    const enabled = /const enabled = (true|false);/.exec(html)?.[1];

    assert.equal(enabled, String(LOCALE_SWITCHING_ENABLED));
  });
});
