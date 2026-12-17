import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  checkRange,
  extractComments,
  findNewComments,
  formatViolations,
  isCheckedPath,
  parseArguments,
  parseUnifiedDiff,
} from './check-no-new-comments.mjs';

function allLines(text) {
  return new Set(text.split('\n').map((_, index) => index + 1));
}

function added(filePath, headText, baseText = null) {
  return findNewComments({ filePath, headText, baseText, addedLines: allLines(headText) });
}

function lines(...parts) {
  return `${parts.join('\n')}\n`;
}

const FLAGGED = [
  ['a.ts', 'const a = 1; // why\n'],
  ['a.ts', '/* why */\nconst a = 1;\n'],
  ['a.ts', '/** why */\nexport function f() {}\n'],
  ['a.tsx', 'const a = <div>{/* why */}</div>;\n'],
  ['a.mjs', '// why\n'],
  ['a.cjs', 'module.exports = {}; // why\n'],
  ['a.ts', '// kosmo: why this exists\nexport {};\n'],
  ['a.sql', '-- kosmo:transaction because of why\nSELECT 1;\n'],
  ['a.json', '{\n  // why\n  "a": 1\n}\n'],
  ['a.css', 'a { color: red; /* why */ }\n'],
  ['a.sh', 'echo hi # why\n'],
  ['a.sh', '# why\necho hi\n'],
  ['Dockerfile', 'FROM node\n# why\nRUN true\n'],
  ['a.rb', 'puts 1 # why\n'],
  ['Fastfile', '# why\nlane :a do\nend\n'],
  ['a.sql', 'SELECT 1; -- why\n'],
  ['a.sql', '/* why */\nSELECT 1;\n'],
  ['a.tf', '# why\nresource "a" "b" {}\n'],
  ['a.tf', 'a = 1 // why\n'],
  ['a.toml', 'a = 1 # why\n'],
  ['a.graphql', '# why\ntype A { a: Int }\n'],
  ['a.yaml', 'a: 1 # why\n'],
  ['a.yml', '# why\na: 1\n'],
  [
    '.github/workflows/x.yml',
    'jobs:\n  a:\n    steps:\n      - run: |\n          echo hi\n          # why\n',
  ],
  [
    '.github/workflows/x.yml',
    'a:\n  - uses: actions/github-script@abc\n    with:\n      script: |\n        // why\n        const a = 1;\n',
  ],
  ['.github/workflows/x.yml', 'a:\n  - run: "echo ok # why"\n'],
  ['.github/workflows/x.yml', 'a:\n  - run: >\n      echo ok\n      # why\n      echo done\n'],
  ['apps/helm/templates/x.yaml', '{{/* why */}}\na: 1\n'],
  ['apps/helm/templates/x.yaml', 'a: 1 # why\n'],
  ['apps/helm/templates/_helpers.tpl', '{{- /* why */ -}}\n'],
  ['a.html', '<div></div><!-- why -->\n'],
  ['a.svelte', '<div></div>\n<!-- why -->\n'],
  ['a.svelte', '<script lang="ts">\n  // why\n  let a = 1;\n</script>\n'],
  ['a.svelte', '<style>\n  /* why */\n  a { color: red; }\n</style>\n'],
  ['a.xml', '<a><!-- why --></a>\n'],
  ['.gitignore', '# why\nnode_modules\n'],
  ['.github/CODEOWNERS', '# why\n* @owner\n'],
];

