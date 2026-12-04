import { normalizeHandle } from '../utils';
import { hashedWorkflowId, legacyPlainWorkflowId } from './workflow-id';
import type { WorkflowDefinition } from './client';

export const REMOTE_PROFILE_LOOKUP_WORKFLOW_TYPE = 'remoteProfileLookupWorkflow';

export type RemoteProfileHandleLookupInput = {
  readonly domain: string;
  readonly handle: string;
  readonly profileId?: string;
};

export type RemoteProfileMaterializationInput = {
  readonly actorUri: string;
  readonly contextOrigin?: string;
  readonly profileId?: string;
};

export type RemoteProfileActorLookupInput = {
  readonly actorUri: string;
  readonly contextOrigin?: string;
  readonly profileId?: string;
  readonly receipt?: {
    readonly activityUri?: string;
    readonly receivedAt: string;
  };
};

export type RemoteProfileLookupInput =
  | RemoteProfileHandleLookupInput
  | RemoteProfileActorLookupInput;

const remoteProfileLookupPayload = (input: RemoteProfileLookupInput): string => {
  if ('domain' in input) {
    return JSON.stringify([
      input.domain,
      normalizeHandle(input.handle),
      input.profileId ?? 'configured-local',
    ]);
  }

  return JSON.stringify([
    input.actorUri,
    input.profileId ?? 'configured-local',
    input.contextOrigin ?? 'configured-local',
    input.receipt?.activityUri ?? input.receipt?.receivedAt ?? 'without-receipt',
  ]);
};

// Pre-patch Workflow ID, used only where a child start is replayed from history.
export const legacyRemoteProfileLookupWorkflowId = (input: RemoteProfileLookupInput): string =>
  legacyPlainWorkflowId(REMOTE_PROFILE_LOOKUP_WORKFLOW_TYPE, remoteProfileLookupPayload(input));

export const remoteProfileLookupWorkflow: WorkflowDefinition<
  (input: RemoteProfileLookupInput) => Promise<string | null>
> = {
  workflow: REMOTE_PROFILE_LOOKUP_WORKFLOW_TYPE,
  workflowIdFromArgs: (input) =>
    hashedWorkflowId(REMOTE_PROFILE_LOOKUP_WORKFLOW_TYPE, remoteProfileLookupPayload(input)),
};

export const REMOTE_PROFILE_REFRESH_WORKFLOW_TYPE = 'remoteProfileRefreshWorkflow';

const remoteProfileRefreshPayload = (input: RemoteProfileMaterializationInput): string =>
  JSON.stringify(
    input.contextOrigin !== undefined
      ? [input.actorUri, input.profileId ?? 'configured-local', input.contextOrigin]
      : [input.actorUri, input.profileId ?? 'configured-local'],
  );

// Pre-patch Workflow ID, used only where a child start is replayed from history.
export const legacyRemoteProfileRefreshWorkflowId = (
  input: RemoteProfileMaterializationInput,
): string =>
  legacyPlainWorkflowId(REMOTE_PROFILE_REFRESH_WORKFLOW_TYPE, remoteProfileRefreshPayload(input));

export const remoteProfileRefreshWorkflow: WorkflowDefinition<
  (input: RemoteProfileMaterializationInput) => Promise<string>
> = {
  workflow: REMOTE_PROFILE_REFRESH_WORKFLOW_TYPE,
  workflowIdFromArgs: (input) =>
    hashedWorkflowId(REMOTE_PROFILE_REFRESH_WORKFLOW_TYPE, remoteProfileRefreshPayload(input)),
};

export type RemoteProfileUpdateInput = {
  readonly actorUri: string;
  readonly actorJsonLd: unknown;
  readonly receipt: {
    readonly activityUri?: string;
    readonly receivedAt: string;
  };
};

export const REMOTE_PROFILE_UPDATE_WORKFLOW_TYPE = 'remoteProfileUpdateWorkflow';

export const remoteProfileUpdateWorkflow: WorkflowDefinition<
  (input: RemoteProfileUpdateInput) => Promise<string | null>
> = {
  workflow: REMOTE_PROFILE_UPDATE_WORKFLOW_TYPE,
  workflowIdFromArgs: (input) =>
    hashedWorkflowId(
      REMOTE_PROFILE_UPDATE_WORKFLOW_TYPE,
      JSON.stringify([
        input.actorUri,
        input.receipt.activityUri ?? input.receipt.receivedAt,
        input.receipt.receivedAt,
      ]),
    ),
};

export type RemoteProfileFeaturedSyncInput = {
  readonly actorUri: string;
  readonly featuredUri: string;
  readonly profileId: string;
};

export const REMOTE_PROFILE_FEATURED_WORKFLOW_TYPE = 'remoteProfileFeaturedWorkflow';

export const remoteProfileFeaturedWorkflow: WorkflowDefinition<
  (input: RemoteProfileFeaturedSyncInput) => Promise<void>
> = {
  workflow: REMOTE_PROFILE_FEATURED_WORKFLOW_TYPE,
  workflowIdFromArgs: ({ profileId }) => `${REMOTE_PROFILE_FEATURED_WORKFLOW_TYPE}:${profileId}`,
};
