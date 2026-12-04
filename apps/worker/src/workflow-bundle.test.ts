import assert from 'node:assert/strict';
import test from 'node:test';
import { bundleWorkflowCode } from '@temporalio/worker';
import type { Logger } from '@temporalio/worker';

const workflowsIndexPath = new URL('./workflows/index.ts', import.meta.url).pathname;
const disallowedModuleWorkflowPath = new URL(
  './test-fixtures/disallowed-module-workflow.ts',
  import.meta.url,
).pathname;

// 워크플로 번들러가 Node 내장 모듈 import를 거부하는지 서버 없이 확인한다.
// 웹팩 진단은 thrown error가 아니라 logger.error로만 나오므로 error 레벨만 모은다.
const createErrorCollector = () => {
  const errors: string[] = [];
  const logger: Logger = {
    log: () => undefined,
    trace: () => undefined,
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: (message) => {
      errors.push(message);
    },
  };
  return { errors, logger };
};

test(
  'workflow bundle builds from the production workflows entrypoint',
  { timeout: 120_000 },
  async () => {
    const { logger } = createErrorCollector();

    const bundle = await bundleWorkflowCode({ workflowsPath: workflowsIndexPath, logger });

    assert.ok(bundle.code.length > 0);
  },
);

test(
  'workflow bundle rejects a workflow that imports node:crypto',
  { timeout: 120_000 },
  async () => {
    const { errors, logger } = createErrorCollector();

    await assert.rejects(
      bundleWorkflowCode({ workflowsPath: disallowedModuleWorkflowPath, logger }),
      /Webpack finished with errors/,
    );
    assert.match(errors.join('\n'), /crypto/);
  },
);