const NOT_FLAGGED = [
  ['a.ts', "const url = 'https://example.com/#a';\n"],
  ['a.ts', 'const color = "#fff";\nconst path = "//cdn";\n'],
  ['a.ts', 'const re = /\\/\\/ not a comment/;\nconst re2 = /[/]\\/\\//g;\n'],
  ['a.ts', 'const t = `a // b ${"c" + `// d`} # e`;\n'],
  ['a.tsx', "const a = <p>don't visit http://example.com // now</p>;\n"],
  ['a.tsx', 'const a = <a href="//cdn">it\'s /* not */ a comment</a>;\n'],
  ['a.ts', '/** @deprecated use b */\nexport const a = 1;\n'],
  ['a.ts', '// @ts-expect-error legacy typing\nconst a: number = "x";\n'],
  ['a.ts', '// @ts-ignore\nconst a: number = "x";\n'],
  ['a.ts', '// @ts-check\n'],
  ['a.ts', '// eslint-disable-next-line no-console -- reason\nconsole.log(1);\n'],
  ['a.ts', '/* eslint-disable no-console */\n'],
  ['a.ts', '// prettier-ignore\nconst a = [1,2];\n'],
  ['a.ts', '// biome-ignore lint/suspicious/noExplicitAny: x\nlet a: any;\n'],
  ['a.ts', '/// <reference types="vite/client" />\n'],
  [
    'a.ts',
    '/*\n * Copyright (c) 2026 Example\n * Licensed under the MIT License.\n */\nexport {};\n',
  ],
  ['a.ts', '// Copyright 2026 Example\n// All rights reserved.\nexport {};\n'],
  ['a.js', '/** @type {import("x").Config} */\nexport default {};\n'],
  ['a.json', '{ "url": "http://example.com//x", "c": "#fff" }\n'],
  ['a.css', 'a { background: url("//cdn/a.png"); color: #fff; }\n'],
  ['a.sh', '#!/bin/sh\necho "$#" ${x#y} "a # b" \'# c\' \\# d\n'],
  ['a.sh', 'cat <<EOF\n# data\nEOF\necho ok\n'],
  ['a.sh', '# shellcheck disable=SC2086\necho $a\n'],
  ['Dockerfile', '# syntax=docker/dockerfile:1\nFROM node\nRUN echo a # b\n'],
  ['a.rb', 'puts "#{x} # y" if /a#b/.match?(s)\nputs \'# z\'\n'],
  ['a.rb', 'x.match?(/"quoted/)\n# frozen_string_literal: true\n'],
  ['a.rb', 'text = <<~EOS\n  # heredoc body\nEOS\n'],
  ['a.rb', 'foo # nosemgrep: ruby.lang.security.dangerous-exec.dangerous-exec\n'],
  ['a.sql', 'SELECT \'--\', "a--b", $$ -- x $$;\n'],
  ['a.sql', 'SELECT 1;\n--> statement-breakpoint\nSELECT 2;\n'],
  ['a.sql', '-- kosmo:transaction off\nSELECT 1;\n'],
  ['a.tf', 'a = "x # y // z ${var.b["c#d"]}"\nb = <<-EOT\n  # body\n  EOT\n'],
  ['a.tf', '# tflint-ignore: terraform_unused_declarations\nvariable "a" {}\n'],
  ['a.toml', 'a = "x # y"\nb = \'# z\'\nc = """\n# body\n"""\n'],
  ['a.graphql', 'type A {\n  """\n  # doc\n  """\n  a: Int\n}\n'],
  ['a.yaml', 'color: \'#fff\'\nname: "a # b"\nplain: a#b\n'],
  ['a.yaml', '# yaml-language-server: $schema=https://example.com/a.json\na: 1\n'],
  [
    '.github/workflows/x.yml',
    'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@abc # v6.0.3\n',
  ],
  [
    '.github/workflows/x.yml',
    'a:\n  - run: |\n      echo "$#" "# x"\n      # shellcheck disable=SC2086\n      echo $a\n',
  ],
  [
    '.github/workflows/x.yml',
    'a:\n  - script: |\n      const title = `PR #${n} // ${t}`;\n      core.setOutput("a", title);\n',
  ],
  ['.github/workflows/x.yml', 'a:\n  - run: echo "$#" \'#x\'\n'],
  ['.env.test', 'KEY=value # not a comment\n'],
  ['.codex/skills/x/agents/openai.yaml', '# vendored\na: 1\n'],
  ['apps/helm/templates/x.yaml', 'a: {{ .Values.a | quote }}\nb: "{{ .Values.b }}#c"\n'],
  ['a.html', '<a href="#top">top</a>\n<script>const a = "//x";</script>\n'],
  ['a.svelte', '<script lang="ts">\n  const a = "// x";\n</script>\n<p>it\'s // fine</p>\n'],
  ['a.svelte', '<!-- svelte-ignore a11y_click_events_have_key_events -->\n<div></div>\n'],
  ['a.svelte', '<!-- prettier-ignore -->\n<div></div>\n'],
  ['a.md', '<!-- why -->\n# heading\n'],
  ['a.mdx', '{/* why */}\n'],
  ['pnpm-lock.yaml', '# why\na: 1\n'],
  ['apps/api/schema.graphql', '# why\ntype A { a: Int }\n'],
  ['a.png', '// binary\n'],
  ['LICENSE', '# not code\n'],
];

