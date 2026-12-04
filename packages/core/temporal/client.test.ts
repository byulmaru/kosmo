import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import test, { mock } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import {
  ActivityFailure,
  ApplicationFailure,
  CancelledFailure,
  ServiceError,
  TimeoutFailure,
  WorkflowExecutionAlreadyStartedError,
  WorkflowFailedError,
  WorkflowNotFoundError,
  WorkflowUpdateFailedError,
} from '@temporalio/client';
import type { WorkflowHandleWithStartDetails, WorkflowStartOptions } from '@temporalio/client';
import type { WorkflowDefinition, WorkflowUpdateDefinition } from './client';
import type { PostCreateWorkflowArgs, PostCreateWorkflowResult } from './post-create';
import type { RemoteProfileLookupInput, RemoteProfileUpdateInput } from './remote-profile';

process.env.TEMPORAL_ADDRESS ??= '127.0.0.1:7233';
process.env.TEMPORAL_NAMESPACE ??= 'test';

const { runWorkflow, temporalClient } = await import('./client');
const { remoteProfileLookupWorkflow, remoteProfileRefreshWorkflow, remoteProfileUpdateWorkflow } =
  await import('./remote-profile');
const { REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES, remotePostLookupWorkflow } =
  await import('./remote-post');
const { POST_CREATE_WORKFLOW_TYPE, postCreateWorkflow } = await import('./post-create');

const hashPlainWorkflowId = (plainId: string): string => {
  const separator = plainId.indexOf(':');
  const digest = createHash('sha256')
    .update(plainId.slice(separator + 1))
    .digest('hex');
  return `${plainId.slice(0, separator)}:sha256:${digest}`;
};

const localPostCreateArgs = (requestId: string): PostCreateWorkflowArgs => ({
  input: {
    bodyText: 'body',
    origin: 'LOCAL',
    profileId: '00000000-0000-4000-8000-000000000001',
    visibility: 'PUBLIC',
  },
  requestId,
});

const importClient = (environment: NodeJS.ProcessEnv) =>
  spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '--eval',
      `const [{ temporalClient }, { Client }] = await Promise.all([
        import('./client.ts'),
        import('@temporalio/client'),
      ]);
      if (!(temporalClient instanceof Client)) process.exit(2);`,
    ],
    {
      cwd: import.meta.dirname,
      encoding: 'utf8',
      env: environment,
    },
  );

test('Temporal address가 없으면 client module import에서 거부한다', () => {
  const environment = { ...process.env };
  delete environment.TEMPORAL_ADDRESS;
  environment.TEMPORAL_NAMESPACE = 'test';

  const result = importClient(environment);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /TEMPORAL_ADDRESS is required/);
});

test('Temporal namespace가 없으면 client module import에서 거부한다', () => {
  const environment = { ...process.env };
  environment.TEMPORAL_ADDRESS = '127.0.0.1:7233';
  delete environment.TEMPORAL_NAMESPACE;

  const result = importClient(environment);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /TEMPORAL_NAMESPACE is required/);
});

test('Remote Post lookup Workflow ID includes its signing, attribution, and byte-budget constraints', () => {
  const input = { objectUri: 'https://remote.example/notes/1' };
  const id = remotePostLookupWorkflow.workflowIdFromArgs(input);
  const legacyId = remotePostLookupWorkflow.legacyWorkflowIdFromArgs(input);

  assert.equal(
    legacyId,
    `remotePostLookupWorkflow:${JSON.stringify([
      input.objectUri,
      'configured-local',
      'any-author',
      REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES,
    ])}`,
  );
  assert.equal(id, hashPlainWorkflowId(legacyId));
  assert.equal(
    remotePostLookupWorkflow.workflowIdFromArgs({
      ...input,
      maxDocumentBytes: REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES,
    }),
    id,
  );
  assert.notEqual(
    remotePostLookupWorkflow.workflowIdFromArgs({ ...input, maxDocumentBytes: 1 }),
    id,
  );
  assert.notEqual(
    remotePostLookupWorkflow.workflowIdFromArgs({
      ...input,
      signingProfileId: '00000000-0000-4000-8000-000000000001',
    }),
    id,
  );
  assert.notEqual(
    remotePostLookupWorkflow.workflowIdFromArgs({
      ...input,
      advertisingActorUri: 'https://remote.example/users/alice',
    }),
    id,
  );
});

test('Temporal runtime 입력으로 실제 process-global Client를 export한다', () => {
  const result = importClient({
    ...process.env,
    TEMPORAL_ADDRESS: '127.0.0.1:7233',
    TEMPORAL_NAMESPACE: 'test',
  });

  assert.equal(result.status, 0, result.stderr);
});

