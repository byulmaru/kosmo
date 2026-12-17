import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isMap, isScalar, parseDocument, Parser as YamlParser, visit } from 'yaml';

const GUIDANCE = '주석 대신 이유는 PR 본문에 적는다.';

const SILENT_EXTENSIONS = new Set([
  '.md',
  '.mdx',
  '.txt',
  '.rst',
  '.patch',
  '.lock',
  '.pem',
  '.snap',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.pdf',
]);
const SILENT_BASENAMES = new Set(['LICENSE', '.gitkeep']);

const RULE = String.raw`[@\w./-]+`;
const RULE_LIST = String.raw`${RULE}(?:\s*,\s*${RULE})*`;
const KEY_VALUE = String.raw`[\w-]+=[\w,./-]+`;
const DIRECTIVE_BODIES = [
  [String.raw`eslint-(?:disable|enable)(?:-next-line|-line)?(?:\s+${RULE_LIST})?`, 'js'],
  [String.raw`eslint-env\s+[\w-]+(?:\s*,\s*[\w-]+)*`, 'js'],
  [String.raw`eslint\s+${RULE}:\s*[\w"']+(?:\s*,\s*${RULE}:\s*[\w"']+)*`, 'js'],
  [String.raw`@ts-(?:expect-error|ignore|check|nocheck)`, 'js'],
  [String.raw`prettier-ignore(?:-start|-end)?`, 'js css yaml markup'],
  [String.raw`biome-ignore(?:-all|-start|-end)?(?:\s+[\w/]+)?`, 'js css'],
  [String.raw`svelte-ignore\s+[\w-]+(?:\s*,\s*[\w-]+)*`, 'svelte'],
  [String.raw`shellcheck\s+${KEY_VALUE}(?:\s+${KEY_VALUE})*`, 'shell'],
  [String.raw`yaml-language-server:\s*\$schema=\S+`, 'yaml'],
  [String.raw`syntax=\S+`, 'docker'],
  [String.raw`escape=\S`, 'docker'],
  [String.raw`check=\S+`, 'docker'],
  [String.raw`tflint-ignore(?:-file)?:\s*[\w-]+(?:\s*,\s*[\w-]+)*`, 'tf'],
  [String.raw`nosemgrep(?::\s*[\w.-]+(?:\s*,\s*[\w.-]+)*)?`, '*'],
  [String.raw`nosec`, '*'],
  [String.raw`trivy:ignore:[\w.-]+(?:\s+trivy:ignore:[\w.-]+)*`, 'tf yaml docker'],
  [String.raw`checkov:skip=[\w,]+`, 'tf yaml docker'],
  [String.raw`rubocop:(?:disable|enable|todo)\s+[\w/]+(?:\s*,\s*[\w/]+)*`, 'ruby'],
  [String.raw`frozen_string_literal:\s*(?:true|false)`, 'ruby'],
  [String.raw`typed:\s*\w+`, 'ruby'],
  [String.raw`coding[:=]\s*[\w-]+`, 'ruby'],
  [String.raw`encoding:\s*[\w-]+`, 'ruby'],
  [String.raw`(?:istanbul|c8|v8) ignore(?: (?:next|start|stop|file|if|else))?(?: \d+)?`, 'js'],
  [String.raw`@(?:vitest|jest)-environment\s+[\w-]+`, 'js'],
  [String.raw`@jsxImportSource\s+\S+`, 'js'],
  [String.raw`@jsx\s+\S+`, 'js'],
  [String.raw`@refresh\s+(?:reset|reload)`, 'js'],
  [String.raw`@flow(?:\s+\w+)?`, 'js'],
  [String.raw`[@#]__PURE__`, 'js'],
  [String.raw`@__NO_SIDE_EFFECTS__`, 'js'],
  [String.raw`webpackIgnore:\s*(?:true|false)`, 'js'],
  [String.raw`vite-ignore`, 'js'],
  [String.raw`noinspection\s+\w+(?:\s*,\s*\w+)*`, 'js'],
  [String.raw`@type\s+\{[^{}]*\}`, 'js'],
  [String.raw`@satisfies\s+\{[^{}]*\}`, 'js'],
  [String.raw`@deprecated`, 'js'],
  [String.raw`@generated\s+expo-cli\s+sync-\w+`, 'gitignore'],
  [String.raw`@end\s+expo-cli`, 'gitignore'],
  [String.raw`<reference\s+(?:path|types|lib)="[^"]+"\s*/>`, 'js'],
  [String.raw`>\s*statement-breakpoint`, 'sql'],
  [String.raw`kosmo:transaction (?:on|off)`, 'sql'],
  [String.raw`kosmo-share-metadata:(?:start|end)`, 'markup'],
];
const DIRECTIVES = DIRECTIVE_BODIES.map(([pattern, families]) => ({
  pattern: new RegExp(`^(?:${pattern})$`),
  families: families.split(' '),
}));
const VERSION_PIN = /^v?\d+(?:\.\d+)*$/;
const VERSION_PIN_LINE = /^\s*-?\s*uses:\s*\S+\s*$/;
const COPYRIGHT_PREFIX =
  /^(?:spdx-filecopyrighttext:\s*)?(?:copyright|\(c\)|©)(?:\s+(?:\(c\)|©))?\s+\d{4}(?:\s*[-–,]\s*\d{4})*(.*)$/iu;
