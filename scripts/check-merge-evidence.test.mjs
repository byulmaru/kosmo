import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { evaluateMergeEvidence, requiredEvidence, WAIVED_LABEL } from './check-merge-evidence.mjs';

const HEAD = 'a'.repeat(40);
const OLD_HEAD = 'b'.repeat(40);
const SCRIPT = fileURLToPath(new URL('./check-merge-evidence.mjs', import.meta.url));
const FENCE = '```';

function evidenceBody({
  head = HEAD,
  interrogate = '- 결과: 검증된 발견 2건, 보고서: https://example.com/report',
  statechart = [
    'stateDiagram-v2',
    '  [*] --> Idle',
    '  Idle --> Loading: fetch',
    '  Loading --> [*]',
  ],
  screenshots = '- ![dev-ko](https://github.com/user-attachments/assets/1)',
} = {}) {
  return [
    `<!-- kosmo-merge-evidence v1 head=${head} -->`,
    '## interrogate',
    interrogate,
    '## statechart',
    `${FENCE}mermaid`,
    ...statechart,
    FENCE,
    '## screenshots',
    screenshots,
  ].join('\n');
}

function evaluate({ body = evidenceBody(), files = ['apps/app/src/app/index.tsx'], ...rest } = {}) {
  return evaluateMergeEvidence({
    headSha: HEAD,
    comments: [{ body, authorAssociation: 'OWNER', url: 'https://github.com/o/r/pull/1#c1' }],
    files,
    labels: [],
    authorType: 'User',
    authorLogin: 'author',
    ...rest,
  });
}

describe('requiredEvidence', () => {
  it('requires screenshots only for UI files', () => {
    assert.equal(
      requiredEvidence({ files: ['apps/app/src/a.tsx'], labels: [] }).uiFile,
      'apps/app/src/a.tsx',
    );
    assert.equal(
      requiredEvidence({ files: ['apps/admin/src/routes/+page.svelte'], labels: [] }).uiFile,
      'apps/admin/src/routes/+page.svelte',
    );
    for (const file of [
      'apps/web/src/server/app.ts',
      'apps/api/src/index.ts',
      'apps/app/src/a.test.tsx',
      'apps/app/src/relay/__generated__/q.graphql.ts',
      'apps/admin/src/hooks.server.ts',
      'apps/admin/src/routes/api/+server.ts',
    ]) {
      assert.equal(requiredEvidence({ files: [file], labels: [] }).uiFile, null, file);
    }
  });

  it('counts the old path of a renamed UI file', () => {
    assert.equal(
      requiredEvidence({ files: ['packages/core/src/x.ts', 'apps/app/src/x.tsx'], labels: [] })
        .uiFile,
      'apps/app/src/x.tsx',
    );
  });
});