test('execute mode는 실제 args로 ID callback을 한 번 호출하고 완료된 native result를 반환한다', async () => {
  type TwoArgumentWorkflow = (
    profileId: string,
    refresh: boolean,
  ) => Promise<{ profileId: string; refresh: boolean }>;
  const callbackArguments: Array<readonly [string, boolean]> = [];
  const workflowIdFromArgs = (profileId: string, refresh: boolean) => {
    callbackArguments.push([profileId, refresh]);
    return 'opaque-execute-id';
  };
  const definition: WorkflowDefinition<TwoArgumentWorkflow> = {
    workflow: 'profileWorkflow',
    workflowIdFromArgs,
  };
  let releaseExecution!: () => void;
  const executionReleased = new Promise<void>((resolve) => {
    releaseExecution = resolve;
  });
  let signalExecuteCall!: () => void;
  const executeCall = new Promise<void>((resolve) => {
    signalExecuteCall = resolve;
  });
  const execute = mock.method(temporalClient.workflow, 'execute', async () => {
    signalExecuteCall();
    await executionReleased;
    return { profileId: 'profile-1', refresh: true } as never;
  });
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
  );
  const retry = { maximumAttempts: 3 };

  const callerResult = runWorkflow(definition, {
    args: ['profile-1', true],
    mode: 'execute',
    workflowIdConflictPolicy: 'USE_EXISTING',
    workflowIdReusePolicy: 'ALLOW_DUPLICATE',
    retry,
  });
  let callerSettled = false;
  void callerResult.then(
    () => {
      callerSettled = true;
    },
    () => {
      callerSettled = true;
    },
  );

  try {
    await executeCall;
    await setImmediate();
    assert.equal(callerSettled, false);
    releaseExecution();

    const result: { profileId: string; refresh: boolean } = await callerResult;
    assert.deepEqual(result, { profileId: 'profile-1', refresh: true });
    assert.deepEqual(callbackArguments, [['profile-1', true]]);

    const call = execute.mock.calls[0];
    assert.ok(call);
    assert.equal(call.arguments[0], 'profileWorkflow');
    const options = call.arguments[1];
    assert.ok(options);
    assert.equal(options.workflowId, 'opaque-execute-id');
    assert.deepEqual(options.args, ['profile-1', true]);
    assert.equal(options.taskQueue, 'kosmo');
    assert.equal(options.workflowIdConflictPolicy, 'USE_EXISTING');
    assert.equal(options.workflowIdReusePolicy, 'ALLOW_DUPLICATE');
    assert.deepEqual(options.retry, retry);
    assert.equal('workflowIdFromArgs' in options, false);
    assert.equal('mode' in options, false);
    assert.equal('workflow' in options, false);
    assert.equal(execute.mock.calls.length, 1);
    assert.equal(deadline.mock.calls.length, 1);
  } finally {
    releaseExecution();
    deadline.mock.restore();
    execute.mock.restore();
  }
});

test('start mode는 zero-args callback을 호출하고 start acknowledgement 뒤 native handle을 반환한다', async () => {
  type ZeroArgumentWorkflow = () => Promise<{ started: true }>;
  let callbackCallCount = 0;
  let callbackArguments: unknown[] | undefined;
  const workflowIdFromArgs = (...args: Parameters<ZeroArgumentWorkflow>) => {
    callbackCallCount += 1;
    callbackArguments = args;
    return 'opaque-start-id';
  };
  const definition: WorkflowDefinition<ZeroArgumentWorkflow> = {
    workflow: 'zeroArgumentWorkflow',
    workflowIdFromArgs,
  };
  const typedSearchAttributes = [
    { key: { name: 'KosmoPostRequestOwnerAccountId', type: 'KEYWORD' }, value: 'account-1' },
  ] satisfies NonNullable<WorkflowStartOptions<ZeroArgumentWorkflow>['typedSearchAttributes']>;
  let releaseStart!: () => void;
  const startReleased = new Promise<void>((resolve) => {
    releaseStart = resolve;
  });
  let signalStartCall!: () => void;
  const startCall = new Promise<void>((resolve) => {
    signalStartCall = resolve;
  });
  let resultCalled = false;
  const handle = {
    workflowId: 'opaque-start-id',
    firstExecutionRunId: 'run-1',
    result: async () => {
      resultCalled = true;
      throw new Error('start mode must not wait for the Workflow result');
    },
  } as never;
  const start = mock.method(temporalClient.workflow, 'start', async () => {
    signalStartCall();
    await startReleased;
    return handle;
  });
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
  );

  const callerResult = runWorkflow(definition, {
    mode: 'start',
    typedSearchAttributes,
  });
  let callerSettled = false;
  void callerResult.then(
    () => {
      callerSettled = true;
    },
    () => {
      callerSettled = true;
    },
  );

  try {
    await startCall;
    await setImmediate();
    assert.equal(callerSettled, false);
    releaseStart();

    const startedHandle: WorkflowHandleWithStartDetails<ZeroArgumentWorkflow> = await callerResult;
    assert.equal(startedHandle, handle);
    assert.equal(callbackCallCount, 1);
    assert.deepEqual(callbackArguments, []);
    assert.equal(resultCalled, false);

    const call = start.mock.calls[0];
    assert.ok(call);
    assert.equal(call.arguments[0], 'zeroArgumentWorkflow');
    const options = call.arguments[1];
    assert.ok(options);
    assert.equal(options.workflowId, 'opaque-start-id');
    assert.equal(options.args, undefined);
    assert.equal(options.taskQueue, 'kosmo');
    assert.equal(options.typedSearchAttributes, typedSearchAttributes);
    assert.equal('workflowIdFromArgs' in options, false);
    assert.equal('mode' in options, false);
    assert.equal('workflow' in options, false);
    assert.equal(start.mock.calls.length, 1);
    assert.equal(deadline.mock.calls.length, 1);
  } finally {
    releaseStart();
    deadline.mock.restore();
    start.mock.restore();
  }
});

