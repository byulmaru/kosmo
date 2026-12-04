import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = process.env.MD_LINKS_ROOT
  ? path.resolve(process.env.MD_LINKS_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// pnpm lint:docs (scripts/check-docs.mjs) already checks these paths with anchors.
const EXCLUDED_PREFIXES = [
  'openspec/changes/archive/',
  'docs/',
  'memory/',
  'AGENTS.md',
  'CLAUDE.md',
];
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
// Matches [text](target), ![alt](target) and [text](target "title").
const INLINE_LINK = /\]\(\s*<?([^)\s>]*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const EXTERNAL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

// Returns [{ line, target }] for inline links outside fenced code blocks. Inline code spans are
// removed first so that `[x](y)` written as code is not treated as a link.
export function extractMarkdownLinks(markdown) {
  const links = [];
  let openFence = null;
  const lines = markdown.split(/\r?\n/);
  lines.forEach((text, index) => {
    if (openFence) {
      // A closing fence uses the same character, is at least as long, and has no info string.
      const closing = FENCE_CLOSE.exec(text);
      if (closing && closing[1][0] === openFence.marker && closing[1].length >= openFence.length) {
        openFence = null;
      }
      return;
    }
    const fence = FENCE_OPEN.exec(text);
    if (fence) {
      openFence = { marker: fence[1][0], length: fence[1].length };
      return;
    }
    const visible = text.replace(/`[^`]*`/g, '');
    for (const match of visible.matchAll(INLINE_LINK)) {
      links.push({ line: index + 1, target: match[1] });
    }
  });
  return links;
}

// Returns the repository-relative path a link points to, or null when it is not a local file link.
export function localLinkPath(target) {
  if (
    !target ||
    target.startsWith('#') ||
    target.startsWith('//') ||
    EXTERNAL_SCHEME.test(target)
  ) {
    return null;
  }
  const withoutAnchor = target.split('#')[0].split('?')[0];
  if (!withoutAnchor) {
    return null;
  }
  try {
    return decodeURIComponent(withoutAnchor);
  } catch {
    return withoutAnchor;
  }
}

function resolveRepositoryPath(documentPath, linkPath) {
  if (linkPath.startsWith('/')) {
    return path.posix.normalize(linkPath.slice(1));
  }
  return path.posix.normalize(path.posix.join(path.posix.dirname(documentPath), linkPath));
}

export function isExcludedDocument(documentPath) {
  return EXCLUDED_PREFIXES.some((prefix) => documentPath.startsWith(prefix));
}

// documents: [{ path, markdown }] with repository-relative POSIX paths.
// exists(repositoryPath) decides whether a resolved file or directory exists.
export function findBrokenLinks(documents, exists) {
  const broken = [];
  for (const { path: documentPath, markdown } of documents) {
    if (isExcludedDocument(documentPath)) {
      continue;
    }
    for (const { line, target } of extractMarkdownLinks(markdown)) {
      const linkPath = localLinkPath(target);
      if (linkPath === null) {
        continue;
      }
      const resolved = resolveRepositoryPath(documentPath, linkPath);
      if (!exists(resolved)) {
        broken.push({ file: documentPath, line, target: linkPath });
      }
    }
  }
  return broken;
}

export function brokenLinkKey({ file, target }) {
  return `${file}\t${target}`;
}

export function parseBaseline(text) {
  const entries = JSON.parse(text);
  if (
    !Array.isArray(entries) ||
    !entries.every((entry) => typeof entry?.file === 'string' && typeof entry?.target === 'string')
  ) {
    throw new Error('Baseline must be an array of { "file", "target" } objects.');
  }
  return entries;
}

export function splitByBaseline(broken, baselineEntries) {
  const known = new Set(baselineEntries.map(brokenLinkKey));
  const current = new Set(broken.map(brokenLinkKey));
  return {
    newBroken: broken.filter((entry) => !known.has(brokenLinkKey(entry))),
    fixed: baselineEntries.filter((entry) => !current.has(brokenLinkKey(entry))),
  };
}

function git(args) {
  return execFileSync('git', args, {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function trackedMarkdownFiles() {
  return git(['ls-files', '-z', '--', '*.md'])
    .split('\0')
    .filter(Boolean)
    .filter((file) => !isExcludedDocument(file));
}

function parseArguments(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--baseline' || flag === '--write-baseline') {
      options[flag.slice(2)] = argv[index + 1];
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${flag}`);
    }
  }
  return options;
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const documents = trackedMarkdownFiles().map((file) => ({
    path: file,
    markdown: readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8'),
  }));
  const exists = (repositoryPath) => existsSync(path.join(REPOSITORY_ROOT, repositoryPath));
  const broken = findBrokenLinks(documents, exists).sort(
    (a, b) => brokenLinkKey(a).localeCompare(brokenLinkKey(b)) || a.line - b.line,
  );

  if (options['write-baseline']) {
    const entries = [
      ...new Map(
        broken.map((entry) => [brokenLinkKey(entry), { file: entry.file, target: entry.target }]),
      ).values(),
    ];
    writeFileSync(options['write-baseline'], `${JSON.stringify(entries, null, 2)}\n`);
    console.log(`Wrote ${entries.length} broken link(s) to ${options['write-baseline']}.`);
    return;
  }

  const baseline = options.baseline ? parseBaseline(readFileSync(options.baseline, 'utf8')) : [];
  const { newBroken, fixed } = splitByBaseline(broken, baseline);
  if (fixed.length) {
    console.log(
      `Baseline entries no longer broken (remove them from the baseline): ${fixed.length}`,
    );
    for (const entry of fixed) {
      console.log(`  ${entry.file} -> ${entry.target}`);
    }
  }
  const known = broken.length - newBroken.length;
  if (newBroken.length) {
    const lines = newBroken.map((entry) => `  ${entry.file}:${entry.line} -> ${entry.target}`);
    throw new Error(`${newBroken.length} broken relative markdown link(s):\n${lines.join('\n')}`);
  }
  console.log(
    `Markdown link check passed (${documents.length} files, ${known} known broken link(s) in baseline).`,
  );
}

function isEntryPoint() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  try {
    main();
  } catch (error) {
    console.error(`Markdown link check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