describe('findNewComments', () => {
  for (const [filePath, text] of FLAGGED) {
    it(`flags a new comment in ${filePath}: ${JSON.stringify(text.slice(0, 40))}`, () => {
      assert.ok(added(filePath, text).length >= 1);
    });
  }

  for (const [filePath, text] of NOT_FLAGGED) {
    it(`passes ${filePath}: ${JSON.stringify(text.slice(0, 40))}`, () => {
      assert.deepEqual(added(filePath, text), []);
    });
  }

  it('reports the 1-based line of the added comment', () => {
    const text = lines('const a = 1;', 'const b = 2;', '// why', 'const c = 3;');
    const [violation] = added('a.ts', text);
    assert.equal(violation.filePath, 'a.ts');
    assert.equal(violation.line, 3);
    assert.equal(violation.text, 'why');
  });

  it('reports a multi-line block comment at its first added line', () => {
    const text = lines('const a = 1;', '/*', ' * why', ' */');
    const [violation] = added('a.ts', text);
    assert.equal(violation.line, 2);
  });

  it('ignores comments on lines the diff did not add', () => {
    const text = lines('// existing', 'const a = 1;', 'const b = 2;');
    const result = findNewComments({
      filePath: 'a.ts',
      headText: text,
      baseText: text,
      addedLines: new Set([3]),
    });
    assert.deepEqual(result, []);
  });

  it('passes a comment that moved or was re-indented but already existed in the base', () => {
    const base = lines('function f() {', '  // existing', '  return 1;', '}');
    const head = lines(
      'function g() {',
      '  if (true) {',
      '    // existing',
      '    return 1;',
      '  }',
      '}',
    );
    const result = findNewComments({
      filePath: 'a.ts',
      headText: head,
      baseText: base,
      addedLines: allLines(head),
    });
    assert.deepEqual(result, []);
  });

  it('flags a second copy of a comment that exists only once in the base', () => {
    const base = lines('// same', 'const a = 1;');
    const head = lines('// same', 'const a = 1;', '// same', 'const b = 2;');
    const result = findNewComments({
      filePath: 'a.ts',
      headText: head,
      baseText: base,
      addedLines: new Set([3, 4]),
    });
    assert.equal(result.length, 1);
    assert.equal(result[0].line, 3);
  });

  it('flags an edited comment because the edited text is new', () => {
    const base = lines('// old reason', 'const a = 1;');
    const head = lines('// new reason', 'const a = 1;');
    const result = findNewComments({
      filePath: 'a.ts',
      headText: head,
      baseText: base,
      addedLines: new Set([1]),
    });
    assert.equal(result.length, 1);
  });

  it('flags prose that follows a directive but allows the directive', () => {
    const text = lines('// eslint-disable-next-line no-console', '// why', 'console.log(1);');
    const result = added('a.ts', text);
    assert.deepEqual(
      result.map((violation) => violation.line),
      [2],
    );
  });

  it('allows a license header only near the top of the file', () => {
    const late = lines('export {};', '', '', '', '', '', '// Copyright 2026 Example');
    assert.equal(added('a.ts', late).length, 1);
  });

  it('keeps the shebang allowed only on the first line', () => {
    assert.deepEqual(added('a.sh', '#!/usr/bin/env bash\necho a\n'), []);
    assert.equal(added('a.sh', 'echo a\n#!/usr/bin/env bash\n').length, 1);
  });
});

