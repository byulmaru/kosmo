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

const uniqueViolationRule = 'no-restricted-syntax';

describe('unique violation code', () => {
  it('rejects a direct 23505 comparison in non-test core code', async () => {
    const errors = await errorsFor(
      "if (error.code === '23505') throw error;",
      'packages/core/services/example.ts',
    );

    assert.equal(ruleErrors(errors, uniqueViolationRule).length, 1);
  });

  it('accepts the isUniqueViolation helper', async () => {
    const errors = await errorsFor(
      "import { isUniqueViolation } from '@kosmo/core/db';\nif (isUniqueViolation(error)) throw error;",
      'packages/core/services/example.ts',
    );

    assert.deepEqual(ruleErrors(errors, uniqueViolationRule), []);
  });

  it('allows the literal in test files', async () => {
    const errors = await errorsFor(
      "if (error.code === '23505') throw error;",
      'packages/core/services/example.test.ts',
    );

    assert.deepEqual(ruleErrors(errors, uniqueViolationRule), []);
  });

  it('allows the literal in the canonical helper module', async () => {
    const errors = await errorsFor("export const code = '23505';", 'packages/core/db/utils.ts');

    assert.deepEqual(ruleErrors(errors, uniqueViolationRule), []);
  });

  it('keeps the icon SVG selector alongside the unique violation selector in apps/app/src', async () => {
    const errors = await errorsFor(
      "export const Foo = () => <svg />;\nexport const code = '23505';",
      'apps/app/src/components/Foo.tsx',
    );

    assert.equal(ruleErrors(errors, uniqueViolationRule).length, 2);
  });
});

describe('GraphQL schema rules', () => {
  const graphqlFile = 'apps/api/src/graphql/resolvers/example/field.ts';

  it('rejects nullable: false', async () => {
    const errors = await errorsFor(
      "t.string({ nullable: false, resolve: () => 'x' });",
      graphqlFile,
    );

    assert.equal(ruleErrors(errors, uniqueViolationRule).length, 1);
  });

  it('accepts a field without the nullable option', async () => {
    const errors = await errorsFor("t.string({ resolve: () => 'x' });", graphqlFile);

    assert.deepEqual(ruleErrors(errors, uniqueViolationRule), []);
  });

  it('rejects raw t.input.id', async () => {
    const errors = await errorsFor('t.input.id({ required: true });', graphqlFile);

    assert.equal(ruleErrors(errors, uniqueViolationRule).length, 1);
  });

  it('accepts t.input.globalID', async () => {
    const errors = await errorsFor(
      't.input.globalID({ for: PostRef, required: true });',
      graphqlFile,
    );

    assert.deepEqual(ruleErrors(errors, uniqueViolationRule), []);
  });

  it('rejects builder.enumType outside enums.ts', async () => {
    const errors = await errorsFor("builder.enumType('Color', { values: ['red'] });", graphqlFile);

    assert.equal(ruleErrors(errors, uniqueViolationRule).length, 1);
  });

  it('accepts builder.enumType in enums.ts', async () => {
    const errors = await errorsFor(
      "builder.enumType('Color', { values: ['red'] });",
      'apps/api/src/graphql/enums.ts',
    );

    assert.deepEqual(ruleErrors(errors, uniqueViolationRule), []);
  });
});

describe('Drizzle relations import', () => {
  it('rejects relations imports in core non-test code', async () => {
    const errors = await errorsFor(
      "import { relations } from 'drizzle-orm';\nexport const x = relations;",
      'packages/core/db/schema/example.ts',
    );

    assert.equal(ruleErrors(errors, '@typescript-eslint/no-restricted-imports').length, 1);
  });

  it('rejects relations imports outside core', async () => {
    const errors = await errorsFor(
      "import { relations } from 'drizzle-orm';\nexport const x = relations;",
      'apps/api/src/example.ts',
    );

    assert.equal(ruleErrors(errors, '@typescript-eslint/no-restricted-imports').length, 1);
  });

  it('accepts relations imports in test files', async () => {
    const errors = await errorsFor(
      "import { relations } from 'drizzle-orm';\nexport const x = relations;",
      'apps/api/src/example.test.ts',
    );

    assert.deepEqual(ruleErrors(errors, '@typescript-eslint/no-restricted-imports'), []);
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

  it('keeps the e2e waitForTimeout selector in files covered by the repo flush rule', async () => {
    const errors = await errorsFor(
      'export async function run(page) {\n  await page.waitForTimeout(100);\n}',
      'apps/web/e2e/example.spec.ts',
    );

    assert.equal(ruleErrors(errors, uniqueViolationRule).length, 1);
  });
});