describe('evaluateMergeEvidence', () => {
  it('accepts complete evidence for the current head', async () => {
    const result = await evaluate();
    assert.deepEqual(result.errors, []);
    assert.equal(result.ok, true);
    assert.equal(result.evidenceUrl, 'https://github.com/o/r/pull/1#c1');
  });

  it('rejects a PR without an evidence comment', async () => {
    const result = await evaluate({ body: 'LGTM' });
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /증거 코멘트가 없습니다/);
  });

  it('rejects evidence bound to an older head', async () => {
    const result = await evaluate({ body: evidenceBody({ head: OLD_HEAD }) });
    assert.equal(result.ok, false);
    assert.match(result.errors[0], new RegExp(`${OLD_HEAD}에 묶여`));
  });

  it('ignores evidence from users without repository access', async () => {
    const result = await evaluate({
      comments: [{ body: evidenceBody(), author: 'stranger', authorAssociation: 'NONE' }],
    });
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /저장소 권한자/);
  });

  it("accepts the PR author's own evidence when the association hides membership", async () => {
    const result = await evaluate({
      comments: [{ body: evidenceBody(), author: 'author', authorAssociation: 'CONTRIBUTOR' }],
    });
    assert.equal(result.ok, true);
  });

  it('uses the newest trusted comment for the current head', async () => {
    const result = await evaluate({
      comments: [
        { body: evidenceBody({ interrogate: '' }), authorAssociation: 'MEMBER' },
        { body: evidenceBody({ head: OLD_HEAD }), authorAssociation: 'MEMBER' },
        { body: evidenceBody(), authorAssociation: 'COLLABORATOR', url: 'newest' },
      ],
    });
    assert.equal(result.ok, true);
    assert.equal(result.evidenceUrl, 'newest');
  });

  it('rejects a missing interrogate result', async () => {
    const result = await evaluate({ body: evidenceBody({ interrogate: '<!-- 결과 -->' }) });
    assert.deepEqual(result.errors, ['`## interrogate` 섹션에 결과가 없습니다.']);
  });

  it('rejects broken stateDiagram-v2 syntax', async () => {
    const result = await evaluate({
      body: evidenceBody({
        statechart: ['stateDiagram-v2', '  [*] --> Idle', '  Idle --> : fetch'],
      }),
    });
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /statechart 1번째 mermaid 블록: .*Parse error/);
  });

  it('rejects diagrams that are not stateDiagram-v2', async () => {
    for (const statechart of [
      ['stateDiagram', '  [*] --> A'],
      ['flowchart TD', '  A --> B'],
    ]) {
      const result = await evaluate({ body: evidenceBody({ statechart }) });
      assert.match(result.errors[0], /stateDiagram-v2/, statechart[0]);
    }
  });

  it('accepts front matter and directives before the declaration', async () => {
    const result = await evaluate({
      body: evidenceBody({
        statechart: [
          '---',
          'title: 로그인',
          '---',
          '%%{init: {"theme": "neutral"}}%%',
          'stateDiagram-v2',
          '  [*] --> A',
        ],
      }),
    });
    assert.deepEqual(result.errors, []);
  });

  it('does not treat a heading inside a fence as a section', async () => {
    const body = evidenceBody()
      .replace(/\n## screenshots[\s\S]*$/, '')
      .replace(
        '## interrogate\n',
        [
          '## interrogate',
          '~~~text',
          '## screenshots',
          '![x](https://example.com/x.png)',
          '~~~',
          '',
        ].join('\n'),
      );
    const result = await evaluate({ body });
    assert.equal(result.ok, false);
    assert.match(result.errors.at(-1), /screenshots/);
  });

  it('rejects an unclosed mermaid fence', async () => {
    const body = evidenceBody().replace(/\n```\n## screenshots/, '\n## screenshots');
    const result = await evaluate({ body, files: ['packages/core/src/a.ts'] });
    assert.deepEqual(result.errors, ['`## statechart` 섹션에 닫힌 ```mermaid 블록이 없습니다.']);
  });

  it('ignores a mermaid block quoted inside another code fence', async () => {
    const body = evidenceBody()
      .replace(`${FENCE}mermaid`, `${FENCE}\`markdown\n${FENCE}mermaid`)
      .replace(/\n```\n## screenshots/, `\n${FENCE}\n${FENCE}\`\n## screenshots`);
    const result = await evaluate({ body, files: ['packages/core/src/a.ts'] });
    assert.deepEqual(result.errors, ['`## statechart` 섹션에 닫힌 ```mermaid 블록이 없습니다.']);
  });

  it('rejects a UI change without screenshots', async () => {
    const result = await evaluate({ body: evidenceBody({ screenshots: '해당 없음' }) });
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /apps\/app\/src\/app\/index.tsx/);
  });

  it('ignores image syntax quoted in code', async () => {
    for (const screenshots of [
      `${FENCE}markdown\n![x](https://example.com/x.png)\n${FENCE}`,
      '`![x](https://example.com/x.png)`',
    ]) {
      const result = await evaluate({ body: evidenceBody({ screenshots }) });
      assert.match(result.errors[0], /screenshots/, screenshots);
    }
  });

  it('accepts an HTML img tag as a screenshot', async () => {
    const result = await evaluate({
      body: evidenceBody({
        screenshots:
          '<img width="300" alt="dev" src="https://github.com/user-attachments/assets/2" />',
      }),
    });
    assert.deepEqual(result.errors, []);
  });

  it('does not require screenshots when no UI file changed', async () => {
    const result = await evaluate({
      body: evidenceBody({ screenshots: '해당 없음' }),
      files: ['packages/core/src/a.ts', 'apps/web/src/server/app.ts'],
    });
    assert.equal(result.ok, true);
  });

  it('exempts docs-only PRs, the waiver label, and bot authors', async () => {
    const cases = [
      [{ files: ['docs/design/a.md', 'memory/x.md', 'AGENTS.md'] }, '문서만 바뀐 PR'],
      [{ labels: [WAIVED_LABEL] }, `${WAIVED_LABEL} 라벨`],
      [{ authorType: 'Bot' }, 'bot이 연 PR'],
    ];
    for (const [overrides, exempt] of cases) {
      const result = await evaluate({ body: 'no evidence', ...overrides });
      assert.equal(result.ok, true, exempt);
      assert.equal(result.exempt, exempt);
    }
  });
});

