import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  checkRange,
  extractComments,
  findNewComments,
  formatViolations,
  isCheckedPath,
  parseAddedLines,
  parseArguments,
  parseNameStatus,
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
  ['a.ts', '/** @deprecated */\nexport const a = 1;\n'],
  ['a.ts', '// @ts-expect-error\nconst a: number = "x";\n'],
  ['a.ts', '// @ts-ignore\nconst a: number = "x";\n'],
  ['a.ts', '// @ts-check\n'],
  ['a.ts', '// eslint-disable-next-line no-console\nconsole.log(1);\n'],
  ['a.ts', '/* eslint-disable no-console */\n'],
  ['a.ts', '// prettier-ignore\nconst a = [1,2];\n'],
  ['a.ts', '// biome-ignore lint/suspicious/noExplicitAny\nlet a: any;\n'],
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
  ['Dockerfile', '# syntax=docker/dockerfile:1\nFROM node\nRUN echo "a # b"\n'],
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
    'a:\n  - uses: actions/github-script@abc\n    with:\n      script: |\n        const title = `PR #${n} // ${t}`;\n        core.setOutput("a", title);\n',
  ],
  ['.github/workflows/x.yml', 'a:\n  - run: echo "$#" \'#x\'\n'],
  ['.env.test', 'KEY=value # not a comment\n'],
  ['apps/helm/templates/x.yaml', 'a: {{ .Values.a | quote }}\nb: "{{ .Values.b }}#c"\n'],
  ['a.html', '<a href="#top">top</a>\n<script>const a = "//x";</script>\n'],
  ['a.svelte', '<script lang="ts">\n  const a = "// x";\n</script>\n<p>it\'s // fine</p>\n'],
  ['a.svelte', '<!-- svelte-ignore a11y_click_events_have_key_events -->\n<div></div>\n'],
  ['a.svelte', '<!-- prettier-ignore -->\n<div></div>\n'],
  ['a.md', '<!-- why -->\n# heading\n'],
  ['a.mdx', '{/* why */}\n'],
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

  it('rejects a first-line #! that is not an interpreter path or sits in a non-script file', () => {
    assert.equal(added('a.yaml', '#! this setting is needed\nkey: 1\n').length, 1);
    assert.equal(added('a.yaml', '#!/bin/sh\nkey: 1\n').length, 1);
    assert.equal(added('a.sh', '#! this explains the script\necho a\n').length, 1);
    assert.equal(added('a.sh', '#!/bin/sh because we need it\necho a\n').length, 1);
    assert.deepEqual(added('a.sh', '#!/usr/bin/env -S node --flag\necho a\n'), []);
  });
});

const DIRECTIVE_PAIRS = [
  ['a.ts', '// eslint-disable-next-line no-console, no-alert', '-- reason'],
  ['a.ts', '/* eslint-disable no-console */', '-- reason'],
  ['a.ts', '// eslint-enable no-console', 'because reason'],
  ['a.ts', '/* eslint-env node */', 'because reason'],
  ['a.cjs', '/* eslint @typescript-eslint/no-require-imports: off */', '-- reason'],
  ['a.ts', '// @ts-expect-error', 'legacy typing'],
  ['a.ts', '// @ts-ignore', 'legacy typing'],
  ['a.ts', '// @ts-nocheck', 'legacy typing'],
  ['a.ts', '// prettier-ignore', 'keep alignment'],
  ['a.ts', '// biome-ignore lint/suspicious/noExplicitAny', ': reason'],
  ['a.svelte', '<!-- svelte-ignore a11y_click_events_have_key_events -->', 'because'],
  ['a.sh', '# shellcheck disable=SC2086', 'quoting is intended'],
  ['a.yaml', '# yaml-language-server: $schema=https://example.com/a.json', 'for editors'],
  ['Dockerfile', '# syntax=docker/dockerfile:1', 'pinned'],
  ['a.tf', '# tflint-ignore: terraform_unused_declarations', 'kept for later'],
  ['a.rb', '# nosemgrep: ruby.lang.security.dangerous-exec.dangerous-exec', 'fixture values'],
  ['a.rb', '# frozen_string_literal: true', 'for speed'],
  ['a.rb', '# rubocop:disable Style/Foo', 'because'],
  ['a.ts', '/* istanbul ignore next */', 'hard to reach'],
  ['a.ts', '// @vitest-environment jsdom', 'needs dom'],
  ['a.ts', '/** @type {import("x").Config} */', 'config object'],
  ['a.ts', '/** @deprecated */', 'use b instead'],
  ['a.ts', '/// <reference types="vite/client" />', 'for env types'],
  ['a.sql', '--> statement-breakpoint', 'split here'],
  ['a.sql', '-- kosmo:transaction off', 'concurrent index'],
  ['a.html', '<!-- kosmo-share-metadata:start -->', 'generated block'],
  [
    '.gitignore',
    '# @generated expo-cli sync-2b81b286409207a5da26e14c78851eb30d8ccbdb',
    'owned by expo',
  ],
];

