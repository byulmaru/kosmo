import { hashedWorkflowId } from './workflow-id';
import type { PostContentDocumentV1 } from '../post-content';
import type { WorkflowDefinition, WorkflowDefinitionWithLegacyId } from './client';
import type { ActivityPubPostCreateInput } from './post-create';

export const REMOTE_POST_LOOKUP_WORKFLOW_TYPE = 'remotePostLookupWorkflow';
export const REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
export const REMOTE_POST_CREATE_WORKFLOW_TYPE = 'remotePostCreateWorkflow';

export type RemotePostCreateWorkflowArgs = {
  readonly input: ActivityPubPostCreateInput;
  readonly requestId: string;
};

export type RemotePostCreateWorkflowResult =
  | {
      readonly authorProfileId: string;
      readonly postId: string;
      readonly replyParentFallback?: boolean;
      readonly status: 'created' | 'duplicate';
    }
  | {
      readonly reason: 'note_media_validation_rejected' | 'reply_profile_blocked';
      readonly status: 'rejected';
    };

export const remotePostCreateWorkflow: WorkflowDefinition<
  (args: RemotePostCreateWorkflowArgs) => Promise<RemotePostCreateWorkflowResult>
> = {
  workflow: REMOTE_POST_CREATE_WORKFLOW_TYPE,
  workflowIdFromArgs: ({ requestId }) => `${REMOTE_POST_CREATE_WORKFLOW_TYPE}:${requestId}`,
};

export const REMOTE_POST_EDIT_WORKFLOW_TYPE = 'remotePostEditWorkflow';

export type RemotePostEditMediaCandidate = {
  readonly altText: string | null;
  readonly mediaType: string | null;
  readonly url: string;
};

export type RemotePostEditInput = {
  readonly requestId: string;
  readonly postId: string;
  readonly authorProfileId: string;
  readonly document: PostContentDocumentV1;
  readonly hashtagNames: readonly string[];
  readonly media: readonly RemotePostEditMediaCandidate[];
  readonly mentionProfileIds: readonly string[];
  readonly editedAt: string;
};

export type RemotePostEditResult =
  | { readonly status: 'updated'; readonly postId: string; readonly contentId: string }
  | { readonly status: 'unchanged' | 'stale' | 'inactive'; readonly postId: string };

export const remotePostEditWorkflow: WorkflowDefinition<
  (input: RemotePostEditInput) => Promise<RemotePostEditResult>
> = {
  workflow: REMOTE_POST_EDIT_WORKFLOW_TYPE,
  workflowIdFromArgs: (input) => hashedWorkflowId(REMOTE_POST_EDIT_WORKFLOW_TYPE, input.requestId),
};

export type RemotePostLookupInput = {
  readonly objectUri: string;
  readonly signingProfileId?: string;
  readonly advertisingActorUri?: string;
  readonly maxDocumentBytes?: number;
};

export type RemotePostLookupResult =
  | {
      readonly status: 'created' | 'duplicate';
      readonly postId: string;
      readonly authorProfileId: string;
      readonly documentBytes: number;
    }
  | {
      readonly status: 'rejected';
      readonly reason:
        | 'document_budget_exceeded'
        | 'invalid_note'
        | 'note_content_length_exceeded'
        | 'note_mention_limit_exceeded'
        | 'no_active_local_mention'
        | 'unsupported_note'
        | 'unusable_author';
      readonly documentBytes: number;
    };

const remotePostLookupPayload = (input: RemotePostLookupInput): string =>
  JSON.stringify([
    input.objectUri,
    input.signingProfileId ?? 'configured-local',
    input.advertisingActorUri ?? 'any-author',
    input.maxDocumentBytes ?? REMOTE_POST_LOOKUP_MAX_DOCUMENT_BYTES,
  ]);

export const remotePostLookupWorkflow: WorkflowDefinitionWithLegacyId<
  (input: RemotePostLookupInput) => Promise<RemotePostLookupResult>
> = {
  workflow: REMOTE_POST_LOOKUP_WORKFLOW_TYPE,
  workflowIdFromArgs: (input) =>
    hashedWorkflowId(REMOTE_POST_LOOKUP_WORKFLOW_TYPE, remotePostLookupPayload(input)),
  legacyWorkflowIdFromArgs: (input) =>
    `${REMOTE_POST_LOOKUP_WORKFLOW_TYPE}:${remotePostLookupPayload(input)}`,
};