test('execute mode는 opt-in 된 기존 Post 실행 결과를 같은 Workflow ID에서 반환한다', async () => {
  const input = localPostCreateArgs('00000000-0000-4000-8000-000000000002');
  const workflowId = 'post-create:' + input.requestId;
  let workflowIdCallbackCount = 0;
  const definition = {
    ...postCreateWorkflow,
    workflowIdFromArgs: (args: PostCreateWorkflowArgs) => {
      workflowIdCallbackCount += 1;
      return postCreateWorkflow.workflowIdFromArgs(args);
    },
  };
  const result: PostCreateWorkflowResult = {
    authorProfileId: input.input.profileId,
    postId: '00000000-0000-4000-8000-000000000003',
    status: 'created',
  };
  let activeDeadlineCallbacks = 0;
  const handleResult = mock.fn(async () => {
    assert.equal(activeDeadlineCallbacks, 1);
    return result;
  });
  const alreadyStarted = new WorkflowExecutionAlreadyStartedError(
    'Workflow execution already started',
    workflowId,
    POST_CREATE_WORKFLOW_TYPE,
  );
  const execute = mock.method(
    temporalClient.workflow,
    'execute',
    async (workflow: unknown, options: unknown) => {
      assert.equal(activeDeadlineCallbacks, 1);
      assert.equal(workflow, postCreateWorkflow.workflow);
      assert.ok(options && typeof options === 'object');
      const workflowOptions = options as {
        args?: readonly PostCreateWorkflowArgs[];
        workflowId?: string;
        workflowIdConflictPolicy?: string;
        workflowIdReusePolicy?: string;
      };
      assert.deepEqual(workflowOptions.args, [input]);
      assert.equal(workflowOptions.workflowId, workflowId);
      assert.equal(workflowOptions.workflowIdConflictPolicy, 'USE_EXISTING');
      assert.equal(workflowOptions.workflowIdReusePolicy, 'REJECT_DUPLICATE');
      assert.equal('returnExistingResult' in workflowOptions, false);
      throw alreadyStarted;
    },
  );
  const getHandle = mock.method(temporalClient.workflow, 'getHandle', (id: string) => {
    assert.equal(activeDeadlineCallbacks, 1);
    assert.equal(id, workflowId);
    return { result: handleResult } as never;
  });
  const deadlines: Array<number | Date> = [];
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (value: number | Date, callback: () => Promise<unknown>) => {
      deadlines.push(value);
      activeDeadlineCallbacks += 1;
      try {
        return await callback();
      } finally {
        activeDeadlineCallbacks -= 1;
      }
    },
  );
  const now = mock.method(Date, 'now', () => 1_000_000);

  try {
    const options = {
      args: [input],
      mode: 'execute' as const,
      returnExistingResult: true,
      workflowIdConflictPolicy: 'USE_EXISTING' as const,
      workflowIdReusePolicy: 'REJECT_DUPLICATE' as const,
    };
    assert.strictEqual(await runWorkflow(definition, options), result);
    assert.strictEqual(await runWorkflow(definition, options), result);

    assert.equal(workflowIdCallbackCount, 2);
    assert.equal(execute.mock.calls.length, 2);
    assert.equal(getHandle.mock.calls.length, 2);
    assert.deepEqual(
      getHandle.mock.calls.map(({ arguments: callArguments }) => callArguments),
      [[workflowId], [workflowId]],
    );
    assert.equal(handleResult.mock.calls.length, 2);
    assert.equal(deadline.mock.calls.length, 2);
    assert.deepEqual(deadlines, [1_030_000, 1_030_000]);
  } finally {
    now.mock.restore();
    deadline.mock.restore();
    getHandle.mock.restore();
    execute.mock.restore();
  }
});

test('execute mode는 opt-in이 없거나 ID가 다른 오류를 결과 조회로 바꾸지 않는다', async () => {
  const input = localPostCreateArgs('00000000-0000-4000-8000-000000000004');
  const workflowId = postCreateWorkflow.workflowIdFromArgs(input);
  let workflowIdCallbackCount = 0;
  const definition = {
    ...postCreateWorkflow,
    workflowIdFromArgs: (args: PostCreateWorkflowArgs) => {
      workflowIdCallbackCount += 1;
      return postCreateWorkflow.workflowIdFromArgs(args);
    },
  };
  const failures = [
    {
      error: new WorkflowExecutionAlreadyStartedError(
        'Workflow execution already started',
        workflowId,
        POST_CREATE_WORKFLOW_TYPE,
      ),
      returnExistingResult: undefined,
    },
    { error: new Error('Temporal unavailable'), returnExistingResult: true },
    {
      error: new WorkflowExecutionAlreadyStartedError(
        'Workflow execution already started',
        'another-workflow-id',
        POST_CREATE_WORKFLOW_TYPE,
      ),
      returnExistingResult: true,
    },
  ] as const;
  let failureIndex = 0;
  const execute = mock.method(temporalClient.workflow, 'execute', async () => {
    const failure = failures[failureIndex++];
    assert.ok(failure);
    throw failure.error;
  });
  const getHandle = mock.method(temporalClient.workflow, 'getHandle', () => {
    throw new Error('unmatched native errors must not retrieve a result');
  });
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_value: number | Date, callback: () => Promise<unknown>) => callback(),
  );

  try {
    for (const failure of failures) {
      const result =
        failure.returnExistingResult === true
          ? runWorkflow(definition, {
              args: [input],
              mode: 'execute',
              returnExistingResult: true,
            })
          : runWorkflow(definition, { args: [input], mode: 'execute' });
      await assert.rejects(result, (error: unknown) => error === failure.error);
    }
    assert.equal(failureIndex, failures.length);
    assert.equal(workflowIdCallbackCount, failures.length);
    assert.equal(execute.mock.calls.length, failures.length);
    assert.equal(getHandle.mock.calls.length, 0);
    assert.equal(deadline.mock.calls.length, failures.length);
  } finally {
    deadline.mock.restore();
    getHandle.mock.restore();
    execute.mock.restore();
  }
});

test('기존 Post 실행 결과 조회 중의 ApplicationFailure를 그대로 전파한다', async () => {
  const input = localPostCreateArgs('00000000-0000-4000-8000-000000000005');
  const workflowId = postCreateWorkflow.workflowIdFromArgs(input);
  const alreadyStarted = new WorkflowExecutionAlreadyStartedError(
    'Workflow execution already started',
    workflowId,
    POST_CREATE_WORKFLOW_TYPE,
  );
  const domainFailure = ApplicationFailure.nonRetryable('Post creation rejected', 'VALIDATION');
  const workflowFailure = new WorkflowFailedError(
    'Workflow execution failed',
    domainFailure,
    'NON_RETRYABLE_FAILURE',
  );
  const execute = mock.method(temporalClient.workflow, 'execute', async () => {
    throw alreadyStarted;
  });
  const result = mock.fn(async () => {
    throw workflowFailure;
  });
  const getHandle = mock.method(temporalClient.workflow, 'getHandle', () => ({ result }) as never);
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_value: number | Date, callback: () => Promise<unknown>) => callback(),
  );

  try {
    await assert.rejects(
      runWorkflow(postCreateWorkflow, {
        args: [input],
        mode: 'execute',
        returnExistingResult: true,
      }),
      (error: unknown) => error === domainFailure,
    );
    assert.equal(execute.mock.calls.length, 1);
    assert.equal(getHandle.mock.calls.length, 1);
    assert.equal(result.mock.calls.length, 1);
    assert.equal(deadline.mock.calls.length, 1);
  } finally {
    deadline.mock.restore();
    getHandle.mock.restore();
    execute.mock.restore();
  }
});

