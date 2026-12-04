import '@kosmo/core/polyfill';

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { InstanceKind, InstanceState, ProfileFollowPolicy, ProfileState } from '@kosmo/core/enums';
import { KOSMO_TASK_QUEUE } from '@kosmo/core/temporal/task-queue';
import { ApplicationFailure } from '@temporalio/activity';
import { WithStartWorkflowOperation } from '@temporalio/client';
import { Worker } from '@temporalio/worker';
import { inArray } from 'drizzle-orm';
import { createTestWorkflowEnvironment, testWorkflowSource } from './temporal-test-environment.js';
import type {
  ProfileLifecycleCommand,
  ProfileLifecycleTransitionResult,
} from '@kosmo/core/temporal/profile-lifecycle';

process.env.DATABASE_URL ??= 'postgres://kosmo:kosmo@localhost:54329/kosmo_test';

const environment = await createTestWorkflowEnvironment();
process.env.TEMPORAL_ADDRESS = environment.address;
process.env.TEMPORAL_NAMESPACE = environment.namespace ?? 'default';

const [
  { PROFILE_LIFECYCLE_UPDATE_NAME, profileLifecycleWorkflow },
  { db, firstOrThrow, Instances, pg, Profiles },
  activities,
] = await Promise.all([
  import('@kosmo/core/temporal/profile-lifecycle'),
  import('@kosmo/core/db'),
  import('./activities'),
]);
const profileIds = new Set<string>();
const instanceIds = new Set<string>();

type DeleteActorInput = { readonly deleteId: string; readonly profileId: string };
type SuspensionUpdateInput = {
  readonly profileId: string;
  readonly suspended: boolean;
  readonly updateId: string;
};

// Each test replaces these before it starts a lifecycle, so the worker
// records the federation calls the Workflow makes in commit order.
const stubs: {
  deleteActor: (input: DeleteActorInput) => Promise<void>;
  suspensionUpdate: (input: SuspensionUpdateInput) => Promise<void>;
} = {
  deleteActor: async () => {},
  suspensionUpdate: async () => {},
};

const createLocalProfile = async (): Promise<string> => {
  const suffix = randomUUID();
  const instance = await db
    .insert(Instances)
    .values({ domain: `${suffix}.example`, kind: InstanceKind.LOCAL, state: InstanceState.ACTIVE })
    .returning()
    .then(firstOrThrow);
  instanceIds.add(instance.id);
  const profile = await db
    .insert(Profiles)
    .values({
      displayName: suffix,
      followPolicy: ProfileFollowPolicy.OPEN,
      handle: suffix,
      instanceId: instance.id,
      normalizedHandle: suffix,
      state: ProfileState.ACTIVE,
    })
    .returning()
    .then(firstOrThrow);
  profileIds.add(profile.id);
  return profile.id;
};

const startLifecycleUpdate = (profileId: string, command: ProfileLifecycleCommand) =>
  environment.client.workflow.startUpdateWithStart(PROFILE_LIFECYCLE_UPDATE_NAME, {
    args: [command],
    updateId: `${PROFILE_LIFECYCLE_UPDATE_NAME}:${randomUUID()}`,
    waitForStage: 'ACCEPTED',
    startWorkflowOperation: new WithStartWorkflowOperation(profileLifecycleWorkflow.workflow, {
      args: [{ profileId }],
      taskQueue: KOSMO_TASK_QUEUE,
      workflowId: profileLifecycleWorkflow.workflowIdFromArgs({ profileId }),
      workflowIdConflictPolicy: 'USE_EXISTING',
      workflowIdReusePolicy: 'ALLOW_DUPLICATE',
    }),
  });

const runUpdate = async (profileId: string, command: ProfileLifecycleCommand) => {
  const update = await startLifecycleUpdate(profileId, command);
  const result = (await update.result()) as ProfileLifecycleTransitionResult;
  const runHandle = environment.client.workflow.getHandle(
    profileLifecycleWorkflow.workflowIdFromArgs({ profileId }),
    update.workflowRunId,
  );
  return { result, runHandle };
};