describe('extractComments', () => {
  it('returns null for documents and generated files', () => {
    assert.equal(extractComments('docs/a.md', '<!-- a -->'), null);
    assert.equal(extractComments('pnpm-lock.yaml', '# a'), null);
    assert.equal(isCheckedPath('apps/app/src/__generated__/a.ts'), false);
    assert.equal(isCheckedPath('apps/app/src/a.ts'), true);
  });

  it('maps svelte script and style comments to file line numbers', () => {
    const text = lines(
      '<div></div>',
      '<script>',
      '  let a = 1;',
      '  // one',
      '</script>',
      '<style>',
      '  /* two */',
      '</style>',
    );
    const comments = extractComments('a.svelte', text);
    assert.deepEqual(
      comments.map((comment) => [comment.start, comment.body]),
      [
        [4, 'one'],
        [7, 'two'],
      ],
    );
  });

  it('maps comments inside a workflow run block to file line numbers', () => {
    const text = lines(
      'jobs:',
      '  a:',
      '    steps:',
      '      - run: |',
      '          echo hi',
      '          # why',
    );
    const comments = extractComments('.github/workflows/x.yml', text);
    assert.deepEqual(
      comments.map((comment) => comment.start),
      [6],
    );
  });
});

describe('parseUnifiedDiff', () => {
  it('collects added line numbers and rename sources', () => {
    const diff = [
      'diff --git a/old.ts b/new.ts',
      'similarity index 80%',
      'rename from old.ts',
      'rename to new.ts',
      '--- a/old.ts',
      '+++ b/new.ts',
      '@@ -3,0 +4,2 @@',
      '+a',
      '+b',
      '@@ -10 +12 @@',
      '-c',
      '+d',
      '@@ -20,2 +22,0 @@',
      '-e',
      '++ not a header',
      '+++ b/also-not-a-header.ts',
      'diff --git a/gone.ts b/gone.ts',
      '--- a/gone.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-x',
      '',
    ].join('\n');
    const files = parseUnifiedDiff(diff);
    assert.deepEqual([...files.keys()], ['new.ts']);
    assert.equal(files.get('new.ts').oldPath, 'old.ts');
    assert.deepEqual([...files.get('new.ts').added], [4, 5, 12]);
  });
});

describe('parseArguments', () => {
  it('reads base and head from flags, then environment, then defaults', () => {
    assert.deepEqual(parseArguments(['--base', 'origin/dev', '--head', 'abc'], {}), {
      base: 'origin/dev',
      head: 'abc',
    });
    assert.deepEqual(parseArguments([], { COMMENT_CHECK_BASE: 'sha1' }), {
      base: 'sha1',
      head: 'HEAD',
    });
    assert.deepEqual(parseArguments([], {}), { base: 'origin/main', head: 'HEAD' });
    assert.throws(() => parseArguments(['--nope', 'x'], {}), /Usage/);
  });
});