test('update-with-start mode는 Workflow와 Update를 한 번에 admission하고 공용 정책을 적용한다', async () => {
  type ProfileBlockWorkflow = (input: { ownerProfileId: string }) => Promise<void>;
  type ProfileBlockUpdate = { created: boolean };
  type ProfileBlockInput = { ownerProfileId: string };
  const input: ProfileBlockInput = { ownerProfileId: 'profile-1' };
  const definition: WorkflowUpdateDefinition<
    ProfileBlockWorkflow,
    ProfileBlockUpdate,
    [ProfileBlockInput]
  > = {
    workflow: 'profileBlockWorkflow',
    update: 'profileBlockUpdate',
    workflowIdFromArgs: ({ ownerProfileId }) => `profile-block:${ownerProfileId}`,
  };
  const result = { created: true };
  const update = mock.method(temporalClient.workflow, 'executeUpdateWithStart', async () => result);
  const deadlines: Array<number | Date> = [];
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (value: number | Date, callback: () => Promise<unknown>) => {
      deadlines.push(value);
      return callback();
    },
  );

  try {
    assert.deepEqual(
      await runWorkflow(definition, {
        args: [input],
        updateArgs: [input],
        updateId: 'block',
        mode: 'update-with-start',
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      }),
      result,
    );

    const call = update.mock.calls[0];
    assert.ok(call);
    assert.equal(call.arguments[0], 'profileBlockUpdate');
    const options = call.arguments[1];
    assert.ok(options);
    assert.deepEqual(options.args, [input]);
    assert.equal(options.updateId, 'block');
    const operation = options.startWorkflowOperation;
    assert.equal(operation.options.workflowId, 'profile-block:profile-1');
    assert.equal(operation.options.taskQueue, 'kosmo');
    assert.equal(operation.options.workflowIdConflictPolicy, 'USE_EXISTING');
    assert.equal(operation.options.workflowIdReusePolicy, 'ALLOW_DUPLICATE');
    assert.deepEqual(operation.options.args, [input]);
    assert.equal(deadlines.length, 1);
  } finally {
    deadline.mock.restore();
    update.mock.restore();
  }
});

test('update mode는 stable ID로 기존 Workflow만 조회해 typed Update를 bounded deadline 안에 실행한다', async () => {
  type PostRequestWorkflowInput = { accountId: string; requestId: string };
  type CancelUpdateResult = { status: 'CANCELLED' };
  const workflowInput: PostRequestWorkflowInput = {
    accountId: 'account-1',
    requestId: 'request-1',
  };
  const workflowId = 'post-request:account-1:request-1';
  let workflowIdCallbackCount = 0;
  const definition: WorkflowUpdateDefinition<
    (input: PostRequestWorkflowInput) => Promise<void>,
    CancelUpdateResult,
    []
  > = {
    workflow: 'postRequestWorkflow',
    update: 'cancelPostRequest',
    workflowIdFromArgs: ({ accountId, requestId }) => {
      workflowIdCallbackCount += 1;
      return `post-request:${accountId}:${requestId}`;
    },
  };
  const result: CancelUpdateResult = { status: 'CANCELLED' };
  const executeUpdate = mock.fn(
    async (updateName: string, options: { args?: unknown[]; updateId?: string }) => {
      assert.equal(updateName, 'cancelPostRequest');
      assert.deepEqual(options.args, []);
      assert.equal(options.updateId, 'cancel-request-1');
      return result;
    },
  );
  const handle = { executeUpdate };
  const getHandle = mock.method(temporalClient.workflow, 'getHandle', (id: string) => {
    assert.equal(id, workflowId);
    return handle as never;
  });
  const deadlines: Array<number | Date> = [];
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (value: number | Date, callback: () => Promise<unknown>) => {
      deadlines.push(value);
      return callback();
    },
  );
  const now = mock.method(Date, 'now', () => 1_000_000);

  try {
    assert.strictEqual(
      await runWorkflow(definition, {
        args: [workflowInput],
        mode: 'update',
        updateArgs: [],
        updateId: 'cancel-request-1',
      }),
      result,
    );
    assert.equal(getHandle.mock.calls.length, 1);
    assert.equal(executeUpdate.mock.calls.length, 1);
    assert.equal(workflowIdCallbackCount, 1);
    assert.deepEqual(deadlines, [1_030_000]);
  } finally {
    now.mock.restore();
    deadline.mock.restore();
    getHandle.mock.restore();
  }
});

test('update mode는 non-empty typed Update args를 기존 Workflow에 전달한다', async () => {
  type Input = { accountId: string; requestId: string };
  type Result = { status: 'CANCELLED' };
  const input: Input = { accountId: 'account-1', requestId: 'request-1' };
  const definition: WorkflowUpdateDefinition<(input: Input) => Promise<void>, Result, [Input]> = {
    workflow: 'postRequestWorkflow',
    update: 'cancelPostRequest',
    workflowIdFromArgs: ({ accountId, requestId }) => `post-request:${accountId}:${requestId}`,
  };
  const result: Result = { status: 'CANCELLED' };
  const executeUpdate = mock.fn(
    async (name: string, options: { args?: unknown[]; updateId?: string }) => {
      assert.equal(name, 'cancelPostRequest');
      assert.deepEqual(options.args, [input]);
      assert.equal(options.updateId, 'cancel-request-1');
      return result;
    },
  );
  const getHandle = mock.method(temporalClient.workflow, 'getHandle', (id: string) => {
    assert.equal(id, 'post-request:account-1:request-1');
    return { executeUpdate } as never;
  });
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_value: number | Date, callback: () => Promise<unknown>) => callback(),
  );

  try {
    assert.strictEqual(
      await runWorkflow(definition, {
        args: [input],
        mode: 'update',
        updateArgs: [input],
        updateId: 'cancel-request-1',
      }),
      result,
    );
    assert.equal(executeUpdate.mock.calls.length, 1);
  } finally {
    deadline.mock.restore();
    getHandle.mock.restore();
  }
});