const waitUntil = async (predicate: () => boolean): Promise<void> => {
  while (!predicate()) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const worker = await Worker.create({
  activities: {
    ...activities,
    sendLocalProfileDeleteActivity: (input: DeleteActorInput) => stubs.deleteActor(input),
    sendLocalProfileSuspensionUpdateActivity: (input: SuspensionUpdateInput) =>
      stubs.suspensionUpdate(input),
  },
  connection: environment.nativeConnection,
  namespace: environment.namespace,
  taskQueue: KOSMO_TASK_QUEUE,
  ...testWorkflowSource,
});
const workerRun = worker.run();

after(async () => {
  try {
    if (worker.getState() === 'RUNNING') {
      worker.shutdown();
    }
    await workerRun;
  } finally {
    if (profileIds.size > 0) {
      await db.delete(Profiles).where(inArray(Profiles.id, [...profileIds]));
    }
    if (instanceIds.size > 0) {
      await db.delete(Instances).where(inArray(Instances.id, [...instanceIds]));
    }
    await pg.end();
    await environment.teardown();
  }
});

test(
  'DELETE returns TRANSITIONED and then delivers the DELETE_ACTOR effect',
  { timeout: 120_000 },
  async () => {
    const profileId = await createLocalProfile();
    const deliveries: DeleteActorInput[] = [];
    stubs.deleteActor = async (input) => {
      deliveries.push(input);
    };

    const { result, runHandle } = await runUpdate(profileId, { kind: 'DELETE' });

    assert.deepEqual(result, { kind: 'TRANSITIONED' });
    await runHandle.result();
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0]?.profileId, profileId);
    assert.ok(deliveries[0]?.deleteId);
  },
);

test(
  'the Update resolves with the committed result before a held effect drains',
  { timeout: 120_000 },
  async () => {
    const profileId = await createLocalProfile();
    const releaseEffect = Promise.withResolvers<void>();
    const effectStarted = Promise.withResolvers<void>();
    stubs.deleteActor = async () => {
      effectStarted.resolve();
      await releaseEffect.promise;
    };

    try {
      const { result, runHandle } = await runUpdate(profileId, { kind: 'DELETE' });
      assert.deepEqual(result, { kind: 'TRANSITIONED' });

      await effectStarted.promise;
      releaseEffect.resolve();
      await runHandle.result();
    } finally {
      releaseEffect.resolve();
    }
  },
);

test(
  'SUSPEND then RESTORE deliver suspension updates in commit order',
  { timeout: 120_000 },
  async () => {
    const profileId = await createLocalProfile();
    const delivered: boolean[] = [];
    stubs.suspensionUpdate = async ({ suspended }) => {
      delivered.push(suspended);
    };

    const suspend = await runUpdate(profileId, { kind: 'SUSPEND', reason: 'spam' });
    const restore = await runUpdate(profileId, { kind: 'RESTORE' });

    assert.deepEqual(suspend.result, { kind: 'TRANSITIONED' });
    assert.deepEqual(restore.result, { kind: 'TRANSITIONED' });
    await waitUntil(() => delivered.length === 2);
    assert.deepEqual(delivered, [true, false]);
  },
);

test(
  'an effect failure keeps the committed result and fails the lifecycle run',
  { timeout: 120_000 },
  async () => {
    const profileId = await createLocalProfile();
    let attempts = 0;
    stubs.deleteActor = async () => {
      attempts += 1;
      throw ApplicationFailure.nonRetryable('federation rejected');
    };

    const { result, runHandle } = await runUpdate(profileId, { kind: 'DELETE' });

    assert.deepEqual(result, { kind: 'TRANSITIONED' });
    await assert.rejects(runHandle.result());
    assert.equal(attempts, 1);
  },
);