function withExplanation(comment, extra) {
  if (comment.startsWith('/*')) {
    return comment.replace(/\s*\*\/$/, ` ${extra} */`);
  }
  if (comment.startsWith('<!--')) {
    return comment.replace(/\s*-->$/, ` ${extra} -->`);
  }
  return `${comment} ${extra}`;
}

describe('directive allow list', () => {
  for (const [filePath, directive, explanation] of DIRECTIVE_PAIRS) {
    it(`allows ${directive} and rejects it with an explanation`, () => {
      assert.deepEqual(added(filePath, `${directive}\nx\n`), []);
      assert.equal(added(filePath, `${withExplanation(directive, explanation)}\nx\n`).length, 1);
    });
  }

  it('allows an action version pin only at the end of a uses line', () => {
    const pinned = 'steps:\n  - uses: actions/checkout@abc # v6.0.3\n';
    assert.deepEqual(added('.github/workflows/x.yml', pinned), []);
    assert.equal(added('.github/workflows/x.yml', 'a: 1 # v6.0.3\n').length, 1);
    assert.equal(added('a.ts', '// 42\nexport {};\n').length, 1);
    assert.equal(added('a.ts', '// 1.2.3\nexport {};\n').length, 1);
  });

  it('rejects a directive-looking comment that continues over several lines', () => {
    assert.equal(
      added('a.ts', '/* eslint-disable no-console\n   because reason */\nx;\n').length,
      1,
    );
    assert.equal(added('a.ts', '/*! why */\nx;\n').length, 1);
  });

  it('allows only a real shebang on the first line', () => {
    assert.deepEqual(added('a.sh', '#!/bin/sh\necho\n'), []);
    assert.equal(added('a.sh', 'echo\n#!/bin/sh\n').length, 1);
  });

  it('allows a license header made only of license text', () => {
    assert.deepEqual(
      added('a.ts', '// Copyright 2026 Example Inc.\n// All rights reserved.\nx;\n'),
      [],
    );
    assert.deepEqual(added('a.ts', '// SPDX-License-Identifier: MIT\nx;\n'), []);
    assert.deepEqual(
      added(
        'a.ts',
        '/*\n * Copyright (c) 2026 Example\n * Licensed under the MIT License.\n */\nx;\n',
      ),
      [],
    );
  });

  it('rejects explanations placed in or around a license header', () => {
    const spdx = '// SPDX-License-Identifier: MIT\n// why this file is special\nx;\n';
    assert.equal(added('a.ts', spdx).length, 1);
    assert.equal(added('a.ts', '// copyright 처리 로직은 여기서 한다\nx;\n').length, 1);
    const dashed = '/*\n * Copyright (c) 2026 Example -- this helper handles auth\n */\nx;\n';
    assert.equal(added('a.ts', dashed).length, 1);
    assert.equal(
      added('a.ts', '// SPDX-License-Identifier: MIT because it is small\nx;\n').length,
      1,
    );
    const block = '/*\n * Copyright (c) 2026 Example\n * 이 파일은 복사본이다\n */\nx;\n';
    assert.equal(added('a.ts', block).length, 1);
    assert.equal(
      added('a.ts', '// Copyright 2026 Example\n// 이 파일은 복사본이다\nx;\n').length,
      1,
    );
  });
});

