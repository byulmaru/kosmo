import {
  HASHED_WORKFLOW_ID_PATCH,
  legacyRemotePostLookupWorkflowId,
  REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES,
  remotePostLookupWorkflow,
} from '@kosmo/core/temporal/workflows';
import {
  ApplicationFailure,
  deprecatePatch,
  patched,
  proxyActivities,
  WorkflowIdReusePolicy,
} from '@temporalio/workflow';
import { workflowActivityOptions } from './activity-options';
import { runChildWorkflow } from './child';
import type {
  RemotePostLookupResult,
  RemoteProfileFeaturedSyncInput,
} from '@kosmo/core/temporal/workflows';
import type * as activities from '../activities';

export type { RemoteProfileFeaturedSyncInput } from '@kosmo/core/temporal/workflows';

const { collectRemoteFeaturedItemsActivity, replaceRemoteFeaturedActivity } =
  proxyActivities<typeof activities>(workflowActivityOptions);

export async function remoteProfileFeaturedWorkflow(
  input: RemoteProfileFeaturedSyncInput,
): Promise<void> {
  deprecatePatch('remote-profile-featured-post-lookup-v1');

  const collection = await collectRemoteFeaturedItemsActivity(input);
  if (collection === null) {
    return;
  }

  const lookupWorkflow = patched(HASHED_WORKFLOW_ID_PATCH)
    ? remotePostLookupWorkflow
    : { ...remotePostLookupWorkflow, workflowIdFromArgs: legacyRemotePostLookupWorkflowId };
  let remainingDocumentBytes = REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES - collection.documentBytes;
  const postIds: string[] = [];
  for (const objectUri of collection.itemUris) {
    const result: RemotePostLookupResult = await runChildWorkflow(lookupWorkflow, {
      mode: 'execute',
      args: [
        {
          objectUri,
          advertisingActorUri: input.actorUri,
          maxDocumentBytes: remainingDocumentBytes,
          ...(collection.signingProfileId === undefined
            ? {}
            : { signingProfileId: collection.signingProfileId }),
        },
      ],
      workflowIdReusePolicy: WorkflowIdReusePolicy.ALLOW_DUPLICATE,
    });
    if (result.status === 'rejected') {
      throw ApplicationFailure.nonRetryable(
        `Featured Note rejected: ${result.reason}`,
        'RemoteFeaturedNoteRejected',
      );
    }
    if (result.authorProfileId !== input.profileId) {
      throw ApplicationFailure.nonRetryable(
        'Featured Note rejected: existing post belongs to another profile',
        'RemoteFeaturedPostOwnerMismatch',
      );
    }
    remainingDocumentBytes -= result.documentBytes;
    postIds.push(result.postId);
  }

  await replaceRemoteFeaturedActivity({ profileId: input.profileId, postIds });
}
