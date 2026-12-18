import { execFileSync } from 'node:child_process';

const LANGUAGES = ['TypeScript', 'Tsx', 'JavaScript', 'Yaml', 'Css', 'Html', 'Ruby', 'Bash'];
const RULES = LANGUAGES.map((l) => `id: ${l}\nlanguage: ${l}\nrule:\n  kind: comment`).join(
  '\n---\n',
);
const SKIPPED = /^apps\/helm\/templates\/|\.(?:md|mdx|lock)$/;
const ALLOWED = new RegExp(
  '^(?:#!|(?:\\/\\/|\\/\\*|#|<!--)\\s*(?:eslint(?:-disable|-enable|\\s)|@ts-(?:expect-error|ignore|nocheck)|nosemgrep|kosmo-share-metadata:|v\\d+(?:\\.\\d+)*$))',
);
const squash = (text) => text.replace(/\s+/g, ' ').trim();
const git = (...args) =>
  execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });

export function findNewComments(base) {
  const mergeBase = git('merge-base', base, 'HEAD').trim();
  const added = new Map();
  const oldPath = new Map();
  let file;
  for (const line of git('diff', '-M', '-U0', '--diff-filter=AMR', `${mergeBase}...HEAD`).split(
    '\n',
  )) {
    if (line.startsWith('--- ')) {
      file = { old: line.slice(4).replace(/^a\//, '').split('\t')[0] };
    } else if (line.startsWith('+++ ')) {
      file.path = line.slice(4).replace(/^b\//, '').split('\t')[0];
      oldPath.set(file.path, file.old);
      added.set(file.path, new Set());
    } else if (line.startsWith('@@')) {
      const [, start, count = 1] = /\+(\d+)(?:,(\d+))?/.exec(line);
      for (let i = 0; i < Number(count); i += 1) {
        added.get(file.path).add(Number(start) + i);
      }
    }
  }
  const paths = [...added.keys()].filter((path) => !SKIPPED.test(path));
  if (paths.length === 0) {
    return [];
  }
  const found = execFileSync(
    'npx',
    [
      '-y',
      '-p',
      '@ast-grep/cli@0.51.4',
      'ast-grep',
      'scan',
      '--inline-rules',
      RULES,
      '--json=stream',
      ...paths,
    ],
    { encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  const baseText = new Map();
  const existed = (path, text) => {
    if (!baseText.has(path)) {
      const old = oldPath.get(path);
      baseText.set(path, old === '/dev/null' ? '' : squash(git('show', `${mergeBase}:${old}`)));
    }
    return baseText.get(path).includes(squash(text));
  };
  return found
    .split('\n')
    .filter(Boolean)
    .map((row) => JSON.parse(row))
    .filter(({ file: path, range, text }) => {
      const lines = Array.from(
        { length: range.end.line - range.start.line + 1 },
        (_, i) => range.start.line + 1 + i,
      );
      return (
        lines.some((n) => added.get(path).has(n)) && !ALLOWED.test(text) && !existed(path, text)
      );
    })
    .map(({ file: path, range, text }) => `${path}:${range.start.line + 1} ${text.split('\n')[0]}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const index = process.argv.indexOf('--base');
  const violations = findNewComments(index > 0 ? process.argv[index + 1] : 'origin/main');
  if (violations.length > 0) {
    console.error(
      `새 주석을 추가할 수 없다. 이유는 코드 주석 대신 PR 본문에 적는다.\n${violations.join('\n')}`,
    );
    process.exit(1);
  }
}