test('서로 다른 Workflow는 각자의 ID callback과 native 결과 타입을 보존한다', async () => {
  const objectWorkflow = async (profileId: string): Promise<{ profileId: string }> => ({
    profileId,
  });
  const numberWorkflow = async (count: number): Promise<number> => count * 2;
  const objectWorkflowId = (profileId: string) => `object:${profileId}`;
  const numberWorkflowId = (count: number) => `number:${count}`;
  const objectDefinition = { workflow: objectWorkflow, workflowIdFromArgs: objectWorkflowId };
  const numberDefinition = { workflow: numberWorkflow, workflowIdFromArgs: numberWorkflowId };
  let executionCount = 0;
  const execute = mock.method(temporalClient.workflow, 'execute', async () =>
    executionCount++ === 0 ? ({ profileId: 'profile-1' } as never) : (42 as never),
  );
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
  );

  try {
    const firstResult: { profileId: string } = await runWorkflow(objectDefinition, {
      args: ['profile-1'],
      mode: 'execute',
    });
    const secondResult: number = await runWorkflow(numberDefinition, {
      args: [21],
      mode: 'execute',
    });

    assert.deepEqual(firstResult, { profileId: 'profile-1' });
    assert.equal(secondResult, 42);
    const firstCall = execute.mock.calls[0];
    assert.ok(firstCall);
    const secondCall = execute.mock.calls[1];
    assert.ok(secondCall);
    assert.equal(firstCall.arguments[0], objectWorkflow);
    assert.equal(secondCall.arguments[0], numberWorkflow);
    const firstOptions = firstCall.arguments[1];
    assert.ok(firstOptions);
    const secondOptions = secondCall.arguments[1];
    assert.ok(secondOptions);
    assert.equal(firstOptions.workflowId, 'object:profile-1');
    assert.equal(secondOptions.workflowId, 'number:21');
  } finally {
    deadline.mock.restore();
    execute.mock.restore();
  }
});

test('remote Profile Workflow builder는 normalized handle과 profileId를 실행 ID에 보존한다', async () => {
  const domain = 'remote.example';
  const configuredLocalInput = {
    domain,
    handle: ' Alice ',
  } satisfies RemoteProfileLookupInput;
  const profileInput = {
    domain,
    handle: 'alice',
    profileId: '00000000-0000-8000-8000-000000000001',
  } satisfies RemoteProfileLookupInput;
  const execute = mock.method(temporalClient.workflow, 'execute', async () => 'profile-1' as never);
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
  );
  const workflowName = remoteProfileLookupWorkflow.workflow;

  try {
    await runWorkflow(remoteProfileLookupWorkflow, {
      args: [configuredLocalInput],
      mode: 'execute',
    });
    await runWorkflow(remoteProfileLookupWorkflow, {
      args: [configuredLocalInput],
      mode: 'execute',
    });
    await runWorkflow(remoteProfileLookupWorkflow, {
      args: [profileInput],
      mode: 'execute',
    });

    const workflowIds = execute.mock.calls.map((call) => {
      const options = call.arguments[1];
      assert.ok(options);
      return options.workflowId;
    });
    assert.deepEqual(
      workflowIds,
      [
        `${workflowName}:["${domain}","alice","configured-local"]`,
        `${workflowName}:["${domain}","alice","configured-local"]`,
        `${workflowName}:["${domain}","alice","00000000-0000-8000-8000-000000000001"]`,
      ].map(hashPlainWorkflowId),
    );
  } finally {
    deadline.mock.restore();
    execute.mock.restore();
  }
});

test('Remote Profile lookup ID stability', () => {
  const actorUri = 'https://remote.example/users/alice';
  const contextOrigin = 'https://local.example';
  const receivedAt = '2026-08-01T00:00:01Z';
  const profileId = '00000000-0000-8000-8000-000000000001';
  const otherProfileId = '00000000-0000-8000-8000-000000000002';
  const activityUri = 'https://remote.example/activities/follow-1';
  const workflowIdFromArgs = remoteProfileLookupWorkflow.workflowIdFromArgs;
  const inputs = [
    {
      domain: 'remote.example',
      handle: 'alice',
    },
    {
      actorUri,
    },
    {
      actorUri,
      contextOrigin,
    },
    {
      actorUri,
      contextOrigin,
      profileId,
      receipt: {
        activityUri,
        receivedAt,
      },
    },
    {
      actorUri,
      contextOrigin,
      profileId,
      receipt: {
        activityUri,
        receivedAt: '2026-08-01T00:00:02Z',
      },
    },
    {
      actorUri,
      contextOrigin,
      profileId: otherProfileId,
      receipt: {
        activityUri,
        receivedAt,
      },
    },
    {
      actorUri,
      contextOrigin,
      profileId,
      receipt: {
        receivedAt,
      },
    },
  ] satisfies RemoteProfileLookupInput[];
  const ids = inputs.map((input) => workflowIdFromArgs(input));
  const legacyIds = inputs.map((input) =>
    remoteProfileLookupWorkflow.legacyWorkflowIdFromArgs(input),
  );

  const workflowName = remoteProfileLookupWorkflow.workflow;
  assert.deepEqual(legacyIds, [
    `${workflowName}:["remote.example","alice","configured-local"]`,
    `${workflowName}:["${actorUri}","configured-local","configured-local","without-receipt"]`,
    `${workflowName}:["${actorUri}","configured-local","${contextOrigin}","without-receipt"]`,
    `${workflowName}:["${actorUri}","${profileId}","${contextOrigin}","${activityUri}"]`,
    `${workflowName}:["${actorUri}","${profileId}","${contextOrigin}","${activityUri}"]`,
    `${workflowName}:["${actorUri}","${otherProfileId}","${contextOrigin}","${activityUri}"]`,
    `${workflowName}:["${actorUri}","${profileId}","${contextOrigin}","${receivedAt}"]`,
  ]);
  assert.deepEqual(ids, legacyIds.map(hashPlainWorkflowId));
  assert.equal(workflowIdFromArgs(inputs[3]!), ids[3]);
  assert.equal(workflowIdFromArgs(inputs[4]!), ids[3]);
  assert.notEqual(ids[3], ids[5]);
  assert.notEqual(
    workflowIdFromArgs({
      ...inputs[3]!,
      contextOrigin: 'https://other-local.example',
    }),
    ids[3],
  );
});