const COPYRIGHT_HOLDER =
  /^(?:\s+(?:\p{Lu}[\p{L}\d.,'’-]*|&|and|<[^\s<>]+@[^\s<>]+>)){0,5}$|^\s+\p{Script=Hangul}{2,6}$/u;
const SPDX_EXPRESSION = String.raw`[\w.+-]+(?:\s+(?:and|or|with)\s+[\w.+()-]+)*`;
const LICENSE_NAME = String.raw`(?:mit|apache|bsd(?:[ -]\d-clause)?|isc|mpl|lgpl|agpl|gpl)(?:[ -]v?\d[\w.]*)?`;
const NON_COPYRIGHT_LICENSE_LINE = new RegExp(
  `^(?:spdx-license-identifier:\\s*${SPDX_EXPRESSION}|all rights reserved\\.?|licensed under the ${LICENSE_NAME} licen[sc]e(?:,? version [\\d.]+)?\\.?|see (?:the )?license(?: file| in [\\w./-]+)?\\.?|this source code is licensed under the ${LICENSE_NAME} licen[sc]e found in the (?:license|licen[sc]e) file(?: in the root directory of this source tree)?\\.?)$`,
  'iu',
);
const LICENSE_LINE = {
  test(body) {
    const copyright = COPYRIGHT_PREFIX.exec(body);
    return copyright ? COPYRIGHT_HOLDER.test(copyright[1]) : NON_COPYRIGHT_LICENSE_LINE.test(body);
  },
};
const LICENSE_START = new RegExp(
  `^(?:(?:copyright|\\(c\\)|©)(?:\\s+(?:\\(c\\)|©))?\\s+\\d{4}|spdx-license-identifier:\\s*${SPDX_EXPRESSION}|permission is hereby granted|licensed under the (?:apache|mit)\\b|redistribution and use in source and binary forms)`,
  'iu',
);
const LICENSE_HEADER_MAX_LINE = 5;

const SHELL = {
  lineMarks: ['#'],
  hashWordStart: true,
  backslashOutside: true,
  dollarBrace: true,
  arithmetic: true,
  heredoc: true,
  quotes: [
    { open: "$'", close: "'", escape: true, multiline: true },
    { open: '$"', close: '"', escape: true, multiline: true, interpolation: [['$(', ')']] },
    { open: "'", escape: false, multiline: true },
    { open: '"', escape: true, multiline: true, interpolation: [['$(', ')']] },
  ],
};
const PYTHON = {
  lineMarks: ['#'],
  backslashOutside: true,
  quotes: [
    { open: "'''", escape: true, multiline: true },
    { open: '"""', escape: true, multiline: true },
    { open: "'", escape: true },
    { open: '"', escape: true },
  ],
};
const RUBY_PERCENT_LITERALS = [...'qQwWiIrsx'].flatMap((kind) =>
  [
    ['(', ')'],
    ['[', ']'],
    ['{', '}'],
    ['<', '>'],
    ['|', '|'],
    ['!', '!'],
    ['/', '/'],
  ].map(([open, close]) => ({
    open: `%${kind}${open}`,
    close,
    escape: true,
    multiline: true,
    interpolation: /[QWIrx]/.test(kind) ? [['#{', '}']] : undefined,
  })),
);
const RUBY = {
  lineMarks: ['#'],
  rubyBlock: true,
  regexLiteral: true,
  backslashOutside: true,
  heredoc: true,
  quotes: [
    { open: "'", escape: true, multiline: true },
    { open: '"', escape: true, multiline: true, interpolation: [['#{', '}']] },
    { open: '`', escape: true, multiline: true, interpolation: [['#{', '}']] },
    ...RUBY_PERCENT_LITERALS,
  ],
};
const SQL = {
  lineMarks: ['--'],
  blockMarks: [['/*', '*/']],
  dollarQuote: true,
  quotes: [
    { open: "'", doubling: true, multiline: true },
    { open: '"', doubling: true, multiline: true },
  ],
};
const TERRAFORM = {
  lineMarks: ['#', '//'],
  blockMarks: [['/*', '*/']],
  heredoc: true,
  quotes: [
    {
      open: '"',
      escape: true,
      interpolation: [
        ['${', '}'],
        ['%{', '}'],
      ],
      dollarEscape: true,
    },
  ],
};
const TOML = {
  lineMarks: ['#'],
  quotes: [
    { open: '"""', escape: true, multiline: true },
    { open: "'''", escape: false, multiline: true },
    { open: '"', escape: true },
    { open: "'", escape: false },
  ],
};
const GRAPHQL = {
  lineMarks: ['#'],
  quotes: [
    { open: '"""', escape: true, multiline: true },
    { open: '"', escape: true },
  ],
};
const JSON_WITH_COMMENTS = {
  lineMarks: ['//'],
  blockMarks: [['/*', '*/']],
  quotes: [{ open: '"', escape: true }],
};
const CSS = {
  blockMarks: [['/*', '*/']],
  quotes: [
    { open: '"', escape: true },
    { open: "'", escape: true },
  ],
};
const LINE_START_HASH = { lineMarks: ['#'], lineStartOnly: true, quotes: [] };
const LINE_START_NPMRC = { lineMarks: ['#', ';'], lineStartOnly: true, quotes: [] };

const BASENAME_KINDS = new Map([
  ['Dockerfile', { docker: true }],
  ['Gemfile', { scan: RUBY }],
  ['Fastfile', { scan: RUBY }],
  ['Appfile', { scan: RUBY }],
  ['CODEOWNERS', { scan: LINE_START_HASH }],
  ['.gitignore', { scan: LINE_START_HASH }],
  ['.dockerignore', { scan: LINE_START_HASH }],
  ['.prettierignore', { scan: LINE_START_HASH }],
  ['.npmrc', { scan: LINE_START_NPMRC }],
  ['.prettierrc', { scan: JSON_WITH_COMMENTS }],
  ['pre-commit', { scan: SHELL }],
  ['.env.test', { scan: LINE_START_HASH }],
  ['.gitattributes', { scan: LINE_START_HASH }],
]);

const EXTENSION_KINDS = new Map([
  ['.ts', { ts: ts.ScriptKind.TS }],
  ['.mts', { ts: ts.ScriptKind.TS }],
  ['.cts', { ts: ts.ScriptKind.TS }],
  ['.tsx', { ts: ts.ScriptKind.TSX }],
  ['.js', { ts: ts.ScriptKind.JS }],
  ['.mjs', { ts: ts.ScriptKind.JS }],
  ['.cjs', { ts: ts.ScriptKind.JS }],
  ['.jsx', { ts: ts.ScriptKind.JSX }],
  ['.json', { scan: JSON_WITH_COMMENTS }],
  ['.jsonc', { scan: JSON_WITH_COMMENTS }],
  ['.webmanifest', { scan: JSON_WITH_COMMENTS }],
  ['.css', { scan: CSS }],
  ['.sh', { scan: SHELL }],
  ['.bash', { scan: SHELL }],
  ['.rb', { scan: RUBY }],
  ['.sql', { scan: SQL }],
  ['.tf', { scan: TERRAFORM }],
  ['.hcl', { scan: TERRAFORM }],
  ['.toml', { scan: TOML }],
  ['.graphql', { scan: GRAPHQL }],
  ['.yaml', { yaml: true }],
  ['.yml', { yaml: true }],
  ['.tpl', { yaml: true }],
  ['.svelte', { markup: true }],
  ['.html', { markup: true }],
  ['.xml', { markup: true }],
  ['.svg', { markup: true }],
  ['.plist', { markup: true }],
]);

const REGEX_PRECEDING_KEYWORDS = new Set([
  'if',
  'unless',
  'and',
  'or',
  'not',
  'when',
  'while',
  'until',
  'return',
  'then',
  'elsif',
  'puts',
  'in',
]);

const LINE_BREAK = /\r\n|\n|\r/g;

function lineIndex(text) {
  const starts = [0];
  for (const match of text.matchAll(LINE_BREAK)) {
    starts.push(match.index + match[0].length);
  }
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low + 1;
  };
}

function blankOut(text, start, end) {
  return text.slice(0, start) + text.slice(start, end).replace(/[^\r\n]/g, ' ') + text.slice(end);
}

function stripMarkers(raw, kind) {
  let body = raw;
  if (kind === 'line') {
    body = body.replace(/^(?:\/\/\/?|#+|--+|;)/, '');
  } else if (kind === 'html') {
    body = body.replace(/^<!--/, '').replace(/-->$/, '');
  } else if (kind === 'go') {
    body = body.replace(/^\{\{-?\s*\/\*/, '').replace(/\*\/\s*-?\}\}$/, '');
  } else {
    body = body.replace(/^\/\*+/, '').replace(/\*+\/$/, '');
    body = body
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*\*+ ?/, ''))
      .join('\n');
  }
  return body.replace(/\s+/g, ' ').trim();
}

function blockLines(raw) {
  return raw
    .replace(/^\/\*+/, '')
    .replace(/\*+\/$/, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*+ ?/, '').trim())
    .filter(Boolean);
}

function makeComment(text, toLine, start, end, kind) {
  const raw = text.slice(start, end);
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  return {
    before: text.slice(lineStart, start),
    marker: raw.slice(0, 2),
    lines: kind === 'block' ? blockLines(raw) : [],
    start: toLine(start),
    end: toLine(Math.max(start, end - 1)),
    kind,
    body: stripMarkers(raw, kind),
  };
}

function scanText(text, config) {
  const comments = [];
  const toLine = lineIndex(text);
  const length = text.length;
  const lineMarks = config.lineMarks ?? [];
  const blockMarks = config.blockMarks ?? [];
  const quotes = config.quotes ?? [];
  const pendingHeredocs = [];
  let position = 0;

  function atLineStart(index) {
    let cursor = index - 1;
    while (cursor >= 0 && text[cursor] !== '\n') {
      if (text[cursor] !== ' ' && text[cursor] !== '\t' && text[cursor] !== '\r') {
        return false;
      }
      cursor -= 1;
    }
    return true;
  }

  function lineEnd(index) {
    let cursor = index;
    while (cursor < length && text[cursor] !== '\n') {
      cursor += 1;
    }
    return cursor;
  }

  function skipHeredocBodies() {
    while (pendingHeredocs.length > 0) {
      const { word, indented } = pendingHeredocs.shift();
      while (position < length) {
        const end = lineEnd(position);
        const line = text.slice(position, end).replace(/\r$/, '');
        position = Math.min(length, end + 1);
        if ((indented ? line.trim() : line) === word) {
          break;
        }
      }
    }
  }

  function readString(quote) {
    const closing = quote.close ?? quote.open;
    position += quote.open.length;
    while (position < length) {
      const character = text[position];
      if (!quote.multiline && character === '\n') {
        return;
      }
      if (quote.escape && character === '\\') {
        position += 2;
        continue;
      }
      if (quote.dollarEscape && text.startsWith('$$', position)) {
        position += 2;
        continue;
      }
      if (text.startsWith(closing, position)) {
        if (quote.doubling && text.startsWith(closing, position + closing.length)) {
          position += closing.length * 2;
          continue;
        }
        position += closing.length;
        return;
      }
      const opener = (quote.interpolation ?? []).find(([open]) => text.startsWith(open, position));
      if (opener) {
        position += opener[0].length;
        readCode(opener[1]);
        continue;
      }
      position += 1;
    }
  }

  function tryDollarQuote() {
    const match = /^\$([A-Za-z_]\w*)?\$/.exec(text.slice(position, position + 64));
    if (!match) {
      return false;
    }
    const close = text.indexOf(match[0], position + match[0].length);
    position = close === -1 ? length : close + match[0].length;
    return true;
  }

  function tryHeredoc() {
    const wordPattern = config.rubyBlock ? '[A-Za-z_]\\w*' : '[^\\s;&|<>()\'"\\\\$`]+';
    const quotedPattern = config.rubyBlock ? '[A-Za-z_]\\w*' : '[^\'"\\n]+';
    const match = new RegExp(
      `^<<(-|~)?[ \\t]*(?:'(${quotedPattern})'|"(${quotedPattern})"|\\\\?(${wordPattern}))`,
    ).exec(text.slice(position, position + 200));
    if (!match) {
      return false;
    }
    const word = match[2] ?? match[3] ?? match[4];
    if (config.rubyBlock && !match[1] && !/^[A-Z_]/.test(word)) {
      return false;
    }
    pendingHeredocs.push({ word, indented: Boolean(match[1]) });
    position += match[0].length;
    return true;
  }

  function startsRegexLiteral() {
    let cursor = position - 1;
    while (cursor >= 0 && (text[cursor] === ' ' || text[cursor] === '\t')) {
      cursor -= 1;
    }
    if (cursor < 0 || text[cursor] === '\n' || /[(,=~!|&{[;:?]/.test(text[cursor])) {
      return true;
    }
    const word = /[a-z]+$/.exec(text.slice(Math.max(0, cursor - 8), cursor + 1));
    return word !== null && REGEX_PRECEDING_KEYWORDS.has(word[0]);
  }

  function skipRegexLiteral() {
    position += 1;
    let inClass = false;
    while (position < length && text[position] !== '\n') {
      const character = text[position];
      position += 1;
      if (character === '\\') {
        position += 1;
      } else if (character === '[') {
        inClass = true;
      } else if (character === ']') {
        inClass = false;
      } else if (character === '/' && !inClass) {
        return;
      }
    }
  }

  function startsArithmetic() {
    if (text.startsWith('$((', position)) {
      return true;
    }
    if (!text.startsWith('((', position)) {
      return false;
    }
    let cursor = position - 1;
    while (cursor >= 0 && (text[cursor] === ' ' || text[cursor] === '\t')) {
      cursor -= 1;
    }
    return cursor < 0 || /[\n;&|{]/.test(text[cursor]);
  }

  function skipParentheses() {
    position = text.indexOf('(', position);
    let depth = 0;
    while (position < length) {
      const character = text[position];
      position += 1;
      if (character === '(') {
        depth += 1;
      } else if (character === ')') {
        depth -= 1;
        if (depth === 0) {
          return;
        }
      }
    }
  }

  function readCode(closer) {
    let depth = 0;
    while (position < length) {
      const character = text[position];
      if (character === '\n') {
        position += 1;
        skipHeredocBodies();
        if (config.rubyBlock && text.startsWith('=begin', position)) {
          const close = text.indexOf('\n=end', position);
          const end = close === -1 ? length : lineEnd(close + 1);
          comments.push(makeComment(text, toLine, position, end, 'block'));
          position = end;
        }
        continue;
      }
      if (config.rubyBlock && position === 0 && text.startsWith('=begin')) {
        const close = text.indexOf('\n=end');
        const end = close === -1 ? length : lineEnd(close + 1);
        comments.push(makeComment(text, toLine, 0, end, 'block'));
        position = end;
        continue;
      }
      if (closer) {
        if (character === (closer === '}' ? '{' : '(')) {
          depth += 1;
        } else if (character === closer) {
          if (depth === 0) {
            position += 1;
            return;
          }
          depth -= 1;
        }
      }
      if (config.backslashOutside && character === '\\') {
        position += 2;
        continue;
      }
      const block = blockMarks.find(([open]) => text.startsWith(open, position));
      if (block) {
        const close = text.indexOf(block[1], position + block[0].length);
        const end = close === -1 ? length : close + block[1].length;
        comments.push(makeComment(text, toLine, position, end, 'block'));
        position = end;
        continue;
      }
      const mark = lineMarks.find((token) => text.startsWith(token, position));
      if (mark && (!config.lineStartOnly || atLineStart(position))) {
        const previous = text[position - 1];
        const boundaryOk = !config.hashWordStart || position === 0 || /[\s;&|(]/.test(previous);
        if (boundaryOk) {
          const end = lineEnd(position);
          comments.push(makeComment(text, toLine, position, end, 'line'));
          position = end;
          continue;
        }
      }
      if (config.arithmetic && startsArithmetic()) {
        skipParentheses();
        continue;
      }
      if (config.dollarBrace && text.startsWith('${', position)) {
        position += 2;
        readCode('}');
        continue;
      }
      if (config.heredoc && text.startsWith('<<', position) && !text.startsWith('<<<', position)) {
        if (tryHeredoc()) {
          continue;
        }
      }
      if (config.dollarQuote && character === '$' && tryDollarQuote()) {
        continue;
      }
      if (config.regexLiteral && character === '/' && startsRegexLiteral()) {
        skipRegexLiteral();
        continue;
      }
      const quote = quotes.find((candidate) => text.startsWith(candidate.open, position));
      if (quote) {
        readString(quote);
        continue;
      }
      position += 1;
    }
  }

  readCode(null);
  return comments;
}

const DOCKER_SHELL_INSTRUCTION =
  /^[ \t]*(?:ONBUILD[ \t]+)?(?:RUN|CMD|ENTRYPOINT|HEALTHCHECK[ \t]+(?:--\S+[ \t]+)*CMD)[ \t]+(?!\[)/i;

function dockerfileComments(text) {
  const comments = scanText(text, LINE_START_HASH);
  const known = new Set(comments.map((comment) => comment.start));
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const match = DOCKER_SHELL_INSTRUCTION.exec(lines[index]);
    if (!match) {
      continue;
    }
    const snippet = [' '.repeat(match[0].length) + lines[index].slice(match[0].length)];
    let last = index;
    while (lines[last].replace(/\r$/, '').endsWith('\\') && last + 1 < lines.length) {
      last += 1;
      snippet.push(lines[last]);
    }
    for (const comment of scanText(snippet.join('\n'), SHELL)) {
      const start = index + comment.start;
      if (!known.has(start)) {
        known.add(start);
        comments.push({ ...comment, origin: 'shell', start, end: index + comment.end });
      }
    }
    index = last;
  }
  return comments;
}

function tsComments(text, scriptKind, fileName) {
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, scriptKind);
  const toLine = lineIndex(text);
  const seen = new Set();
  const comments = [];

  function add(range) {
    if (seen.has(range.pos)) {
      return;
    }
    seen.add(range.pos);
    const isLine = range.kind === ts.SyntaxKind.SingleLineCommentTrivia;
    comments.push(makeComment(text, toLine, range.pos, range.end, isLine ? 'line' : 'block'));
  }

  function collect(position) {
    for (const range of ts.getLeadingCommentRanges(text, position) ?? []) {
      add(range);
    }
  }

  function walk(node) {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) {
      return;
    }
    if (node.kind === ts.SyntaxKind.JsxText) {
      return;
    }
    const children = node.getChildren(sourceFile);
    if (children.length === 0) {
      collect(node.pos);
      for (const range of ts.getTrailingCommentRanges(text, node.pos) ?? []) {
        add(range);
      }
      return;
    }
    for (const child of children) {
      walk(child);
    }
  }

  walk(sourceFile);
  return comments;
}

function yamlComments(text) {
  const toLine = lineIndex(text);
  const comments = [];

  function walk(value) {
    if (Array.isArray(value)) {
      value.forEach(walk);
    } else if (value && typeof value === 'object') {
      if (value.type === 'comment' && typeof value.offset === 'number') {
        comments.push(
          makeComment(text, toLine, value.offset, value.offset + value.source.length, 'line'),
        );
        return;
      }
      Object.values(value).forEach(walk);
    }
  }

  for (const token of new YamlParser().parse(text)) {
    walk(token);
  }
  return comments;
}

function workflowRunComments(text) {
  const toLine = lineIndex(text);
  const comments = [];
  let document;
  try {
    document = parseDocument(text);
  } catch {
    return comments;
  }
  visit(document, {
    Pair(_, pair, ancestors) {
      const key = isScalar(pair.key) ? pair.key.value : undefined;
      const value = pair.value;
      const step = ancestors.findLast((node) => isMap(node) && node.has('uses'));
      const uses = step?.get('uses');
      const stepMap = ancestors.findLast((node) => isMap(node));
      const stepShell = stepMap?.get('shell');
      const isPython =
        key === 'run' && typeof stepShell === 'string' && /^python\d*(?:\s|$)/.test(stepShell);
      const isGithubScript =
        key === 'script' && typeof uses === 'string' && /^actions\/github-script(?:@|$)/.test(uses);
      if (
        (key === 'run' || key === 'script') &&
        isScalar(value) &&
        typeof value.value === 'string' &&
        value.range
      ) {
        const found = isGithubScript
          ? tsComments(value.value, ts.ScriptKind.JS, 'script.js')
          : scanText(value.value, isPython ? PYTHON : SHELL);
        const isLiteral = value.type === 'BLOCK_LITERAL';
        const firstLine = toLine(value.range[0]);
        const lastLine = toLine(Math.max(value.range[0], value.range[1] - 1));
        for (const comment of found) {
          comments.push({
            ...comment,
            origin: isGithubScript ? 'js' : isPython ? 'python' : 'shell',
            start: isLiteral ? firstLine + comment.start : firstLine,
            end: isLiteral ? firstLine + comment.end : lastLine,
          });
        }
      }
      return undefined;
    },
  });
  return comments;
}

function maskGoTemplateActions(text) {
  const action = /\{\{-?(?:"(?:[^"\\]|\\.)*"|`[^`]*`|[\s\S])*?-?\}\}/g;
  return text.replace(action, (matched, offset) => {
    const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
    const lineEnd = text.indexOf('\n', offset + matched.length);
    const after = text.slice(offset + matched.length, lineEnd === -1 ? text.length : lineEnd);
    const alone = text.slice(lineStart, offset).trim() === '' && after.trim() === '';
    return matched.replace(/[^\r\n]/g, alone ? ' ' : 'x');
  });
}

function goTemplateComments(text) {
  const toLine = lineIndex(text);
  const comments = [];
  for (const match of text.matchAll(/\{\{-?\s*\/\*[\s\S]*?\*\/\s*-?\}\}/g)) {
    comments.push(makeComment(text, toLine, match.index, match.index + match[0].length, 'go'));
  }
  return comments;
}

function markupComments(text, fileName) {
  const toLine = lineIndex(text);
  const comments = [];
  let markup = text.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, (cdata) => cdata.replace(/[^\r\n]/g, ' '));
  for (const match of text.matchAll(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const inner = match[2];
    const innerStart = match.index + match[0].indexOf(inner, match[1].length + 1);
    markup = blankOut(markup, innerStart, innerStart + inner.length);
    const found =
      match[1].toLowerCase() === 'script'
        ? tsComments(inner, ts.ScriptKind.TS, `${fileName}.ts`)
        : scanText(inner, CSS);
    const lineOffset = toLine(innerStart) - 1;
    for (const comment of found) {
      comments.push({
        ...comment,
        start: comment.start + lineOffset,
        end: comment.end + lineOffset,
      });
    }
  }
  for (const match of markup.matchAll(/<!--[\s\S]*?-->/g)) {
    comments.push(makeComment(text, toLine, match.index, match.index + match[0].length, 'html'));
  }
  return comments;
}

export function isCheckedPath(filePath) {
  return (
    BASENAME_KINDS.has(path.posix.basename(filePath)) ||
    EXTENSION_KINDS.has(path.posix.extname(filePath))
  );
}

function isSilentPath(filePath) {
  return (
    SILENT_EXTENSIONS.has(path.posix.extname(filePath)) ||
    SILENT_BASENAMES.has(path.posix.basename(filePath))
  );
}

export function extractComments(filePath, text) {
  if (!isCheckedPath(filePath)) {
    return null;
  }
  const basename = path.posix.basename(filePath);
  const kind = BASENAME_KINDS.get(basename) ?? EXTENSION_KINDS.get(path.posix.extname(filePath));
  const isHelm =
    filePath.startsWith('apps/helm/templates/') || path.posix.extname(filePath) === '.tpl';
  let comments;
  if (kind.ts !== undefined) {
    comments = tsComments(text, kind.ts, basename);
  } else if (kind.docker) {
    comments = dockerfileComments(text);
  } else if (kind.scan) {
    comments = scanText(text, kind.scan);
  } else if (kind.yaml) {
    const masked = isHelm ? maskGoTemplateActions(text) : text;
    comments = [
      ...yamlComments(masked),
      ...(isHelm ? goTemplateComments(text) : []),
      ...(filePath.startsWith('.github/workflows/') ? workflowRunComments(text) : []),
    ];
  } else {
    comments = markupComments(text, basename);
  }
  return comments.sort((first, second) => first.start - second.start);
}

const FAMILIES_BY_EXTENSION = new Map([
  ['.ts', ['js']],
  ['.mts', ['js']],
  ['.cts', ['js']],
  ['.tsx', ['js']],
  ['.js', ['js']],
  ['.mjs', ['js']],
  ['.cjs', ['js']],
  ['.jsx', ['js']],
  ['.svelte', ['js', 'svelte', 'markup', 'css']],
  ['.html', ['js', 'markup', 'css']],
  ['.xml', ['markup']],
  ['.svg', ['markup']],
  ['.plist', ['markup']],
  ['.css', ['css']],
  ['.sh', ['shell']],
  ['.bash', ['shell']],
  ['.yaml', ['yaml']],
  ['.yml', ['yaml']],
  ['.tpl', ['yaml']],
  ['.rb', ['ruby']],
  ['.sql', ['sql']],
  ['.tf', ['tf']],
  ['.hcl', ['tf']],
]);
const FAMILIES_BY_BASENAME = new Map([
  ['Dockerfile', ['docker']],
  ['Gemfile', ['ruby']],
  ['Fastfile', ['ruby']],
  ['Appfile', ['ruby']],
  ['pre-commit', ['shell']],
  ['.gitignore', ['gitignore']],
]);

function directiveFamilies(filePath) {
  return new Set(
    FAMILIES_BY_BASENAME.get(path.posix.basename(filePath)) ??
      FAMILIES_BY_EXTENSION.get(path.posix.extname(filePath)) ??
      [],
  );
}

const SHEBANG_FAMILIES = ['shell', 'ruby', 'js'];
const SHEBANG_BODY = /^!\s*\/\S+(?:\s+-\S+)*(?:\s+[\w.-]+)?(?:\s+-\S+)*\s*$/;

function isDirective(comment, fileFamilies) {
  const families = comment.origin ? new Set([comment.origin]) : fileFamilies;
  if (comment.start === 1 && comment.marker === '#!') {
    return (
      SHEBANG_FAMILIES.some((family) => families.has(family)) && SHEBANG_BODY.test(comment.body)
    );
  }
  if (comment.start !== comment.end) {
    return false;
  }
  if (VERSION_PIN.test(comment.body)) {
    return families.has('yaml') && comment.kind === 'line' && VERSION_PIN_LINE.test(comment.before);
  }
  return DIRECTIVES.some(
    ({ pattern, families: allowedIn }) =>
      pattern.test(comment.body) &&
      (allowedIn[0] === '*' || allowedIn.some((family) => families.has(family))),
  );
}

function isFullLine(comment) {
  return comment.before.trim() === '';
}

function groupComments(comments) {
  const groups = [];
  for (const comment of comments) {
    const last = groups[groups.length - 1];
    const previous = last?.items[last.items.length - 1];
    if (
      previous &&
      comment.kind === 'line' &&
      previous.kind === 'line' &&
      comment.start === previous.end + 1 &&
      isFullLine(comment) &&
      isFullLine(previous)
    ) {
      last.items.push(comment);
    } else {
      groups.push({ items: [comment] });
    }
  }
  for (const group of groups) {
    const bodies = group.items.map((comment) => comment.body).filter(Boolean);
    group.key = `${group.items[0].kind}:${bodies.join(' ')}`;
  }
  return groups;
}

function isLicenseGroup(group) {
  const [first] = group.items;
  if (first.start > LICENSE_HEADER_MAX_LINE || !LICENSE_START.test(first.body)) {
    return false;
  }
  if (first.kind !== 'line') {
    return group.items.length === 1 && first.lines.every((line) => LICENSE_LINE.test(line));
  }
  return group.items.every((comment) => comment.body === '' || LICENSE_LINE.test(comment.body));
}

function allowedComments(groups, families) {
  const allowed = new Set();
  for (const group of groups) {
    const license = isLicenseGroup(group);
    for (const comment of group.items) {
      const licenseLine =
        comment.kind === 'line' &&
        comment.start <= LICENSE_HEADER_MAX_LINE &&
        LICENSE_LINE.test(comment.body);
      if (license || licenseLine || isDirective(comment, families)) {
        allowed.add(comment);
      }
    }
  }
  return allowed;
}

function countKeys(groups) {
  const counts = new Map();
  for (const group of groups) {
    counts.set(group.key, (counts.get(group.key) ?? 0) + 1);
  }
  return counts;
}

export function findNewComments({
  filePath,
  headText,
  baseText,
  addedLines,
  removedElsewhere = new Map(),
}) {
  const head = extractComments(filePath, headText);
  if (!head) {
    return [];
  }
  const groups = groupComments(head);
  const allowed = allowedComments(groups, directiveFamilies(filePath));
  const available = baseText
    ? countKeys(groupComments(extractComments(filePath, baseText) ?? []))
    : new Map();
  const touchedLine = (comment) => {
    for (let line = comment.start; line <= comment.end; line += 1) {
      if (addedLines.has(line)) {
        return line;
      }
    }
    return null;
  };
  const isTouched = (group) => group.items.some((comment) => touchedLine(comment) !== null);
  for (const group of groups) {
    if (!isTouched(group) && (available.get(group.key) ?? 0) > 0) {
      available.set(group.key, available.get(group.key) - 1);
    }
  }
  const violations = [];
  for (const group of groups) {
    if (!isTouched(group)) {
      continue;
    }
    if ((available.get(group.key) ?? 0) > 0) {
      available.set(group.key, available.get(group.key) - 1);
      continue;
    }
    if ((removedElsewhere.get(group.key) ?? 0) > 0) {
      removedElsewhere.set(group.key, removedElsewhere.get(group.key) - 1);
      continue;
    }
    for (const comment of group.items) {
      const line = touchedLine(comment);
      if (line !== null && !allowed.has(comment)) {
        violations.push({ filePath, line, text: comment.body });
      }
    }
  }
  return violations;
}

export function parseAddedLines(diffText) {
  const added = new Set();
  for (const line of diffText.split('\n')) {
    const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (match) {
      const first = Number(match[1]);
      const count = match[2] === undefined ? 1 : Number(match[2]);
      for (let offset = 0; offset < count; offset += 1) {
        added.add(first + offset);
      }
    }
  }
  return added;
}

function git(args, input) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function gitShow(revision, filePath) {
  try {
    return git(['show', `${revision}:${filePath}`]);
  } catch {
    return null;
  }
}

function commentKeys(filePath, text) {
  if (text === null) {
    return new Map();
  }
  return countKeys(groupComments(extractComments(filePath, text) ?? []));
}

export function parseNameStatus(output) {
  const tokens = output.split('\0').filter(Boolean);
  const entries = [];
  for (let index = 0; index < tokens.length; ) {
    const status = tokens[index][0];
    if (status === 'R' || status === 'C') {
      entries.push({ status, oldPath: tokens[index + 1], path: tokens[index + 2] });
      index += 3;
    } else {
      entries.push({ status, oldPath: tokens[index + 1], path: tokens[index + 1] });
      index += 2;
    }
  }
  return entries;
}

export function parseGeneratedPaths(output) {
  const tokens = output.split('\0');
  const generated = new Set();
  for (let index = 0; index + 2 < tokens.length; index += 3) {
    if (tokens[index + 2] === 'set' || tokens[index + 2] === 'true') {
      generated.add(tokens[index]);
    }
  }
  return generated;
}

function findGeneratedPaths(paths, revision) {
  if (paths.length === 0) {
    return new Set();
  }
  const input = `${paths.join('\0')}\0`;
  const output = git(
    ['check-attr', '--source', revision, '-z', '--stdin', 'linguist-generated'],
    input,
  );
  return parseGeneratedPaths(output);
}

export function checkRange({ base, head }) {
  let mergeBase = base;
  try {
    mergeBase = git(['merge-base', base, head]).trim();
  } catch {
    mergeBase = base;
  }
  const entries = parseNameStatus(
    git(['diff', '--name-status', '-z', '--find-renames', '--diff-filter=AMRDT', mergeBase, head]),
  );
  const generated = findGeneratedPaths(
    [...new Set(entries.flatMap((entry) => [entry.oldPath, entry.path]))],
    mergeBase,
  );
  const targets = entries.filter((entry) => !generated.has(entry.path));
  const warnings = targets
    .filter(
      (entry) => entry.status !== 'D' && !isCheckedPath(entry.path) && !isSilentPath(entry.path),
    )
    .map((entry) => `경고: 검사하지 못한 파일 형식이라 건너뜀: ${entry.path}`);

  const removedElsewhere = new Map();
  for (const entry of targets) {
    if (!isCheckedPath(entry.oldPath)) {
      continue;
    }
    const before = commentKeys(entry.oldPath, gitShow(mergeBase, entry.oldPath));
    const after =
      entry.status === 'D' ? new Map() : commentKeys(entry.path, gitShow(head, entry.path));
    for (const [key, count] of before) {
      const gone = count - (after.get(key) ?? 0);
      if (gone > 0) {
        removedElsewhere.set(key, (removedElsewhere.get(key) ?? 0) + gone);
      }
    }
  }

  const violations = [];
  for (const entry of targets) {
    if (entry.status === 'D' || !isCheckedPath(entry.path)) {
      continue;
    }
    const headText = gitShow(head, entry.path);
    if (headText === null) {
      continue;
    }
    const pathspec = entry.status === 'R' ? [entry.oldPath, entry.path] : [entry.path];
    const diff = git([
      'diff',
      '--no-color',
      '--unified=0',
      '--find-renames',
      mergeBase,
      head,
      '--',
      ...pathspec,
    ]);
    violations.push(
      ...findNewComments({
        filePath: entry.path,
        headText,
        baseText: entry.status === 'A' ? null : gitShow(mergeBase, entry.oldPath),
        addedLines: parseAddedLines(diff),
        removedElsewhere,
      }),
    );
  }
  return { violations, warnings };
}

export function formatViolations(violations) {
  const lines = violations.map(
    (violation) => `${violation.filePath}:${violation.line}  새 주석: ${violation.text}`,
  );
  lines.push('', `이 PR이 주석 ${violations.length}개를 추가했습니다. ${GUIDANCE}`);
  return lines.join('\n');
}

export function parseArguments(argv, environment = process.env) {
  const options = {
    base: environment.COMMENT_CHECK_BASE || 'origin/main',
    head: environment.COMMENT_CHECK_HEAD || 'HEAD',
  };
  for (let index = 0; index < argv.length; index += 2) {
    if (argv[index] === '--base' && argv[index + 1]) {
      options.base = argv[index + 1];
    } else if (argv[index] === '--head' && argv[index + 1]) {
      options.head = argv[index + 1];
    } else {
      throw new Error('Usage: check-no-new-comments.mjs [--base <ref>] [--head <ref>]');
    }
  }
  return options;
}

function main() {
  const { violations, warnings } = checkRange(parseArguments(process.argv.slice(2)));
  for (const warning of warnings) {
    console.error(warning);
  }
  if (violations.length > 0) {
    console.error(formatViolations(violations));
    process.exitCode = 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