describe('workflow scalars', () => {
  const workflowPath = '.github/workflows/mobile-e2e.yml';
  const workflow = readFileSync(workflowPath, 'utf8');
  const marker = '          script: |\n';
  const at = workflow.indexOf(marker);

  function violationsAfterInserting(extra) {
    const headText =
      workflow.slice(0, at + marker.length) + extra + workflow.slice(at + marker.length);
    const firstLine = workflow.slice(0, at + marker.length).split('\n').length;
    const count = extra.split('\n').length - 1;
    const addedLines = new Set(Array.from({ length: count }, (_, index) => firstLine + index));
    return findNewComments({ filePath: workflowPath, headText, baseText: workflow, addedLines });
  }

  it('finds the android emulator runner script in the real workflow', () => {
    assert.ok(at > 0);
    assert.match(workflow.slice(at - 600, at), /android-emulator-runner/);
  });

  it('does not report URLs in a non github-script script as comments', () => {
    const extra =
      '            adb shell am start -W -a android.intent.action.VIEW -d kosmo://home moe.kos\n' +
      '            curl --fail http://10.0.2.2:8081/status\n';
    assert.deepEqual(violationsAfterInserting(extra), []);
  });

  it('reads a shell: python run block with python quoting rules', () => {
    const workflowText = (body) =>
      `jobs:\n  a:\n    steps:\n      - shell: python\n        run: |\n${body}`;
    const found = (body) => {
      const headText = workflowText(body);
      const addedLines = new Set(headText.split('\n').map((_, index) => index + 1));
      return findNewComments({
        filePath: '.github/workflows/a.yml',
        headText,
        baseText: null,
        addedLines,
      });
    };
    assert.deepEqual(found("          print('it\\'s #1')\n"), []);
    assert.deepEqual(found('          text = """a # b"""\n'), []);
    assert.equal(found('          print(1)  # why\n').length, 1);
    assert.equal(found('          # why\n').length, 1);
  });

  it('reports a shell comment in a non github-script script', () => {
    const result = violationsAfterInserting('            # Maestro needs the app first\n');
    assert.equal(result.length, 1);
    assert.match(result[0].text, /Maestro needs/);
  });

  it('keeps github-script bodies as JavaScript', () => {
    const body = (line) =>
      `a:\n  - uses: actions/github-script@abc\n    with:\n      script: |\n        ${line}\n`;
    const url = body('const url = "http://example.com//x";');
    assert.deepEqual(added('.github/workflows/x.yml', url), []);
    assert.equal(added('.github/workflows/x.yml', body('// why')).length, 1);
    assert.deepEqual(added('.github/workflows/x.yml', body('const a = `PR #${n}`;')), []);
  });
});

describe('dockerfile', () => {
  it('checks shell form instructions for trailing comments', () => {
    assert.equal(added('Dockerfile', 'FROM node\nRUN echo ok # temporary reason\n').length, 1);
    assert.equal(added('Dockerfile', 'FROM node\nRUN a \\\n  && b # why\n').length, 1);
    assert.deepEqual(added('Dockerfile', 'FROM node\nRUN echo "a # b" && echo $#\n'), []);
    assert.deepEqual(added('Dockerfile', 'FROM node\nCMD ["node", "#x"]\n'), []);
  });

  it('reports a comment line inside a continued instruction once', () => {
    assert.equal(added('Dockerfile', 'FROM node\nRUN a \\\n  # why\n  && b\n').length, 1);
  });
});

