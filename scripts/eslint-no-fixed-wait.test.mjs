import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const eslint = new ESLint({ cwd: fileURLToPath(new URL('..', import.meta.url)) });
const filePath = 'apps/worker/src/example.test.ts';
const header = 'declare function delay(ms: number): Promise<void>;\nasync function f() {';

async function fixedWaitErrors(body) {
  const [result] = await eslint.lintText(`${header}\n${body}\n}`, { filePath });
  assert.equal(result.fatalErrorCount, 0);
  return result.messages.filter(({ ruleId }) => ruleId === 'test/no-fixed-wait');
}

test('rejects the three fixed-wait forms in test files', async () => {
  const errors = await fixedWaitErrors(`await new Promise((r) => setTimeout(r, 25));
    await new Promise((r) => setTimeout(() => r(), 25)); await new Promise((r) => setTimeout(() => { r(); }, 25));
    await delay(25);`);
  assert.equal(errors.length, 4);
});

test('allows polling loops, zero-delay yields, and timeout guards', async () => {
  const errors =
    await fixedWaitErrors(`while (!ready) { await delay(25); } await new Promise((r) => setTimeout(r, 0));
    new Promise((_, reject) => setTimeout(() => reject(new Error('x')), 5000)); new Promise((_, reject) => setTimeout(reject, 5000));`);
  assert.deepEqual(errors, []);
});
