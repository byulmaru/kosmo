import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  brokenLinkKey,
  extractMarkdownLinks,
  findBrokenLinks,
  isExcludedDocument,
  localLinkPath,
  parseBaseline,
  splitByBaseline,
} from './check-md-links.mjs';

function existingSet(...paths) {
  const known = new Set(paths);
  return (repositoryPath) => known.has(repositoryPath);
}

describe('extractMarkdownLinks', () => {
  it('extracts inline links and images with line numbers and optional titles', () => {
    const markdown = [
      '# Title',
      'See [guide](./guide.md) and ![diagram](img/a.png "Diagram").',
      "[titled](docs/b.md 'x')",
    ].join('\n');
    assert.deepEqual(extractMarkdownLinks(markdown), [
      { line: 2, target: './guide.md' },
      { line: 2, target: 'img/a.png' },
      { line: 3, target: 'docs/b.md' },
    ]);
  });

  it('skips links inside backtick fenced code blocks', () => {
    const markdown = ['```md', '[in fence](missing.md)', '```', '[after](real.md)'].join('\n');
    assert.deepEqual(extractMarkdownLinks(markdown), [{ line: 4, target: 'real.md' }]);
  });

  it('skips links inside tilde fences and keeps a longer fence open until a matching close', () => {
    const markdown = [
      '~~~',
      '````',
      '[inner](missing-a.md)',
      '```',
      '[still fenced](missing-b.md)',
      '~~~',
      '[outside](real.md)',
    ].join('\n');
    assert.deepEqual(extractMarkdownLinks(markdown), [{ line: 7, target: 'real.md' }]);
  });

  it('ignores link-looking text inside inline code spans', () => {
    assert.deepEqual(extractMarkdownLinks('Use `[x](nope.md)` syntax, not [x](yes.md)'), [
      { line: 1, target: 'yes.md' },
    ]);
  });
});

describe('localLinkPath', () => {
  it('strips the anchor and query from local links', () => {
    assert.equal(localLinkPath('docs/a.md#section'), 'docs/a.md');
    assert.equal(localLinkPath('docs/a.md?plain=1#x'), 'docs/a.md');
  });

  it('decodes percent-encoded paths', () => {
    assert.equal(localLinkPath('docs/my%20file.md'), 'docs/my file.md');
  });

  it('keeps malformed percent-encoding as written', () => {
    assert.equal(localLinkPath('docs/100%.md'), 'docs/100%.md');
  });

  it('returns null for external, anchor-only and empty targets', () => {
    assert.equal(localLinkPath('https://example.com/a.md'), null);
    assert.equal(localLinkPath('http://example.com'), null);
    assert.equal(localLinkPath('mailto:a@example.com'), null);
    assert.equal(localLinkPath('//cdn.example.com/a.md'), null);
    assert.equal(localLinkPath('#only-anchor'), null);
    assert.equal(localLinkPath('?only=query'), null);
    assert.equal(localLinkPath(''), null);
  });
});

describe('findBrokenLinks', () => {
  it('resolves relative links from the document directory and reports missing targets', () => {
    const documents = [
      {
        path: 'notes/guide/a.md',
        markdown: '[ok](../shared.md)\n[missing](./gone.md)\n[anchor ok](../shared.md#intro)',
      },
    ];
    assert.deepEqual(findBrokenLinks(documents, existingSet('notes/shared.md')), [
      { file: 'notes/guide/a.md', line: 2, target: './gone.md' },
    ]);
  });

  it('checks the anchor-stripped path, not the anchor', () => {
    const documents = [{ path: 'README.md', markdown: '[x](notes/a.md#missing-anchor)' }];
    assert.deepEqual(findBrokenLinks(documents, existingSet('notes/a.md')), []);
    assert.equal(findBrokenLinks(documents, existingSet()).length, 1);
  });

  it('resolves leading-slash links from the repository root', () => {
    const documents = [{ path: 'notes/a/b.md', markdown: '[root](/notes/c.md)' }];
    assert.deepEqual(findBrokenLinks(documents, existingSet('notes/c.md')), []);
  });

  it('skips external links and code-fenced links', () => {
    const documents = [
      {
        path: 'a.md',
        markdown: '[web](https://example.com/x.md)\n```\n[fenced](nope.md)\n```\n[local](#top)',
      },
    ];
    assert.deepEqual(findBrokenLinks(documents, existingSet()), []);
  });

  it('skips archived OpenSpec documents', () => {
    assert.equal(isExcludedDocument('openspec/changes/archive/2026-01-01-x/proposal.md'), true);
    assert.equal(isExcludedDocument('openspec/changes/active/proposal.md'), false);
    const documents = [
      { path: 'openspec/changes/archive/2026-01-01-x/proposal.md', markdown: '[gone](missing.md)' },
    ];
    assert.deepEqual(findBrokenLinks(documents, existingSet()), []);
  });
});

describe('baseline handling', () => {
  it('parses a baseline array and rejects malformed content', () => {
    assert.deepEqual(parseBaseline('[{"file":"a.md","target":"b.md"}]'), [
      { file: 'a.md', target: 'b.md' },
    ]);
    assert.throws(() => parseBaseline('{"file":"a.md"}'), /Baseline must be/);
    assert.throws(() => parseBaseline('[{"file":"a.md"}]'), /Baseline must be/);
  });

  it('separates new broken links from baseline entries and reports fixed ones', () => {
    const broken = [
      { file: 'a.md', line: 3, target: 'known.md' },
      { file: 'b.md', line: 1, target: 'new.md' },
    ];
    const baseline = [
      { file: 'a.md', target: 'known.md' },
      { file: 'c.md', target: 'fixed.md' },
    ];
    const { newBroken, fixed } = splitByBaseline(broken, baseline);
    assert.deepEqual(newBroken, [{ file: 'b.md', line: 1, target: 'new.md' }]);
    assert.deepEqual(fixed, [{ file: 'c.md', target: 'fixed.md' }]);
  });

  it('matches baseline entries regardless of line number', () => {
    const broken = [{ file: 'a.md', line: 99, target: 'known.md' }];
    const { newBroken } = splitByBaseline(broken, [{ file: 'a.md', target: 'known.md' }]);
    assert.deepEqual(newBroken, []);
    assert.equal(brokenLinkKey(broken[0]), 'a.md\tknown.md');
  });
});