describe('command line', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'merge-evidence-'));
  after(() => rmSync(directory, { recursive: true, force: true }));

  const fakeGh = path.join(directory, 'gh');
  writeFileSync(
    fakeGh,
    [
      '#!/usr/bin/env node',
      "const route = process.argv.find((arg) => arg.startsWith('repos/'));",
      "if (process.env.FAKE_GH_FAIL) { console.error('HTTP 502'); process.exit(1); }",
      "if (route.endsWith('/files?per_page=100')) console.log(process.env.FAKE_FILE ?? JSON.stringify({ filename: 'apps/app/src/a.tsx' }));",
      "else if (route.includes('/comments')) console.log(JSON.stringify({ body: process.env.FAKE_BODY, authorAssociation: 'OWNER', url: 'u' }));",
      `else console.log(JSON.stringify({ headSha: '${HEAD}', authorType: 'User', labels: [] }));`,
    ].join('\n'),
  );
  chmodSync(fakeGh, 0o755);

  async function run(args, env = {}) {
    try {
      const { stdout } = await promisify(execFile)(process.execPath, [SCRIPT, ...args], {
        env: { ...process.env, PATH: `${directory}${path.delimiter}${process.env.PATH}`, ...env },
      });
      return { code: 0, stdout };
    } catch (error) {
      return { code: error.code, stdout: error.stdout, stderr: error.stderr };
    }
  }

  it('prints JSON and exits 0 for complete evidence', async () => {
    const { code, stdout } = await run(['--repo', 'o/r', '--pr', '1', '--json'], {
      FAKE_BODY: evidenceBody(),
    });
    assert.equal(code, 0);
    assert.equal(JSON.parse(stdout).ok, true);
  });

  it('exits 1 with a report when evidence is missing', async () => {
    const { code, stdout } = await run(['--repo', 'o/r', '--pr', '1'], { FAKE_BODY: 'hi' });
    assert.equal(code, 1);
    assert.match(stdout, /결과: 실패/);
  });

  it('treats the old path of a renamed file as changed', async () => {
    const { code, stdout } = await run(['--repo', 'o/r', '--pr', '1', '--json'], {
      FAKE_BODY: evidenceBody({ screenshots: '해당 없음' }),
      FAKE_FILE: JSON.stringify({
        filename: 'packages/core/src/x.tsx',
        previous_filename: 'apps/app/src/x.tsx',
      }),
    });
    assert.equal(code, 1);
    assert.match(JSON.parse(stdout).errors[0], /apps\/app\/src\/x.tsx/);
  });

  it('checks the head given by --head instead of the current head', async () => {
    const { code, stdout } = await run(
      ['--repo', 'o/r', '--pr', '1', '--head', OLD_HEAD, '--json'],
      {
        FAKE_BODY: evidenceBody(),
      },
    );
    assert.equal(code, 1);
    assert.equal(JSON.parse(stdout).headSha, OLD_HEAD);
  });

  it('exits 2 when GitHub cannot be read or arguments are invalid', async () => {
    assert.equal((await run(['--repo', 'o/r', '--pr', '1'], { FAKE_GH_FAIL: '1' })).code, 2);
    assert.equal((await run(['--repo', 'o/r', '--pr', 'x'])).code, 2);
  });
});
