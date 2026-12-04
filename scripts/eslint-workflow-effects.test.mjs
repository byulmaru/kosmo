import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const eslint = new ESLint({ cwd });
const workflowPath = 'apps/worker/src/workflows/example.ts';
const workflowIndexPath = 'apps/worker/src/workflows/index.ts';
const discardedSettlement = `export async function workflow(effects: Promise<void>[]) {
  await Promise.allSettled(effects);
}`;

async function lintMessages(source, filePath = workflowPath) {
  const [result] = await eslint.lintText(source, { filePath });
  assert.equal(result.fatalErrorCount, 0);
  return result.messages;
}

async function lintErrorCount(source, filePath = workflowPath) {
  const [result] = await eslint.lintText(source, { filePath });
  assert.equal(result.fatalErrorCount, 0);
  return result.errorCount;
}

async function restrictedImportRuleIds(source) {
  return (await lintMessages(source)).map(({ ruleId }) => ruleId);
}

test('rejects a Workflow that discards settlement results', async () => {
  assert.ok((await lintErrorCount(discardedSettlement)) > 0);
});

test('rejects the same Workflow with an inline disable', async () => {
  assert.ok((await lintErrorCount(`/* eslint-disable */\n${discardedSettlement}`)) > 0);
});

test('allows Workflow code to check settlement results', async () => {
  const source = `export async function workflow(effect: Promise<void>) {
  const [result] = await Promise.allSettled([effect]);
  if (result.status === 'rejected') {
    throw result.reason;
  }
}`;

  assert.equal(await lintErrorCount(source), 0);
});

test('rejects reading the legacy Workflow ID outside child.ts', async () => {
  const source = `export async function workflow(definition: { legacyWorkflowIdFromArgs: string }) {
  return definition.legacyWorkflowIdFromArgs;
}`;

  assert.ok((await lintErrorCount(source)) > 0);
});

test('allows reading the legacy Workflow ID in child.ts while keeping settlement rules', async () => {
  const childPath = 'apps/worker/src/workflows/child.ts';
  const legacyRead = `export function legacyId(definition: { legacyWorkflowIdFromArgs: string }) {
  return definition.legacyWorkflowIdFromArgs;
}`;

  assert.equal(await lintErrorCount(legacyRead, childPath), 0);
  assert.ok((await lintErrorCount(discardedSettlement, childPath)) > 0);
});

test('allows discarded results outside Workflow source', async () => {
  assert.equal(
    await lintErrorCount(discardedSettlement, 'apps/worker/src/activities/example.ts'),
    0,
  );
});

test('rejects value imports of the database module in Workflow code', async () => {
  const source = `import { db } from '@kosmo/core/db';

export const database = db;`;

  assert.deepEqual(await restrictedImportRuleIds(source), ['no-restricted-imports']);
});

test('rejects value imports of database subpaths and drizzle-orm subpaths in Workflow code', async () => {
  const seedImport = `import { seed } from '@kosmo/core/db/seed';

export const runSeed = seed;`;
  const drizzleSubpathImport = `import { pgTable } from 'drizzle-orm/pg-core';

export const table = pgTable;`;

  assert.deepEqual(await restrictedImportRuleIds(seedImport), ['no-restricted-imports']);
  assert.deepEqual(await restrictedImportRuleIds(drizzleSubpathImport), ['no-restricted-imports']);
});

test('rejects value imports of drizzle-orm in Workflow code', async () => {
  const source = `import { eq } from 'drizzle-orm';

export const equals = eq;`;

  assert.deepEqual(await restrictedImportRuleIds(source), ['no-restricted-imports']);
});

test('rejects value imports of node: modules and bare Node builtins in Workflow code', async () => {
  const prefixed = `import { readFile } from 'node:fs/promises';

export const read = readFile;`;
  const bare = `import path from 'path';

export const join = path.join;`;

  assert.deepEqual(await restrictedImportRuleIds(prefixed), ['no-restricted-imports']);
  assert.deepEqual(await restrictedImportRuleIds(bare), ['no-restricted-imports']);
});

test('allows type-only imports of database, drizzle-orm and Node modules in Workflow code', async () => {
  const source = `import type { Stats } from 'node:fs';
import type * as dbModule from '@kosmo/core/db';
import type { InferSelectModel } from 'drizzle-orm';
import type { Stats as BareStats } from 'fs';

export type Db = typeof dbModule;
export type Row = InferSelectModel<never>;
export type FileStats = Stats | BareStats;`;

  assert.equal(await lintErrorCount(source), 0);
});

test('allows re-exporting Workflows from workflows/index.ts', async () => {
  const source = `export type { ActivityOptions } from './activity-options';
export { postCreateWorkflow } from './post-create';
export * from './profile-block';`;

  assert.equal(await lintErrorCount(source, workflowIndexPath), 0);
});

test('rejects non-re-export statements in workflows/index.ts', async () => {
  const source = `export { postCreateWorkflow } from './post-create';
export const helper = () => 1;`;

  assert.ok((await lintErrorCount(source, workflowIndexPath)) > 0);
});

test('rejects imports in workflows/index.ts', async () => {
  const source = `import { postCreateWorkflow } from './post-create';
export { postCreateWorkflow };`;

  assert.ok((await lintErrorCount(source, workflowIndexPath)) > 0);
});

test('keeps existing settlement rule active in workflows/index.ts', async () => {
  const messages = await lintMessages(discardedSettlement, workflowIndexPath);

  assert.ok(messages.some((message) => message.message.includes('settleEffects()')));
});

test('rejects a Pick allowlist of Activities in Workflow code', async () => {
  const source = `import type * as activities from '../activities';
export type Allowed = Pick<typeof activities, 'sendEmail'>;`;

  assert.ok((await lintErrorCount(source)) > 0);
});

test('rejects a Pick allowlist of Activities in child.ts', async () => {
  const childPath = 'apps/worker/src/workflows/child.ts';
  const source = `import type * as activities from '../activities';
export type Allowed = Pick<typeof activities, 'sendEmail'>;`;

  assert.ok((await lintErrorCount(source, childPath)) > 0);
});

test('rejects a Pick allowlist of Activities in workflows/index.ts', async () => {
  const source = `import type * as activities from '../activities';
export type Allowed = Pick<typeof activities, 'sendEmail'>;`;

  assert.ok((await lintErrorCount(source, workflowIndexPath)) > 0);
});

test('allows the full typeof activities in proxyActivities without a Pick', async () => {
  const source = `import { proxyActivities } from '@temporalio/workflow';
import type * as activities from '../activities';

const { sendEmail } = proxyActivities<typeof activities>({ startToCloseTimeout: '1 minute' });
export { sendEmail };`;

  assert.equal(await lintErrorCount(source), 0);
});
