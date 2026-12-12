import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { IntlMessageFormat } from 'intl-messageformat';
import { createI18n } from './createI18n';
import { i18n } from './index';
import { SUPPORTED_LOCALES } from './locales';
import { resources } from './resources';
import type { Locale } from './locales';

type Translate = (key: string, options?: Record<string, unknown>) => string;

// 테스트용 namespace는 타입 리소스에 없으므로 넓은 시그니처로 바꿔 쓴다.
const fixedT = (instance: ReturnType<typeof createI18n>, locale: Locale, namespace: string) =>
  (instance.getFixedT as unknown as (lng: string, ns: string) => Translate)(locale, namespace);

const translate = (locale: Locale, namespace: string, bundle: Record<string, string>) => {
  const instance = createI18n(locale);
  instance.addResourceBundle(locale, namespace, bundle);
  return fixedT(instance, locale, namespace);
};

type MessageNode = {
  type: number;
  value?: string;
  options?: Record<string, { value: MessageNode[] }>;
  children?: MessageNode[];
};

// intl-messageformat의 AST에서 변수 이름만 모은다. 6은 plural, 5는 select다.
const placeholderNames = (nodes: MessageNode[], names = new Set<string>()) => {
  for (const node of nodes) {
    if (node.type !== 0 && node.type !== 7 && node.value) {
      names.add(node.value);
    }
    for (const option of Object.values(node.options ?? {})) {
      placeholderNames(option.value, names);
    }
    placeholderNames(node.children ?? [], names);
  }
  return names;
};

const flatten = (value: unknown, prefix = ''): Record<string, string> =>
  typeof value === 'string'
    ? { [prefix]: value }
    : Object.entries(value as Record<string, unknown>).reduce<Record<string, string>>(
        (all, [key, child]) =>
          Object.assign(all, flatten(child, prefix ? `${prefix}.${key}` : key)),
        {},
      );

describe('i18n instance', () => {
  it('starts in the source locale so existing Korean assertions hold', () => {
    assert.equal(i18n.language, 'ko');
    assert.equal(i18n.t('locale.name.ko'), '한국어');
  });

  it('formats ICU plurals per locale', () => {
    const message = '{count, plural, one {# item} other {# items}}';
    const en = translate('en', 'probe', { items: message });

    assert.equal(en('items', { count: 1 }), '1 item');
    assert.equal(en('items', { count: 3 }), '3 items');
    assert.equal(
      translate('ko', 'probe', { items: '{count, plural, other {#개}}' })('items', { count: 3 }),
      '3개',
    );
  });

  it('formats ICU select and argument values', () => {
    const t = translate('ko', 'probe', {
      greeting: '{hasBatchim, select, true {{name}이} other {{name}가}} 왔어요.',
    });

    assert.equal(t('greeting', { hasBatchim: 'true', name: '민준' }), '민준이 왔어요.');
    assert.equal(t('greeting', { hasBatchim: 'false', name: '서아' }), '서아가 왔어요.');
  });

  it('does not HTML-escape interpolated values', () => {
    const t = translate('en', 'probe', { who: 'Hi {name}' });

    assert.equal(t('who', { name: 'A&B <c>' }), 'Hi A&B <c>');
  });

  it('falls back requested -> en -> ko for keys missing in the requested locale', () => {
    const ja = createI18n('ja');
    ja.addResourceBundle('en', 'probe', { onlyEn: 'english' });
    ja.addResourceBundle('ko', 'probe', { onlyEn: '한국어', onlyKo: '한국어만' });
    const t = fixedT(ja, 'ja', 'probe');

    assert.equal(t('onlyEn'), 'english');
    assert.equal(t('onlyKo'), '한국어만');
  });
});

describe('locale resources', () => {
  for (const locale of SUPPORTED_LOCALES) {
    if (locale === 'ko') {
      continue;
    }

    it(`${locale} has exactly the ko keys and the same placeholders`, () => {
      const source = flatten(resources.ko);
      const target = flatten(resources[locale]);
      assert.deepEqual(Object.keys(target).sort(), Object.keys(source).sort());

      const names = (message: string) =>
        [
          ...placeholderNames(new IntlMessageFormat(message, 'en').getAst() as MessageNode[]),
        ].sort();
      for (const [key, message] of Object.entries(source)) {
        assert.deepEqual(names(target[key] as string), names(message), `${locale}:${key}`);
      }
    });
  }
});