test('Remote Profile Update ID는 같은 receipt에서 안정적이고 actor·receipt 변경을 구분한다', () => {
  const input: RemoteProfileUpdateInput = {
    actorUri: 'https://remote.example/users/alice',
    actorJsonLd: { id: 'https://remote.example/users/alice', type: 'Person' },
    receipt: {
      activityUri: 'https://remote.example/activities/update-1',
      receivedAt: '2026-08-01T00:00:02Z',
    },
  };
  const workflowIdFromArgs = remoteProfileUpdateWorkflow.workflowIdFromArgs;
  const id = workflowIdFromArgs(input);

  assert.equal(
    id,
    hashPlainWorkflowId(
      `${remoteProfileUpdateWorkflow.workflow}:["${input.actorUri}","${input.receipt.activityUri}","${input.receipt.receivedAt}"]`,
    ),
  );
  assert.equal(workflowIdFromArgs(input), id);
  const receiptWithoutActivityId: RemoteProfileUpdateInput = {
    ...input,
    receipt: { receivedAt: input.receipt.receivedAt },
  };
  const fallbackId = workflowIdFromArgs(receiptWithoutActivityId);
  assert.equal(
    fallbackId,
    hashPlainWorkflowId(
      `${remoteProfileUpdateWorkflow.workflow}:["${input.actorUri}","${input.receipt.receivedAt}","${input.receipt.receivedAt}"]`,
    ),
  );
  assert.equal(workflowIdFromArgs(receiptWithoutActivityId), fallbackId);
  assert.notEqual(fallbackId, id);
  assert.notEqual(
    workflowIdFromArgs({ ...input, actorUri: 'https://remote.example/users/mallory' }),
    id,
  );
  assert.notEqual(
    workflowIdFromArgs({
      ...input,
      receipt: { ...input.receipt, activityUri: 'https://remote.example/activities/update-2' },
    }),
    id,
  );
  assert.notEqual(
    workflowIdFromArgs({
      ...input,
      receipt: { ...input.receipt, receivedAt: '2026-08-01T00:00:03Z' },
    }),
    id,
  );
});

test('Remote Profile refresh ID는 기존 actor·profile identity를 유지한다', () => {
  const actorUri = 'https://remote.example/users/alice';
  const contextOrigin = 'https://local.example';
  const { legacyWorkflowIdFromArgs, workflowIdFromArgs } = remoteProfileRefreshWorkflow;
  const legacyId = legacyWorkflowIdFromArgs({ actorUri });

  assert.equal(
    legacyId,
    `${remoteProfileRefreshWorkflow.workflow}:["${actorUri}","configured-local"]`,
  );
  assert.equal(
    legacyWorkflowIdFromArgs({ actorUri, contextOrigin }),
    `${remoteProfileRefreshWorkflow.workflow}:["${actorUri}","configured-local","${contextOrigin}"]`,
  );
  assert.equal(workflowIdFromArgs({ actorUri }), hashPlainWorkflowId(legacyId));
  assert.notEqual(
    workflowIdFromArgs({ actorUri, profileId: '00000000-0000-8000-8000-000000000001' }),
    workflowIdFromArgs({ actorUri }),
  );
});

test('hackers.pub Like lookup ID는 Temporal Postgres workflow_id varchar(255)에 들어간다', () => {
  const input = {
    actorUri: 'https://hackers.pub/ap/actors/01959320-e9b1-7535-b3b6-a5347a5765b5',
    contextOrigin: 'https://kos.moe',
    receipt: {
      activityUri:
        'https://hackers.pub/ap/likes/01959320-e9b1-7535-b3b6-a5347a5765b5/01a23542-ce97-733e-bbb4-12dc8460eea2/%E2%9D%A4%EF%B8%8F',
      receivedAt: '2026-12-03T11:45:27.498Z',
    },
  } satisfies RemoteProfileLookupInput;
  const { legacyWorkflowIdFromArgs, workflowIdFromArgs } = remoteProfileLookupWorkflow;
  const id = workflowIdFromArgs(input);

  assert.ok(legacyWorkflowIdFromArgs(input).length > 255);
  assert.ok(id.length <= 255);
  assert.equal(workflowIdFromArgs(structuredClone(input)), id);
  assert.notEqual(
    workflowIdFromArgs({
      ...input,
      receipt: { ...input.receipt, activityUri: `${input.receipt.activityUri}x` },
    }),
    id,
  );
});

test('공용 task queue를 적용한다', async () => {
  const workflow = async (): Promise<string> => 'ok';
  const definition = { workflow, workflowIdFromArgs: () => 'deadline-id' };
  const execute = mock.method(temporalClient.workflow, 'execute', async () => 'ok' as never);

  try {
    await runWorkflow(definition, {
      mode: 'execute',
    });

    const executeCall = execute.mock.calls[0];
    assert.ok(executeCall);
    const executeOptions = executeCall.arguments[1];
    assert.ok(executeOptions);
    assert.equal(executeOptions.taskQueue, 'kosmo');
  } finally {
    execute.mock.restore();
  }
});