describe('directives per file type', () => {
  it('allows shell directives only where the comment is really shell', () => {
    assert.equal(added('a.yaml', '# shellcheck disable=SC2086\na: 1\n').length, 1);
    const run = 'a:\n  - run: |\n      # shellcheck disable=SC2086\n      echo $a\n';
    assert.deepEqual(added('.github/workflows/x.yml', run), []);
    assert.deepEqual(
      added('Dockerfile', 'FROM node\nRUN echo $a # shellcheck disable=SC2086\n'),
      [],
    );
    assert.equal(added('Dockerfile', 'FROM node\n# shellcheck disable=SC2086\n').length, 1);
  });

  it('rejects directives that belong to another file type', () => {
    assert.equal(added('a.ts', 'const value = 1; // syntax=why\n').length, 1);
    assert.equal(added('a.sh', '# syntax=docker/dockerfile:1\n').length, 1);
    assert.equal(added('a.ts', '// frozen_string_literal: true\n').length, 1);
    assert.equal(added('a.rb', '# @ts-ignore\n').length, 1);
    assert.equal(added('a.sql', '-- yaml-language-server: $schema=x\n').length, 1);
    assert.equal(added('a.ts', '// kosmo:transaction off\n').length, 1);
    assert.deepEqual(added('Dockerfile', '# syntax=docker/dockerfile:1\nFROM node\n'), []);
  });
});