describe('checkRange', () => {
  function git(directory, ...args) {
    return execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8' });
  }

  function commit(directory, files, message) {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
      writeFileSync(path.join(directory, name), content);
    }
    git(directory, 'add', '-A');
    git(directory, 'commit', '--quiet', '-m', message);
  }

  function inRepository(run) {
    const directory = mkdtempSync(path.join(tmpdir(), 'no-new-comments-'));
    const original = process.cwd();
    try {
      git(directory, 'init', '--quiet', '--initial-branch=main');
      git(directory, 'config', 'user.email', 'test@example.com');
      git(directory, 'config', 'user.name', 'Test');
      git(directory, 'config', 'commit.gpgsign', 'false');
      process.chdir(directory);
      run(directory);
    } finally {
      process.chdir(original);
      rmSync(directory, { recursive: true, force: true });
    }
  }

  it('fails a PR that adds a comment and prints file:line with the guidance', () => {
    inRepository((directory) => {
      commit(directory, { 'src/a.ts': '// existing\nexport const a = 1;\n' }, 'base');
      git(directory, 'switch', '--quiet', '-c', 'feature');
      commit(
        directory,
        { 'src/a.ts': '// existing\nexport const a = 1;\n// why\nexport const b = 2;\n' },
        'add',
      );
      const violations = checkRange({ base: 'main', head: 'HEAD' });
      assert.deepEqual(
        violations.map((violation) => `${violation.filePath}:${violation.line}`),
        ['src/a.ts:3'],
      );
      const message = formatViolations(violations);
      assert.match(message, /src\/a\.ts:3/);
      assert.match(message, /주석 대신 이유는 PR 본문에 적는다/);
    });
  });

  it('passes directives, strings, existing comments, deletions and documents', () => {
    inRepository((directory) => {
      commit(
        directory,
        { 'src/a.ts': '// existing\nexport const a = 1;\n// removed later\n', 'docs/a.md': 'a\n' },
        'base',
      );
      git(directory, 'switch', '--quiet', '-c', 'feature');
      commit(
        directory,
        {
          'src/a.ts':
            '// existing\nexport const a = 1;\nexport const url = "https://example.com/#x"; // @ts-ignore\n',
          'src/b.sh': '#!/bin/sh\necho "$#"\n',
          'docs/a.md': '<!-- note -->\nchanged\n',
        },
        'change',
      );
      assert.deepEqual(checkRange({ base: 'main', head: 'HEAD' }), []);
    });
  });

  it('passes a comment that moved to another file in the same PR but not a copy of it', () => {
    inRepository((directory) => {
      commit(
        directory,
        { 'src/a.ts': '// why it works\nexport const a = 1;\n', 'src/b.ts': 'export {};\n' },
        'base',
      );
      git(directory, 'switch', '--quiet', '-c', 'feature');
      commit(
        directory,
        { 'src/a.ts': 'export {};\n', 'src/b.ts': '// why it works\nexport const a = 1;\n' },
        'move',
      );
      assert.deepEqual(checkRange({ base: 'main', head: 'HEAD' }), []);
      commit(directory, { 'src/c.ts': '// why it works\nexport const c = 1;\n' }, 'copy');
      assert.equal(checkRange({ base: 'main', head: 'HEAD' }).length, 1);
    });
  });

  it('follows renames so an unchanged comment in a moved file passes', () => {
    inRepository((directory) => {
      commit(directory, { 'src/a.ts': '// existing\nexport const a = 1;\n' }, 'base');
      git(directory, 'switch', '--quiet', '-c', 'feature');
      git(directory, 'mv', 'src/a.ts', 'src/b.ts');
      commit(
        directory,
        { 'src/b.ts': '// existing\nexport const a = 1;\nexport const c = 3;\n' },
        'rename',
      );
      assert.deepEqual(checkRange({ base: 'main', head: 'HEAD' }), []);
    });
  });

  it('diffs against the merge base so changes that landed on the base do not count', () => {
    inRepository((directory) => {
      commit(directory, { 'src/a.ts': 'export const a = 1;\n' }, 'base');
      git(directory, 'switch', '--quiet', '-c', 'feature');
      commit(directory, { 'src/b.ts': 'export const b = 1;\n' }, 'feature work');
      git(directory, 'switch', '--quiet', 'main');
      commit(directory, { 'src/c.ts': '// landed on main\nexport const c = 1;\n' }, 'main work');
      git(directory, 'switch', '--quiet', 'feature');
      assert.deepEqual(checkRange({ base: 'main', head: 'HEAD' }), []);
    });
  });
});
