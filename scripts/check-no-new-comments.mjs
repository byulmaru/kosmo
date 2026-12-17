import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isScalar, parseDocument, Parser as YamlParser, visit } from 'yaml';

const GUIDANCE = '주석 대신 이유는 PR 본문에 적는다.';

const DOCUMENT_EXTENSIONS = new Set(['.md', '.mdx', '.txt', '.rst', '.patch', '.lock', '.pem']);
const GENERATED_PATH =
  /(^|\/)(\.agents\/skills|\.codex\/skills|pnpm-lock\.yaml|schema\.graphql|\.terraform\.lock\.hcl|__generated__|vendor|node_modules)(\/|$)|\.generated\.|\.snap$/;

const DIRECTIVE =
  /^(?:eslint-(?:disable|enable|env)\b|eslint\s+[\w/@-]+:|@ts-(?:expect-error|ignore|check|nocheck)\b|prettier-ignore|biome-ignore\b|svelte-ignore\b|shellcheck\b|yaml-language-server:|syntax=|escape=|check=|tflint-ignore|nosemgrep|nosec\b|trivy:ignore|checkov:skip|rubocop:(?:disable|enable|todo)\b|frozen_string_literal:|typed:|coding[:=]|encoding:|istanbul ignore|c8 ignore|v8 ignore|@vitest-environment|@jest-environment|@jsxImportSource|@jsx\b|@refresh\b|@flow\b|@preserve|@license|@__PURE__|@__NO_SIDE_EFFECTS__|#__PURE__|webpackIgnore|vite-ignore|noinspection|@type\b|v?\d+(?:\.\d+)*$|@deprecated\b|@generated\b|@end\b|kosmo:transaction (?:on|off)$|kosmo-share-metadata:(?:start|end)$|@satisfies\b|@typedef\b|<reference\s|>\s*statement-breakpoint)/;
const LICENSE = /copyright|spdx-license-identifier|licensed under|permission is hereby granted/i;
const LICENSE_HEADER_MAX_LINE = 5;

const SHELL = {
  lineMarks: ['#'],
  hashWordStart: true,
  backslashOutside: true,
  dollarBrace: true,
  heredoc: true,
  quotes: [
    { open: "'", escape: false, multiline: true },
    { open: '"', escape: true, multiline: true },
  ],
};
const RUBY = {
  lineMarks: ['#'],
  rubyBlock: true,
  regexLiteral: true,
  backslashOutside: true,
  heredoc: true,
  quotes: [
    { open: "'", escape: true, multiline: true },
    { open: '"', escape: true, multiline: true, interpolation: '#{' },
    { open: '`', escape: true, multiline: true, interpolation: '#{' },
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
  quotes: [{ open: '"', escape: true, interpolation: ['${', '%{'], dollarEscape: true }],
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
  ['Dockerfile', { scan: LINE_START_HASH }],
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
  ['.tpl', { goTemplate: true }],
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

function makeComment(text, toLine, start, end, kind) {
  const raw = text.slice(start, end);
  return {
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
      if (text[cursor] !== ' ' && text[cursor] !== '\t') {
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
      if (text.startsWith(quote.open, position)) {
        if (quote.doubling && text.startsWith(quote.open, position + quote.open.length)) {
          position += quote.open.length * 2;
          continue;
        }
        position += quote.open.length;
        return;
      }
      const interpolations = [quote.interpolation ?? []].flat();
      const opener = interpolations.find((token) => text.startsWith(token, position));
      if (opener) {
        position += opener.length;
        readCode(true);
        continue;
      }
      position += 1;
    }
  }

  function skipDollarBrace() {
    let depth = 0;
    while (position < length) {
      const character = text[position];
      position += 1;
      if (character === '{') {
        depth += 1;
      } else if (character === '}') {
        depth -= 1;
        if (depth === 0) {
          return;
        }
      }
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
    const match = /^<<(-|~)?[ \t]*(['"]?)([A-Za-z_]\w*)\2/.exec(
      text.slice(position, position + 80),
    );
    if (!match) {
      return false;
    }
    if (config.rubyBlock && !/^[A-Z_]/.test(match[3])) {
      return false;
    }
    pendingHeredocs.push({ word: match[3], indented: Boolean(match[1]) });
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

  function readCode(untilBrace) {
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
      if (untilBrace) {
        if (character === '{') {
          depth += 1;
        } else if (character === '}') {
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
      if (config.dollarBrace && text.startsWith('${', position)) {
        position += 1;
        skipDollarBrace();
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

  readCode(false);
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
    Pair(_, pair) {
      const key = isScalar(pair.key) ? pair.key.value : undefined;
      const value = pair.value;
      if (
        (key === 'run' || key === 'script') &&
        isScalar(value) &&
        typeof value.value === 'string' &&
        value.range
      ) {
        const found =
          key === 'script'
            ? tsComments(value.value, ts.ScriptKind.JS, 'script.js')
            : scanText(value.value, SHELL);
        const isLiteral = value.type === 'BLOCK_LITERAL';
        const firstLine = toLine(value.range[0]);
        const lastLine = toLine(Math.max(value.range[0], value.range[1] - 1));
        for (const comment of found) {
          comments.push({
            ...comment,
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
  return text.replace(/\{\{-?[\s\S]*?-?\}\}/g, (action) => {
    const whole = new RegExp(
      `(^|\\n)[ \\t]*${action.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[ \\t]*(?=\\r?\\n|$)`,
    );
    return whole.test(text) ? action.replace(/[^\r\n]/g, ' ') : action.replace(/[^\r\n]/g, 'x');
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
  const extension = path.posix.extname(filePath);
  if (DOCUMENT_EXTENSIONS.has(extension) || GENERATED_PATH.test(filePath)) {
    return false;
  }
  return BASENAME_KINDS.has(path.posix.basename(filePath)) || EXTENSION_KINDS.has(extension);
}

export function extractComments(filePath, text) {
  if (!isCheckedPath(filePath)) {
    return null;
  }
  const basename = path.posix.basename(filePath);
  const kind = BASENAME_KINDS.get(basename) ?? EXTENSION_KINDS.get(path.posix.extname(filePath));
  const isHelm = filePath.startsWith('apps/helm/templates/') || kind.goTemplate;
  let comments;
  if (kind.ts !== undefined) {
    comments = tsComments(text, kind.ts, basename);
  } else if (kind.scan) {
    comments = scanText(text, kind.scan);
  } else if (kind.yaml) {
    const masked = isHelm ? maskGoTemplateActions(text) : text;
    comments = [
      ...yamlComments(masked),
      ...(isHelm ? goTemplateComments(text) : []),
      ...(filePath.startsWith('.github/workflows/') ? workflowRunComments(text) : []),
    ];
  } else if (kind.goTemplate) {
    comments = goTemplateComments(text);
  } else {
    comments = markupComments(text, basename);
  }
  return comments.sort((first, second) => first.start - second.start);
}

function isDirective(comment) {
  if (comment.start === 1 && /^!/.test(comment.body)) {
    return true;
  }
  return DIRECTIVE.test(comment.body);
}

function allowedLines(comments) {
  const allowed = new Set();
  comments.forEach((comment) => {
    if (isDirective(comment)) {
      allowed.add(comment);
    }
  });
  let groupStart = 0;
  while (groupStart < comments.length) {
    let groupEnd = groupStart;
    while (
      groupEnd + 1 < comments.length &&
      comments[groupEnd + 1].start <= comments[groupEnd].end + 1 &&
      comments[groupEnd + 1].kind === comments[groupStart].kind
    ) {
      groupEnd += 1;
    }
    const group = comments.slice(groupStart, groupEnd + 1);
    if (
      group[0].start <= LICENSE_HEADER_MAX_LINE &&
      LICENSE.test(group.map((comment) => comment.body).join(' '))
    ) {
      group.forEach((comment) => allowed.add(comment));
    }
    groupStart = groupEnd + 1;
  }
  return allowed;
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
  const allowed = allowedLines(head);
  const available = new Map();
  if (baseText) {
    for (const comment of extractComments(filePath, baseText) ?? []) {
      const baseKey = `${comment.kind}:${comment.body}`;
      available.set(baseKey, (available.get(baseKey) ?? 0) + 1);
    }
  }
  const touchedLine = (comment) => {
    for (let line = comment.start; line <= comment.end; line += 1) {
      if (addedLines.has(line)) {
        return line;
      }
    }
    return null;
  };
  const key = (comment) => `${comment.kind}:${comment.body}`;
  for (const comment of head) {
    if (touchedLine(comment) === null && available.has(key(comment))) {
      available.set(key(comment), available.get(key(comment)) - 1);
    }
  }
  const violations = [];
  for (const comment of head) {
    const touched = touchedLine(comment);
    if (touched === null || comment.body === '' || allowed.has(comment)) {
      continue;
    }
    const commentKey = key(comment);
    if ((available.get(commentKey) ?? 0) > 0) {
      available.set(commentKey, available.get(commentKey) - 1);
      continue;
    }
    if ((removedElsewhere.get(commentKey) ?? 0) > 0) {
      removedElsewhere.set(commentKey, removedElsewhere.get(commentKey) - 1);
      continue;
    }
    violations.push({ filePath, line: touched, text: comment.body });
  }
  return violations;
}

export function parseUnifiedDiff(diffText) {
  const files = new Map();
  let current = null;
  let oldPath = null;
  let inHunk = false;
  for (const line of diffText.split('\n')) {
    if (line.startsWith('diff --git ')) {
      current = null;
      oldPath = null;
      inHunk = false;
    } else if (inHunk && !line.startsWith('@@')) {
      continue;
    } else if (line.startsWith('rename from ')) {
      oldPath = line.slice('rename from '.length);
    } else if (line.startsWith('+++ ')) {
      const target = line.slice(4).replace(/\t.*$/, '');
      if (target === '/dev/null') {
        current = null;
      } else {
        const filePath = target.replace(/^b\//, '').replace(/^"|"$/g, '');
        current = { oldPath: oldPath ?? filePath, added: new Set() };
        files.set(filePath, current);
      }
    } else if (line.startsWith('@@')) {
      inHunk = true;
      if (!current) {
        continue;
      }
      const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (match) {
        const first = Number(match[1]);
        const count = match[2] === undefined ? 1 : Number(match[2]);
        for (let offset = 0; offset < count; offset += 1) {
          current.added.add(first + offset);
        }
      }
    }
  }
  return files;
}

function git(args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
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
  const keys = new Map();
  if (text === null) {
    return keys;
  }
  for (const comment of extractComments(filePath, text) ?? []) {
    const key = `${comment.kind}:${comment.body}`;
    keys.set(key, (keys.get(key) ?? 0) + 1);
  }
  return keys;
}

function collectRemovedComments({ mergeBase, head }) {
  const removed = new Map();
  const paths = git([
    '-c',
    'core.quotepath=off',
    'diff',
    '--name-only',
    '--no-renames',
    mergeBase,
    head,
  ])
    .split('\n')
    .filter((filePath) => filePath && isCheckedPath(filePath));
  for (const filePath of paths) {
    const before = commentKeys(filePath, gitShow(mergeBase, filePath));
    const after = commentKeys(filePath, gitShow(head, filePath));
    for (const [key, count] of before) {
      const gone = count - (after.get(key) ?? 0);
      if (gone > 0) {
        removed.set(key, (removed.get(key) ?? 0) + gone);
      }
    }
  }
  return removed;
}

export function checkRange({ base, head }) {
  let mergeBase = base;
  try {
    mergeBase = git(['merge-base', base, head]).trim();
  } catch {
    mergeBase = base;
  }
  const diff = git([
    '-c',
    'core.quotepath=off',
    'diff',
    '--no-color',
    '--unified=0',
    '--find-renames',
    '--diff-filter=AMR',
    mergeBase,
    head,
  ]);
  const removedElsewhere = collectRemovedComments({ mergeBase, head });
  const violations = [];
  for (const [filePath, info] of parseUnifiedDiff(diff)) {
    if (!isCheckedPath(filePath)) {
      continue;
    }
    const headText = gitShow(head, filePath);
    if (headText === null) {
      continue;
    }
    violations.push(
      ...findNewComments({
        filePath,
        headText,
        baseText: gitShow(mergeBase, info.oldPath),
        addedLines: info.added,
        removedElsewhere,
      }),
    );
  }
  return violations;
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
  const violations = checkRange(parseArguments(process.argv.slice(2)));
  if (violations.length > 0) {
    console.error(formatViolations(violations));
    process.exitCode = 1;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