describe('tokenizers', () => {
  it('reports nosec, a Python-only directive, in script files', () => {
    assert.equal(added('a.ts', 'const a = 1; // nosec\n').length, 1);
    assert.equal(added('a.sh', 'echo a # nosec\n').length, 1);
  });

  it('allows only a holder name after the copyright year', () => {
    assert.equal(added('a.ts', '// Copyright 2026 캐시 때문에 이렇게 짰다\nx;\n').length, 1);
    assert.equal(added('a.ts', '// Copyright 2026 we cache this on purpose\nx;\n').length, 1);
    assert.equal(added('a.ts', '// Copyright 2026 Example because caching\nx;\n').length, 1);
    assert.deepEqual(added('a.ts', '// Copyright 2026 Example Inc.\nx;\n'), []);
    assert.deepEqual(
      added('a.ts', '// Copyright (c) 2020-2026 Jane Doe <jane@example.com>\nx;\n'),
      [],
    );
    assert.deepEqual(added('a.ts', '// Copyright 2026 별마루\nx;\n'), []);
  });

  it('reports a newly added empty comment', () => {
    assert.equal(added('a.ts', '//\nexport {};\n').length, 1);
    assert.equal(added('a.ts', '/**/\nexport {};\n').length, 1);
    assert.equal(added('a.sh', 'echo a\n#\n').length, 1);
  });

  it('limits license names and reads lowercase Ruby squiggly heredocs', () => {
    assert.equal(
      added(
        'a.ts',
        '// Licensed under the MIT License. This helper supports legacy license\nexport {};\n',
      ).length,
      1,
    );
    assert.deepEqual(
      added('a.ts', '// Licensed under the Apache License, Version 2.0\nexport {};\n'),
      [],
    );
    assert.deepEqual(added('a.ts', '// Licensed under the MIT License\nexport {};\n'), []);
    assert.deepEqual(added('a.rb', 'body = <<~text\n# heading\ntext\nputs body\n'), []);
    assert.equal(added('a.rb', 'body = <<~text\n# heading\ntext\n# why\n').length, 1);
  });

  it('scans ONBUILD shell triggers and skips Ruby percent literals', () => {
    assert.equal(
      added('Dockerfile', 'FROM node\nONBUILD RUN echo ok # temporary reason\n').length,
      1,
    );
    assert.deepEqual(added('Dockerfile', 'FROM node\nONBUILD RUN echo "a # b"\n'), []);
    assert.deepEqual(added('a.rb', 'message = %q{URL #fragment}\nputs message\n'), []);
    assert.deepEqual(added('a.rb', 'list = %w[a #b c]\nputs "#{list}"\n'), []);
    assert.equal(added('a.rb', 'message = %q{URL #fragment}\n# why\n').length, 1);
  });

  it('rejects text after license phrases, reads CRLF line starts and shell comments inside expansions', () => {
    assert.equal(
      added(
        'a.ts',
        '// This source code is licensed under the MIT License found in the license file; this helper handles auth.\nexport {};\n',
      ).length,
      1,
    );
    assert.deepEqual(
      added(
        'a.ts',
        '// This source code is licensed under the MIT License found in the LICENSE file in the root directory of this source tree.\nexport {};\n',
      ),
      [],
    );
    assert.equal(added('Dockerfile', 'FROM node\r\n# why\r\nRUN echo\r\n').length, 1);
    assert.equal(added('.gitignore', 'a\r\n# why\r\n').length, 1);
    assert.equal(added('a.sh', 'value=${value:-$(printf default # reason\n)}\n').length, 1);
    assert.deepEqual(added('a.sh', 'echo ${#value} ${value#x} ${v:-"a # b"}\n'), []);
  });

  it('does not trust a license opening phrase followed by other text in a block', () => {
    assert.equal(
      added(
        'a.ts',
        '/* Licensed under the Apache License, Version 2.0\n * but we vendor this for speed */\nexport {};\n',
      ).length,
      1,
    );
    assert.equal(
      added('a.ts', '/* Permission is hereby granted, so we copied this helper */\nexport {};\n')
        .length,
      1,
    );
    assert.deepEqual(added('a.ts', '/* SPDX-License-Identifier: MIT */\nexport {};\n'), []);
  });

  it('reads the whole heredoc delimiter including dots and dashes', () => {
    assert.deepEqual(added('a.sh', 'cat <<CONFIG.yaml\nkey: 1\nCONFIG.yaml\necho a\n'), []);
    assert.equal(added('a.sh', 'cat <<CONFIG.yaml\nkey: 1\nCONFIG.yaml\n# why\n').length, 1);
    assert.equal(added('a.sh', "cat <<'END-OF-FILE'\n# body\nEND-OF-FILE\n# why\n").length, 1);
    assert.deepEqual(added('a.sh', "cat <<'END-OF-FILE'\n# body\nEND-OF-FILE\n"), []);
  });

  it('reads helm .tpl files as yaml too', () => {
    assert.equal(added('apps/helm/templates/_helpers.tpl', '# Pooler names\nx: 1\n').length, 1);
    assert.equal(added('apps/helm/templates/_helpers.tpl', '{{- /* why */ -}}\n').length, 1);
    assert.deepEqual(added('apps/helm/templates/_helpers.tpl', 'x: {{ .a }}\n'), []);
  });

  it('masks only the action itself in helm templates', () => {
    const text = '{{ $tag }}\nimage: repo:{{ $tag }}#frag\nx: "{{ "}}" }}#y"\n';
    assert.deepEqual(added('apps/helm/templates/x.yaml', text), []);
  });

  it('keeps quotes balanced inside shell command substitutions', () => {
    assert.deepEqual(added('a.sh', 'title="$(printf "Release #%s" "$n")"\n'), []);
    assert.equal(added('a.sh', 'title="$(printf "x" "$n")" # why\n').length, 1);
    assert.deepEqual(added('a.sh', "IFS=$'\\n'\necho 'tag is #1'\n"), []);
    assert.equal(added('a.sh', "IFS=$'\\n'\n# why\n").length, 1);
  });

  it('does not read arithmetic shifts as heredocs', () => {
    assert.equal(added('a.sh', 'x=$((mask << width))\n# why\n').length, 1);
    assert.equal(added('a.sh', '(( y = 1 << n ))\n# why\n').length, 1);
    assert.deepEqual(added('a.sh', 'x=$((1 << 2))\ncat <<EOF\n# data\nEOF\n'), []);
  });

  it('skips heredoc bodies written as <<\\EOF', () => {
    assert.deepEqual(added('a.sh', 'cat <<\\EOF\n# Title\nEOF\n'), []);
  });
});

