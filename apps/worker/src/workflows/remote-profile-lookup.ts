import {
  HASHED_WORKFLOW_ID_PATCH,
  legacyRemoteProfileRefreshWorkflowId,
  remoteProfileRefreshWorkflow,
} from '@kosmo/core/temporal/workflows';
import {
  ApplicationFailure,
  ChildWorkflowCancellationType,
  deprecatePatch,
  log,
  ParentClosePolicy,
  patched,
  proxyActivities,
  WorkflowIdReusePolicy,
} from '@temporalio/workflow';
import { z } from 'zod';
import { workflowActivityOptions } from './activity-options';
import { runChildWorkflow } from './child';
import type {
  RemoteProfileActorLookupInput,
  RemoteProfileLookupInput,
  RemoteProfileMaterializationInput,
} from '@kosmo/core/temporal/workflows';
import type * as activities from '../activities';

const {
  lookupRemoteActorUriActivity,
  getRemoteProfileActorStateActivity,
  fetchRemoteProfileActorActivity,
  applyRemoteProfileActorActivity,
  recoverRemoteProfileActorActivity,
} = proxyActivities<typeof activities>(workflowActivityOptions);

const httpUriSchema = z.url().refine((value) => {
  const uri = new URL(value);
  return (uri.protocol === 'http:' || uri.protocol === 'https:') && uri.hostname !== '';
});

const activityUriSchema = httpUriSchema.optional();
const receiptSchema = z.strictObject({
  activityUri: activityUriSchema,
  receivedAt: z.iso.datetime(),
});
const remoteProfileLookupInputSchema = z.union([
  z.strictObject({
    domain: z.string().min(1),
    handle: z.string().min(1),
    profileId: z.string().min(1).optional(),
  }),
  z.strictObject({
    actorUri: httpUriSchema,
    contextOrigin: httpUriSchema.optional(),
    profileId: z.string().min(1).optional(),
    receipt: receiptSchema.optional(),
  }),
]);

const parseRemoteProfileLookupInput = (value: unknown): RemoteProfileLookupInput => {
  const result = remoteProfileLookupInputSchema.safeParse(value);
  if (result.success) {
    return result.data;
  }

  throw ApplicationFailure.nonRetryable(
    result.error.issues[0]?.message ?? 'Remote profile lookup input is invalid',
  );
};

const startRefreshIfNeeded = async (
  input: RemoteProfileMaterializationInput,
  state: { readonly profileId: string; readonly needsRefresh: boolean },
): Promise<string> => {
  if (!state.needsRefresh) {
    return state.profileId;
  }

  const refreshWorkflow = patched(HASHED_WORKFLOW_ID_PATCH)
    ? remoteProfileRefreshWorkflow
    : { ...remoteProfileRefreshWorkflow, workflowIdFromArgs: legacyRemoteProfileRefreshWorkflowId };
  try {
    await runChildWorkflow(refreshWorkflow, {
      mode: 'start',
      args: [input],
      cancellationType: ChildWorkflowCancellationType.ABANDON,
      parentClosePolicy: ParentClosePolicy.ABANDON,
      workflowIdReusePolicy: WorkflowIdReusePolicy.ALLOW_DUPLICATE,
    });
  } catch (error: unknown) {
    if (!(error instanceof Error && error.name === 'WorkflowExecutionAlreadyStartedError')) {
      log.error('Remote profile refresh child failed to start', {
        actorUri: input.actorUri,
        error: error instanceof Error ? error.message : String(error),
        profileId: input.profileId ?? null,
      });
    }
  }

  return state.profileId;
};

export async function remoteProfileLookupWorkflow(
  input: RemoteProfileLookupInput,
): Promise<string | null> {
  const parsedInput = parseRemoteProfileLookupInput(input);
  deprecatePatch('remote-profile-activity-split-v1');

  let actorInput: RemoteProfileActorLookupInput;
  if ('domain' in parsedInput) {
    const actorUri = await lookupRemoteActorUriActivity(parsedInput);
    if (actorUri === null) {
      return null;
    }

    actorInput = {
      actorUri,
      ...(parsedInput.profileId ? { profileId: parsedInput.profileId } : {}),
    };
  } else {
    actorInput = parsedInput;
  }

  const materializationInput: RemoteProfileMaterializationInput = {
    actorUri: actorInput.actorUri,
    ...(actorInput.contextOrigin === undefined ? {} : { contextOrigin: actorInput.contextOrigin }),
    ...(actorInput.profileId === undefined ? {} : { profileId: actorInput.profileId }),
  };
  const state = await getRemoteProfileActorStateActivity({ actorUri: actorInput.actorUri });
  if (state !== null) {
    if (actorInput.receipt) {
      await recoverRemoteProfileActorActivity({ actorUri: actorInput.actorUri });
    }
    return startRefreshIfNeeded(materializationInput, state);
  }

  const document = await fetchRemoteProfileActorActivity(materializationInput);
  return applyRemoteProfileActorActivity({ actorUri: materializationInput.actorUri, ...document });
}