test('WorkflowDefinition은 caller deadline만 capability별로 조정하고 기본 30초를 유지한다', async () => {
  type TimeoutWorkflow = () => Promise<string>;
  const deadlines: number[] = [];
  const execute = mock.method(temporalClient.workflow, 'execute', async () => 'ok' as never);
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (value: number | Date, callback: () => Promise<unknown>) => {
      deadlines.push(value instanceof Date ? value.getTime() : value);
      return callback();
    },
  );
  const now = mock.method(Date, 'now', () => 1_000_000);

  try {
    await runWorkflow(
      {
        workflow: 'mediaUploadWorkflow',
        workflowIdFromArgs: () => 'media-upload',
        timeoutMs: 60_000,
      } satisfies WorkflowDefinition<TimeoutWorkflow>,
      { mode: 'execute' },
    );
    await runWorkflow(
      {
        workflow: 'defaultWorkflow',
        workflowIdFromArgs: () => 'default',
      } satisfies WorkflowDefinition<TimeoutWorkflow>,
      { mode: 'execute' },
    );

    assert.deepEqual(deadlines, [1_060_000, 1_030_000]);
  } finally {
    now.mock.restore();
    deadline.mock.restore();
    execute.mock.restore();
  }
});

for (const mode of ['start', 'execute'] as const) {
  test(`${mode} mode는 ApplicationFailure를 해석하고 그 외 native 오류는 원본으로 전파한다`, async () => {
    type FailureWorkflow = () => Promise<string>;
    const definition: WorkflowDefinition<FailureWorkflow> = {
      workflow: 'profileWorkflow',
      workflowIdFromArgs: () => `failure-boundary-${mode}`,
    };
    const nestedApplicationFailure = ApplicationFailure.create({
      message: 'Remote actor could not be materialized',
      type: 'RemoteActorMaterializationError',
      nonRetryable: true,
      details: [{ actorUri: 'https://remote.example/users/alice' }],
    });
    const activityFailure = new ActivityFailure(
      'Activity failed',
      'materializeRemoteProfileActor',
      'activity-id',
      'NON_RETRYABLE_FAILURE',
      'worker-id',
      nestedApplicationFailure,
    );
    const nativeWorkflowFailure = new WorkflowFailedError(
      'Workflow execution failed',
      activityFailure,
      'NON_RETRYABLE_FAILURE',
    );
    const directApplicationFailure = ApplicationFailure.nonRetryable(
      'Remote actor was not found',
      'NotFoundError',
      { actorUri: 'https://remote.example/users/alice' },
    );
    const timeoutCause = new TimeoutFailure(
      'Workflow execution timed out',
      undefined,
      'START_TO_CLOSE',
    );
    const nativeTimeoutFailure = new WorkflowFailedError(
      'Workflow execution failed',
      timeoutCause,
      'TIMEOUT',
    );
    const transportFailure = new ServiceError('Temporal transport unavailable');
    const cancellationCause = new CancelledFailure('Workflow execution cancelled');
    const nativeCancellationFailure = new WorkflowFailedError(
      'Workflow execution cancelled',
      cancellationCause,
      'NON_RETRYABLE_FAILURE',
    );
    const plainFailure = new Error('Temporal unavailable');
    const failures = [
      { failure: nativeWorkflowFailure, expected: nestedApplicationFailure },
      { failure: directApplicationFailure, expected: directApplicationFailure },
      { failure: nativeTimeoutFailure, expected: nativeTimeoutFailure },
      { failure: transportFailure, expected: transportFailure },
      { failure: nativeCancellationFailure, expected: nativeCancellationFailure },
      { failure: plainFailure, expected: plainFailure },
    ];
    let failureIndex = 0;
    const nativeCall =
      mode === 'start'
        ? mock.method(temporalClient.workflow, 'start', async () => {
            const testCase = failures[failureIndex++];
            assert.ok(testCase);
            throw testCase.failure;
          })
        : mock.method(temporalClient.workflow, 'execute', async () => {
            const testCase = failures[failureIndex++];
            assert.ok(testCase);
            throw testCase.failure;
          });
    const deadline = mock.method(
      temporalClient,
      'withDeadline',
      async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
    );

    try {
      for (const { expected } of failures) {
        await assert.rejects(runWorkflow(definition, { mode }), (error: unknown) => {
          assert.strictEqual(error, expected);
          return true;
        });
      }
      assert.equal(nestedApplicationFailure.type, 'RemoteActorMaterializationError');
      assert.deepEqual(nestedApplicationFailure.details, [
        { actorUri: 'https://remote.example/users/alice' },
      ]);
      assert.equal(nativeCall.mock.calls.length, failures.length);
    } finally {
      deadline.mock.restore();
      nativeCall.mock.restore();
    }
  });
}

test('Workflow ID callback 오류는 SDK 실행 전에 그대로 전파한다', async () => {
  type CallbackFailureWorkflow = (profileId: string) => Promise<string>;
  const failure = new Error('invalid workflow identity');
  const definition: WorkflowDefinition<CallbackFailureWorkflow> = {
    workflow: 'profileWorkflow',
    workflowIdFromArgs: () => {
      throw failure;
    },
  };
  const execute = mock.method(
    temporalClient.workflow,
    'execute',
    async () => 'unreachable' as never,
  );
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
  );

  try {
    await assert.rejects(
      runWorkflow(definition, {
        args: ['profile-1'],
        mode: 'execute',
      }),
      (error: unknown) => error === failure,
    );
    assert.equal(execute.mock.calls.length, 0);
  } finally {
    deadline.mock.restore();
    execute.mock.restore();
  }
});

