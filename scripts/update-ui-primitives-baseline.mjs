import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { primitivesOnlyFiles, primitivesOnlyIgnores } from '../eslint.config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselineFile = path.join(root, 'scripts/ui-primitives-baseline.json');
const RULE_ID = 'ui-contract/primitives-only';
const CATEGORIES = ['raw-primitive', 'visual-style', 'raw-icon'];
const bootstrap = process.argv.includes('--bootstrap');
// 새 범주는 baseline에 한 번도 없을 때만 추가한다. 그 뒤로는 일반 규칙으로 줄이기만 한다.
const addCategoryIndex = process.argv.indexOf('--add-category');
const addCategory = addCategoryIndex === -1 ? undefined : process.argv[addCategoryIndex + 1];

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (bootstrap && existsSync(baselineFile)) {
  fail('--bootstrap는 baseline 파일이 아직 없을 때만 쓸 수 있다.');
}
if (!bootstrap && !existsSync(baselineFile)) {
  fail('baseline 파일이 없다. 최초 생성은 --bootstrap으로 한다.');
}
if (addCategoryIndex !== -1) {
  if (bootstrap) {
    fail('--add-category와 --bootstrap은 함께 쓸 수 없다.');
  }
  if (!CATEGORIES.includes(addCategory)) {
    fail(`--add-category는 ${CATEGORIES.join(', ')} 중 하나여야 한다.`);
  }
  const existing = JSON.parse(readFileSync(baselineFile, 'utf8')).files ?? {};
  if (Object.values(existing).some((byCategory) => addCategory in byCategory)) {
    fail(`${addCategory}는 이미 baseline에 있다. 새 범주만 추가할 수 있다.`);
  }
}

// 빈 baseline을 주입하면 규칙이 대상 파일의 모든 건을 보고하므로 보고 개수가 곧 현재 건수다.
const eslint = new ESLint({
  cwd: root,
  overrideConfig: {
    files: primitivesOnlyFiles,
    ignores: primitivesOnlyIgnores,
    rules: { [RULE_ID]: ['error', { baseline: { version: 1, files: {} } }] },
  },
});
const counts = {};
for (const result of await eslint.lintFiles(['apps/app/src'])) {
  for (const message of result.messages) {
    if (message.fatal) {
      fail(`${result.filePath}: ${message.message}`);
    }
    if (message.ruleId !== RULE_ID) {
      continue;
    }
    const category = CATEGORIES.find((name) => message.message.startsWith(`${name} `));
    if (!category) {
      fail(`알 수 없는 보고: ${message.message}`);
    }
    const file = path.relative(root, result.filePath).replaceAll(path.sep, '/');
    counts[file] ??= {};
    counts[file][category] = (counts[file][category] ?? 0) + 1;
  }
}

const files = Object.fromEntries(
  Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
);

if (!bootstrap) {
  const previous = JSON.parse(readFileSync(baselineFile, 'utf8')).files ?? {};
  const increases = [];
  for (const [file, byCategory] of Object.entries(files)) {
    for (const category of CATEGORIES) {
      if (category === addCategory) {
        continue;
      }
      const next = byCategory[category] ?? 0;
      const before = previous[file]?.[category] ?? 0;
      if (next > before) {
        increases.push(`${file} ${category}: ${before} -> ${next}`);
      }
    }
  }
  if (increases.length > 0) {
    fail(`baseline은 늘릴 수 없다. 아무것도 쓰지 않았다.\n${increases.join('\n')}`);
  }
}

writeFileSync(baselineFile, `${JSON.stringify({ version: 1, files }, null, 2)}\n`);
console.log(
  `${path.relative(root, baselineFile)}: ${Object.keys(files).length}개 파일을 기록했다.`,
);