describe('extractComments', () => {
  it('returns null for documents and unsupported files', () => {
    assert.equal(extractComments('docs/a.md', '<!-- a -->'), null);
    assert.equal(isCheckedPath('apps/app/src/a.png'), false);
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

describe('parseAddedLines', () => {
  it('collects added line numbers from hunk headers only', () => {
    const diff = [
      '@@ -3,0 +4,2 @@',
      '+a',
      '+b',
      '@@ -10 +12 @@',
      '-c',
      '+d',
      '@@ -20,2 +22,0 @@',
      '-e',
      '+++ b/looks-like-a-header.ts',
      '',
    ].join('\n');
    assert.deepEqual([...parseAddedLines(diff)], [4, 5, 12]);
  });
});

describe('parseNameStatus', () => {
  it('reads NUL separated entries including renames and unusual paths', () => {
    const output = [
      'M',
      'a b.ts',
      'R087',
      'old.ts',
      'new.ts',
      'D',
      'we"ird\tname.ts',
      'A',
      'x.sh',
      '',
    ].join('\0');
    assert.deepEqual(parseNameStatus(output), [
      { status: 'M', oldPath: 'a b.ts', path: 'a b.ts' },
      { status: 'R', oldPath: 'old.ts', path: 'new.ts' },
      { status: 'D', oldPath: 'we"ird\tname.ts', path: 'we"ird\tname.ts' },
      { status: 'A', oldPath: 'x.sh', path: 'x.sh' },
    ]);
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

function check() {
  return checkRange({ base: 'main', head: 'HEAD' }).violations;
}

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
      const violations = check();
      assert.deepEqual(
        violations.map((violation) => `${violation.filePath}:${violation.line}`),
        ['src/a.ts:3'],
      );
      const message = formatViolations(violations);
      assert.match(message, /src\/a\.ts:3/);
      assert.match(message, /주석 대신 이유는 PR 본문에 적는다/);
    });
  });

  it('checks a path whose type changed from a symlink to a regular file', () => {
    inRepository((directory) => {
      commit(directory, { 'src/real.ts': 'export {};\n' }, 'base');
      symlinkSync('real.ts', path.join(directory, 'src/link.ts'));
      git(directory, 'add', '-A');
      git(directory, 'commit', '--quiet', '-m', 'link');
      git(directory, 'switch', '--quiet', '-c', 'feature');
      rmSync(path.join(directory, 'src/link.ts'));
      commit(directory, { 'src/link.ts': '// why\nexport const a = 1;\n' }, 'convert');
      assert.deepEqual(
        check().map((violation) => `${violation.filePath}:${violation.line}`),
        ['src/link.ts:1'],
      );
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
      assert.deepEqual(check(), []);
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
      assert.deepEqual(check(), []);
      commit(directory, { 'src/c.ts': '// why it works\nexport const c = 1;\n' }, 'copy');
      assert.equal(check().length, 1);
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
      assert.deepEqual(check(), []);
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
      assert.deepEqual(check(), []);
    });
  });
  it('passes diffs that only touch existing comments', () => {
    const cases = [
      [
        'indent',
        'function f() {\n  // existing reason\n  return 1;\n}\n',
        'function f() {\n    // existing reason\n    return 1;\n}\n',
      ],
      [
        'tabs',
        'function f() {\n  // existing reason\n  return 1;\n}\n',
        'function f() {\n\t// existing reason\n\treturn 1;\n}\n',
      ],
      ['same-line value', 'const a = 1; // existing reason\n', 'const a = 2; // existing reason\n'],
      [
        'crlf to lf',
        '// existing reason\r\nconst a = 1;\r\n',
        '// existing reason\nconst a = 1;\n',
      ],
      [
        'move in file',
        '// existing reason\nconst a = 1;\nconst b = 2;\n',
        'const b = 2;\n// existing reason\nconst a = 1;\n',
      ],
      [
        'reflow lines',
        '// one two\n// three four\nconst a = 1;\n',
        '// one\n// two three\n// four\nconst a = 1;\n',
      ],
      [
        'reflow block',
        '/*\n * one two\n * three\n */\nconst a = 1;\n',
        '/* one two three */\nconst a = 1;\n',
      ],
    ];
    for (const [name, before, after] of cases) {
      inRepository((directory) => {
        commit(directory, { 'src/a.ts': before }, 'base');
        git(directory, 'switch', '--quiet', '-c', 'feature');
        commit(directory, { 'src/a.ts': after }, 'touch');
        assert.deepEqual(check(), [], name);
      });
    }
  });

  it('passes a comment moved to another file but not a copy of it', () => {
    inRepository((directory) => {
      commit(
        directory,
        { 'src/a.ts': '// existing reason\nconst a = 1;\n', 'src/b.ts': 'export {};\n' },
        'base',
      );
      git(directory, 'switch', '--quiet', '-c', 'feature');
      commit(
        directory,
        { 'src/a.ts': 'const a = 1;\n', 'src/b.ts': '// existing reason\nexport {};\n' },
        'move',
      );
      assert.deepEqual(check(), []);
      commit(directory, { 'src/c.ts': '// existing reason\nexport {};\n' }, 'copy');
      assert.equal(check().length, 1);
    });
  });

  it('does not let a renamed file pay for a copy of its comment twice', () => {
    inRepository((directory) => {
      commit(directory, { 'src/x.ts': '// existing reason\nexport const x = 1;\n' }, 'base');
      git(directory, 'switch', '--quiet', '-c', 'feature');
      git(directory, 'mv', 'src/x.ts', 'src/x.native.ts');
      commit(
        directory,
        { 'src/other.ts': '// existing reason\nexport const y = 1;\n' },
        'rename and copy',
      );
      assert.equal(check().length, 1);
    });
  });

  it('checks paths that git would quote', () => {
    inRepository((directory) => {
      commit(directory, { 'src/a.ts': 'export {};\n' }, 'base');
      git(directory, 'switch', '--quiet', '-c', 'feature');
      commit(directory, { 'src/we"ird\tname.ts': '// why\nexport {};\n' }, 'odd path');
      assert.equal(check().length, 1);
    });
  });

  it('trusts generated-file attributes only from the base, not from the PR itself', () => {
    inRepository((directory) => {
      commit(directory, { 'src/a.ts': 'export {};\n' }, 'base');
      git(directory, 'switch', '--quiet', '-c', 'feature');
      commit(
        directory,
        {
          '.gitattributes': 'src/new.ts linguist-generated\n',
          'src/new.ts': '// why\nexport {};\n',
        },
        'self exempting',
      );
      assert.equal(check().length, 1);
    });
  });

  it('does not exempt files only because of a generated-looking name', () => {
    inRepository((directory) => {
      commit(directory, { 'src/a.ts': 'export {};\n' }, 'base');
      git(directory, 'switch', '--quiet', '-c', 'feature');
      commit(
        directory,
        {
          'src/a.generated.ts': '// why\nexport {};\n',
          'src/__generated__/hand.ts': '// why\nexport {};\n',
        },
        'names',
      );
      assert.deepEqual(
        check()
          .map((violation) => violation.filePath)
          .sort(),
        ['src/__generated__/hand.ts', 'src/a.generated.ts'],
      );
    });
  });

  it('skips only linguist-generated files and warns about unsupported types', () => {
    inRepository((directory) => {
      commit(
        directory,
        { '.gitattributes': 'src/gen.ts linguist-generated\n', 'src/a.ts': 'export {};\n' },
        'base',
      );
      git(directory, 'switch', '--quiet', '-c', 'feature');
      commit(
        directory,
        { 'src/gen.ts': '// scaffolded\nexport {};\n', 'src/notes.xyz': 'a\n' },
        'generated',
      );
      const result = checkRange({ base: 'main', head: 'HEAD' });
      assert.deepEqual(result.violations, []);
      assert.deepEqual(result.warnings, [
        '경고: 검사하지 못한 파일 형식이라 건너뜀: src/notes.xyz',
      ]);
      commit(directory, { 'src/plain.ts': '// scaffolded\nexport {};\n' }, 'plain');
      assert.equal(check().length, 1);
    });
  });
});
