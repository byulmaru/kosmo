import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  checkDecisionRecords,
  checkDomainObjectStructure,
  checkDomainPermissions,
  checkDomainTerms,
  checkForbiddenTokens,
  checkMarkdownLinks,
  checkProductionReleaseTrigger,
  headingAnchors,
} from './check-docs.mjs';

function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmo-check-docs-'));
  for (const [relative, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    fs.writeFileSync(path.join(root, relative), content);
  }
  return root;
}

const objectDoc = (body) => `# Post

## 관계

| 관계 | 방향 | cardinality |
| --- | --- | --- |

## 행동

| 행동 | 조건 |
| --- | --- |
| Post 작성 | \`Profile.Owner\` |

## 권한

| 권한 | 의미 |
| --- | --- |
| \`Profile.Owner\` | Profile을 소유한다 |
${body}`;

test('anchors follow GitHub heading slugs, including repeated headings', () => {
  const anchors = headingAnchors(
    '# Profile 차단·해제 — 2026-09-09 결정\n## [Link](x.md) Heading ##\n## Same\n## Same\n```sh\n# not a heading\n```\n',
  );
  assert.deepEqual(
    [...anchors],
    ['profile-차단해제--2026-09-09-결정', 'link-heading', 'same', 'same-1'],
  );
});

test('accepts existing relative links and anchors', () => {
  const root = fixture({
    'docs/a.md': '# A\n\n[b](./b.md#second-part), [self](#a), [web](https://example.com)\n',
    'docs/b.md': '# B\n\n## Second part\n',
    'memory/c.md': '[a](../docs/a.md)\n',
    'AGENTS.md': '[c](memory/c.md)\n',
  });
  assert.deepEqual(checkMarkdownLinks(root), []);
});

test('rejects missing targets and anchors but skips fenced code', () => {
  const root = fixture({
    'docs/a.md':
      '# A\n\n[gone](./gone.md)\n[bad anchor](#nope)\n```md\n[example](./example.md)\n```\n[wrapped\nlink text](./wrapped.md)\n',
  });
  assert.deepEqual(checkMarkdownLinks(root), [
    'docs/a.md:3: ./gone.md (missing target)',
    'docs/a.md:4: #nope (missing anchor)',
    'docs/a.md:9: ./wrapped.md (missing target)',
  ]);
});

test('accepts object permissions that are defined and fact-named', () => {
  const root = fixture({ 'docs/domain/objects/post.md': objectDoc('') });
  assert.deepEqual(checkDomainPermissions(root), []);
  assert.deepEqual(checkDomainObjectStructure(root), []);
});

test('rejects undefined and capability-named permissions', () => {
  const root = fixture({
    'docs/domain/objects/post.md': objectDoc('\n`Post.Author`와 `Post.Visible`을 참조한다.\n'),
  });
  const errors = checkDomainPermissions(root);
  assert.equal(errors.length, 3);
  assert.match(errors[0], /Post\.Visible names a capability/);
  assert.match(errors[1], /^Post\.Author is referenced but not defined/);
  assert.match(errors[2], /^Post\.Visible is referenced but not defined/);
});

test('rejects legacy sections, placeholders, relationship columns and lookup actions', () => {
  const root = fixture({
    'docs/domain/objects/post.md': `# Post

## 관계

| 관계 | 대상 |
| --- | --- |

## 행동

| 행동 | 조건 |
| --- | --- |
| Post 조회 | 없음 |

## 불변 조건

타입은 미정이다.
`,
  });
  assert.equal(checkDomainObjectStructure(root).length, 5);
});

test('rejects context terms and removed paths outside records and the exempt ADR', () => {
  const root = fixture({
    'docs/domain/objects/post.md': 'Post bounded context를 둔다.\n',
    'docs/domain/records/old.md': 'contexts/post.md 이력\n',
    'docs/domain/decisions/0024-application-policy-and-runtime-db-boundary.md':
      'DataLoader context를 사용한다.\n',
  });
  assert.deepEqual(checkDomainTerms(root), [
    'docs/domain/objects/post.md:1: the domain has no context boundary; name the object or policy instead',
  ]);

  const removed = fixture({ 'docs/domain/objects/post.md': 'docs/features/post.md를 본다.\n' });
  assert.deepEqual(checkDomainTerms(removed), [
    'docs/domain/objects/post.md:1: points to a removed domain document path',
  ]);
});

test('requires ADR status and date sections', () => {
  const root = fixture({
    'docs/domain/decisions/0001-ok.md':
      '# ADR 0001: OK\n\n## 상태\n\nAccepted\n\n## 날짜\n\n2026-01-01\n',
    'docs/domain/decisions/0002-missing.md': '# ADR 0002: Missing\n\n## 상태\n\nAccepted\n',
  });
  assert.deepEqual(checkDecisionRecords(root), [
    'docs/domain/decisions/0002-missing.md: an ADR needs a "## 날짜" section',
  ]);
});

test('production release accepts only a workflow_dispatch trigger', () => {
  const workflow = (on) => ({
    '.github/workflows/production-release.yml': `name: Release\n${on}\njobs: {}\n`,
  });
  assert.deepEqual(
    checkProductionReleaseTrigger(fixture(workflow('on:\n  workflow_dispatch:'))),
    [],
  );
  assert.deepEqual(checkProductionReleaseTrigger(fixture(workflow('on: workflow_dispatch'))), []);
  assert.equal(
    checkProductionReleaseTrigger(fixture(workflow('on:\n  workflow_dispatch:\n  push:'))).length,
    1,
  );
  assert.equal(checkProductionReleaseTrigger(fixture(workflow('on: [push]'))).length, 1);
});

test('rejects the fingerprint override outside Markdown and OpenSpec', () => {
  const token = ['EXPO', 'UPDATES', 'FINGERPRINT', 'OVERRIDE'].join('_');
  const root = fixture({
    'docs/expo.md': `Do not use ${token}.\n`,
    'openspec/changes/x/design.md': `${token}\n`,
    'openspec/changes/x/notes.txt': `${token}\n`,
    '.github/workflows/ota.yml': 'env:\n  CHANNEL: production\n',
  });
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  assert.deepEqual(checkForbiddenTokens(root), []);

  fs.writeFileSync(path.join(root, '.github/workflows/ota.yml'), `env:\n  ${token}: '1'\n`);
  const errors = checkForbiddenTokens(root);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^\.github\/workflows\/ota\.yml:2:/);
});