test('update-with-start mode는 WorkflowUpdateFailedError의 ApplicationFailure를 그대로 전파한다', async () => {
  type Workflow = (input: string) => Promise<void>;
  const definition: WorkflowUpdateDefinition<Workflow, string, [string]> = {
    workflow: 'profileBlockWorkflow',
    update: 'profileBlockUpdate',
    workflowIdFromArgs: (input) => `profile-block:${input}`,
  };
  const applicationFailure = ApplicationFailure.nonRetryable(
    'Profile Block transition rejected',
    'ProfileBlockConflict',
  );
  const update = mock.method(temporalClient.workflow, 'executeUpdateWithStart', async () => {
    throw new WorkflowUpdateFailedError('Update failed', applicationFailure);
  });
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
  );

  try {
    await assert.rejects(
      runWorkflow(definition, {
        args: ['profile-1'],
        updateArgs: ['profile-1'],
        updateId: 'block',
        mode: 'update-with-start',
        workflowIdConflictPolicy: 'USE_EXISTING',
        workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      }),
      (error: unknown) => error === applicationFailure,
    );
    assert.equal(update.mock.calls.length, 1);
  } finally {
    deadline.mock.restore();
    update.mock.restore();
  }
});

test('update-result mode는 기존 Workflow의 Update 결과를 캐시에서 반환하고 새 실행을 시작하지 않는다', async () => {
  type PostCreateWorkflow = (input: { admissionId: string }) => Promise<void>;
  type PostCreateResult = { postId: string };
  const input = { admissionId: 'admission-1' };
  const workflowId = 'post-create:admission-1';
  const updateId = 'payload-hash-1';
  const result = { postId: 'post-1' } satisfies PostCreateResult;
  const definition: WorkflowUpdateDefinition<PostCreateWorkflow, PostCreateResult, []> = {
    workflow: 'postCreateWorkflow',
    update: 'createPost',
    workflowIdFromArgs: (command) => `post-create:${command.admissionId}`,
  };
  const updateResult = {
    result: async () => result,
  };
  const updateHandle = {
    getUpdateHandle: (receivedUpdateId: string) => {
      assert.equal(receivedUpdateId, updateId);
      return updateResult;
    },
  };
  const getHandle = mock.method(
    temporalClient.workflow,
    'getHandle',
    (receivedWorkflowId: string) => {
      assert.equal(receivedWorkflowId, workflowId);
      return updateHandle as never;
    },
  );
  const start = mock.method(temporalClient.workflow, 'start', async () => {
    throw new Error('update-result mode must not start a Workflow');
  });
  const executeUpdateWithStart = mock.method(
    temporalClient.workflow,
    'executeUpdateWithStart',
    async () => {
      throw new Error('update-result mode must not execute Update with start');
    },
  );
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
  );

  try {
    assert.deepEqual(
      await runWorkflow(definition, {
        args: [input],
        mode: 'update-result',
        updateId,
      }),
      result,
    );
    assert.equal(getHandle.mock.calls.length, 1);
    assert.equal(start.mock.calls.length, 0);
    assert.equal(executeUpdateWithStart.mock.calls.length, 0);
    assert.equal(deadline.mock.calls.length, 1);
  } finally {
    deadline.mock.restore();
    executeUpdateWithStart.mock.restore();
    start.mock.restore();
    getHandle.mock.restore();
  }
});

test('update-result mode는 기존 Workflow가 없으면 WorkflowNotFoundError를 그대로 전파한다', async () => {
  type PostCreateWorkflow = (input: { admissionId: string }) => Promise<void>;
  type PostCreateResult = { postId: string };
  const input = { admissionId: 'missing-admission' };
  const workflowId = 'post-create:missing-admission';
  const updateId = 'payload-hash-missing';
  const notFound = new WorkflowNotFoundError('Workflow not found', workflowId, undefined);
  const definition: WorkflowUpdateDefinition<PostCreateWorkflow, PostCreateResult, []> = {
    workflow: 'postCreateWorkflow',
    update: 'createPost',
    workflowIdFromArgs: (command) => `post-create:${command.admissionId}`,
  };
  const getHandle = mock.method(
    temporalClient.workflow,
    'getHandle',
    () =>
      ({
        getUpdateHandle: () => ({
          result: async () => {
            throw notFound;
          },
        }),
      }) as never,
  );
  const start = mock.method(temporalClient.workflow, 'start', async () => {
    throw new Error('update-result mode must not start a Workflow');
  });
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
  );

  try {
    await assert.rejects(
      runWorkflow(definition, { args: [input], mode: 'update-result', updateId }),
      (error: unknown) => error === notFound,
    );
    assert.equal(start.mock.calls.length, 0);
  } finally {
    deadline.mock.restore();
    start.mock.restore();
    getHandle.mock.restore();
  }
});

test('update-result mode는 기존 Update 결과 조회의 일시적 오류를 원본으로 전파하고 새 실행을 시작하지 않는다', async () => {
  type PostCreateWorkflow = (input: { admissionId: string }) => Promise<void>;
  type PostCreateResult = { postId: string };
  const transientFailure = new ServiceError('Temporal update result unavailable');
  const definition: WorkflowUpdateDefinition<PostCreateWorkflow, PostCreateResult, []> = {
    workflow: 'postCreateWorkflow',
    update: 'createPost',
    workflowIdFromArgs: (command) => `post-create:${command.admissionId}`,
  };
  const getHandle = mock.method(
    temporalClient.workflow,
    'getHandle',
    () =>
      ({
        getUpdateHandle: () => ({
          result: async () => {
            throw transientFailure;
          },
        }),
      }) as never,
  );
  const start = mock.method(temporalClient.workflow, 'start', async () => {
    throw new Error('update-result mode must not start a Workflow');
  });
  const deadline = mock.method(
    temporalClient,
    'withDeadline',
    async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
  );

  try {
    await assert.rejects(
      runWorkflow(definition, {
        args: [{ admissionId: 'transient-admission' }],
        mode: 'update-result',
        updateId: 'payload-hash-transient',
      }),
      (error: unknown) => error === transientFailure,
    );
    assert.equal(start.mock.calls.length, 0);
  } finally {
    deadline.mock.restore();
    start.mock.restore();
    getHandle.mock.restore();
  }
});
