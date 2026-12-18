import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const eslint = new ESLint({ cwd: repositoryRoot });

async function errorsFor(source, filePath) {
  const [result] = await eslint.lintText(source, { filePath });
  assert.ok(result);
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
  return result.messages
    .filter(({ severity }) => severity === 2)
    .map(({ ruleId, message }) => ({ ruleId, message }));
}

function ruleErrors(errors, ruleId) {
  return errors.filter((error) => error.ruleId === ruleId);
}

const noRestrictedSyntaxRule = 'no-restricted-syntax';

describe('GraphQL schema rules', () => {
  const graphqlFile = 'apps/api/src/graphql/resolvers/example/field.ts';

  it('rejects raw t.input.id', async () => {
    const errors = await errorsFor('t.input.id({ required: true });', graphqlFile);

    assert.equal(ruleErrors(errors, noRestrictedSyntaxRule).length, 1);
  });

  it('accepts t.input.globalID', async () => {
    const errors = await errorsFor(
      't.input.globalID({ for: PostRef, required: true });',
      graphqlFile,
    );

    assert.deepEqual(ruleErrors(errors, noRestrictedSyntaxRule), []);
  });

  it('rejects builder.enumType outside enums.ts', async () => {
    const errors = await errorsFor("builder.enumType('Color', { values: ['red'] });", graphqlFile);

    assert.equal(ruleErrors(errors, noRestrictedSyntaxRule).length, 1);
  });

  it('accepts builder.enumType in enums.ts', async () => {
    const errors = await errorsFor(
      "builder.enumType('Color', { values: ['red'] });",
      'apps/api/src/graphql/enums.ts',
    );

    assert.deepEqual(ruleErrors(errors, noRestrictedSyntaxRule), []);
  });
});

describe('packages/core entry-point imports', () => {
  it('rejects entry-point package imports in core non-test code', async () => {
    const errors = await errorsFor(
      "import { app } from '@kosmo/api';\nexport const x = app;",
      'packages/core/services/example.ts',
    );

    assert.equal(ruleErrors(errors, '@typescript-eslint/no-restricted-imports').length, 1);
  });

  it('reports entry-point and relations imports in core non-test code', async () => {
    const errors = await errorsFor(
      "import { relations } from 'drizzle-orm';\nimport { app } from '@kosmo/api';\nexport const x = [relations, app];",
      'packages/core/services/example.ts',
    );

    assert.equal(ruleErrors(errors, '@typescript-eslint/no-restricted-imports').length, 2);
  });

  it('rejects entry-point package imports in core test code', async () => {
    const errors = await errorsFor(
      "import { app } from '@kosmo/worker/main';\nexport const x = app;",
      'packages/core/services/example.test.ts',
    );

    assert.equal(ruleErrors(errors, '@typescript-eslint/no-restricted-imports').length, 1);
  });

  it('accepts core-internal imports', async () => {
    const errors = await errorsFor(
      "import { isUniqueViolation } from '@kosmo/core/db';\nexport const x = isUniqueViolation;",
      'packages/core/services/example.ts',
    );

    assert.deepEqual(ruleErrors(errors, '@typescript-eslint/no-restricted-imports'), []);
  });
});

describe('no-restricted-properties rules', () => {
  it('rejects db.query in non-test code', async () => {
    const errors = await errorsFor(
      'export const user = await db.query.user.findFirst();',
      'apps/api/src/example.ts',
    );

    assert.equal(ruleErrors(errors, 'no-restricted-properties').length, 1);
  });

  it('accepts db.select in non-test code', async () => {
    const errors = await errorsFor(
      'export const user = await db.select().from(users);',
      'apps/api/src/example.ts',
    );

    assert.deepEqual(ruleErrors(errors, 'no-restricted-properties'), []);
  });

  it('allows db.query in test files', async () => {
    const errors = await errorsFor(
      'export const user = await db.query.user.findFirst();',
      'apps/api/src/example.test.ts',
    );

    assert.deepEqual(ruleErrors(errors, 'no-restricted-properties'), []);
  });

  it('rejects flushdb in test files', async () => {
    const errors = await errorsFor('await redis.flushdb();', 'apps/api/src/example.test.ts');

    assert.equal(ruleErrors(errors, 'no-restricted-properties').length, 1);
  });

  it('rejects flushall in non-test code', async () => {
    const errors = await errorsFor('await redis.flushall();', 'apps/worker/src/example.ts');

    assert.equal(ruleErrors(errors, 'no-restricted-properties').length, 1);
  });

  it('accepts a targeted key delete', async () => {
    const errors = await errorsFor('await redis.del(key);', 'apps/api/src/example.ts');

    assert.deepEqual(ruleErrors(errors, 'no-restricted-properties'), []);
  });
});

describe('pre-existing selectors in overlapping files', () => {
  it('keeps the icon contract import rule in apps/app/src', async () => {
    const errors = await errorsFor(
      "import { createLucideIcon } from 'lucide-react-native';\nexport const Icon = createLucideIcon('x', []);",
      'apps/app/src/components/Foo.tsx',
    );

    assert.equal(ruleErrors(errors, 'no-restricted-imports').length, 1);
  });

  it('keeps the icon SVG selector in apps/app/src', async () => {
    const errors = await errorsFor(
      'export const Foo = () => <svg />;',
      'apps/app/src/components/Foo.tsx',
    );

    assert.equal(ruleErrors(errors, noRestrictedSyntaxRule).length, 1);
  });

  it('keeps the e2e waitForTimeout selector in files covered by the repo flush rule', async () => {
    const errors = await errorsFor(
      'export async function run(page) {\n  await page.waitForTimeout(100);\n}',
      'apps/web/e2e/example.spec.ts',
    );

    assert.equal(ruleErrors(errors, noRestrictedSyntaxRule).length, 1);
  });
});

describe('local/no-new-comments', () => {
  const rule = 'local/no-new-comments';
  const strict = new ESLint({
    cwd: repositoryRoot,
    overrideConfigFile: 'eslint.comments.config.mjs',
    overrideConfig: { linterOptions: { noInlineConfig: true } },
  });

  it('rejects a directive that disables the rule', async () => {
    const [result] = await strict.lintText('/* eslint-disable local/no-new-comments */\n', {
      filePath: 'scripts/example.mjs',
    });
    assert.equal(result.messages.filter(({ ruleId }) => ruleId === rule).length, 1);
  });

  it('rejects prose that only starts like a directive', async () => {
    const errors = await errorsFor('// eslint-ish note\nexport {};\n', 'scripts/example.mjs');
    assert.equal(ruleErrors(errors, rule).length, 1);
  });

  it('accepts ponytail markers and @deprecated', async () => {
    const source =
      '// shortcut: bounded, raise when needed\n/** @deprecated use y */\nexport const x = 1;\n';
    assert.deepEqual(ruleErrors(await errorsFor(source, 'scripts/example.mjs'), rule), []);
  });

  it('checks .mts files', async () => {
    const errors = await errorsFor('// why\nexport {};\n', 'scripts/example.mts');
    assert.equal(ruleErrors(errors, rule).length, 1);
  });

  it('keeps a line break where a block comment had one', async () => {
    const fixing = new ESLint({ cwd: repositoryRoot, fix: true });
    const [result] = await fixing.lintText('export const f = () => {\n  return /*\n*/ 42;\n};\n', {
      filePath: 'scripts/example.mjs',
    });
    assert.match(result.output, /return\s*\n\s*42/);
  });
});
