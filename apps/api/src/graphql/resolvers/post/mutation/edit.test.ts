import assert from 'node:assert/strict';
import test from 'node:test';
import { db, Instances, Media, Posts, Profiles } from '@kosmo/core/db';
import { InstanceKind, InstanceState, MediaSource, MediaState } from '@kosmo/core/enums';
import { MediaProcessingError, ValidationError } from '@kosmo/core/error';
import { encodeGlobalId } from '@kosmo/core/global-id';
import { temporalClient } from '@kosmo/core/temporal/client';
import { MEDIA_UPLOAD_METADATA_PUBLISH_UPDATE_NAME } from '@kosmo/core/temporal/media-upload';
import { postEditWorkflow } from '@kosmo/core/temporal/post';
import { PgDialect } from 'drizzle-orm/pg-core';
import { graphql } from 'graphql';
import { schema } from '@/graphql/schema';
import type { TestContext } from 'node:test';
import type { MediaPublicationMetadata } from '@kosmo/core/media-metadata';
import type {
  MediaUploadPublishInput,
  MediaUploadPublishResult,
  MediaUploadWithMetadataWorkflowInput,
} from '@kosmo/core/temporal/media-upload';
import type { PostEditInput } from '@kosmo/core/temporal/post';
import type { SQL } from 'drizzle-orm';
import type { ExecutionResult } from 'graphql';

const accountId = '00000000-0000-4000-8000-000000000001';
const profileId = '00000000-0000-4000-8000-000000000002';
const postId = '00000000-0000-4000-8000-000000000003';
const existingMediaId = '00000000-0000-4000-8000-000000000004';
const newMediaId = '00000000-0000-4000-8000-000000000005';
const newUploadId = '00000000-0000-4000-8000-000000000007';
const localInstanceId = '00000000-0000-4000-8000-000000000020';

const editPostSource = `
  mutation EditPost($input: EditPostInput!) {
    editPost(input: $input) {
      post { id }
    }
  }
`;

const editOutcome = {
  ok: true,
  result: { postId, status: 'updated', contentId: '00000000-0000-4000-8000-000000000030' },
};

const mockTemporalDeadline = (t: TestContext) =>
  t.mock.method(
    temporalClient,
    'withDeadline',
    async (_deadline: number | Date, callback: () => Promise<unknown>) => callback(),
  );

const setupMediaStorageHead = (t: TestContext) => {
  const previousOrigin = process.env.MEDIA_STORAGE_SERVICE_ORIGIN;
  const previousApiKey = process.env.MEDIA_STORAGE_SERVICE_API_KEY;
  process.env.MEDIA_STORAGE_SERVICE_ORIGIN = 'https://storage.example';
  process.env.MEDIA_STORAGE_SERVICE_API_KEY = 'test-key';
  t.after(() => {
    if (previousOrigin === undefined) {
      delete process.env.MEDIA_STORAGE_SERVICE_ORIGIN;
    } else {
      process.env.MEDIA_STORAGE_SERVICE_ORIGIN = previousOrigin;
    }
    if (previousApiKey === undefined) {
      delete process.env.MEDIA_STORAGE_SERVICE_API_KEY;
    } else {
      process.env.MEDIA_STORAGE_SERVICE_API_KEY = previousApiKey;
    }
  });
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(null, {
        status: 200,
        headers: {
          'content-length': '1',
          'content-type': 'image/png',
          'last-modified': new Date().toUTCString(),
        },
      }),
  );
};

// Publication lookups only: Media rows, the author Profile, the local Instance, and the response Post.
// The workflow persists publication metadata, which the stored-rights re-check reads back.
const postLoaderQuery = () => ({
  innerJoin: () => ({
    innerJoin: () => ({ where: async () => [{ id: postId }] }),
  }),
});

// Visibility predicates embed subqueries built as db.select(fields).from(alias). Those are never
// executed, so they come from the real builder. Mocked reads cover only the direct loader tables.
const realDbSelect = db.select.bind(db) as unknown as (...args: unknown[]) => {
  from: (table: unknown) => unknown;
};
const isDirectReadTable = (table: unknown) =>
  [Media, Posts, Profiles, Instances].some((directTable) => directTable === table);

const setupPublicationLookups = (
  t: TestContext,
  rows: { id: string; source: MediaSource; state: MediaState; storageReference: string | null }[],
) => {
  const publicationMetadataByMediaId = new Map<string, MediaPublicationMetadata>();
  const previousOrigin = process.env.PUBLIC_ORIGIN;
  process.env.PUBLIC_ORIGIN = 'https://kosmo.example';
  t.after(() => {
    if (previousOrigin === undefined) {
      delete process.env.PUBLIC_ORIGIN;
    } else {
      process.env.PUBLIC_ORIGIN = previousOrigin;
    }
  });

  const publicationAuthor = {
    displayName: 'Public author',
    domain: 'kosmo.example',
    handle: 'author',
    instanceId: localInstanceId,
    joinedInstanceId: localInstanceId,
  };
  const localInstance = {
    canonicalOrigin: 'https://kosmo.example',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    domain: 'kosmo.example',
    id: localInstanceId,
    kind: InstanceKind.LOCAL,
    state: InstanceState.ACTIVE,
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  };
  t.mock.method(
    db,
    'select',
    (...args: unknown[]) =>
      ({
        from: (table: unknown) => {
          if (!isDirectReadTable(table)) {
            return realDbSelect(...args).from(table);
          }
          if (table === Media) {
            return {
              where: (condition: unknown) => {
                const params = new PgDialect().sqlToQuery(condition as SQL).params;
                const matchingRows = rows
                  .filter(({ id }) => params.includes(id))
                  .map((row) => ({
                    ...row,
                    publicationMetadata: publicationMetadataByMediaId.get(row.id) ?? null,
                    url: null,
                  }));
                return Object.assign(Promise.resolve(matchingRows), {
                  limit: async (limit: number) => {
                    assert.equal(limit, 1);
                    return matchingRows.slice(0, 1);
                  },
                });
              },
            };
          }
          if (table === Posts) {
            return postLoaderQuery();
          }
          if (table === Profiles) {
            return {
              innerJoin: () => ({ where: () => ({ limit: async () => [publicationAuthor] }) }),
            };
          }
          if (table === Instances) {
            return { where: () => ({ limit: async () => [localInstance] }) };
          }
          assert.fail(`Unexpected Media publication lookup: ${String(table)}`);
        },
      }) as never,
  );
  return {
    persistPublicationMetadata: (
      mediaId: string,
      publicationMetadata: MediaPublicationMetadata,
    ) => {
      publicationMetadataByMediaId.set(mediaId, publicationMetadata);
    },
  };
};

const setupWorkflowUpdates = (
  t: TestContext,
  publications: ReadonlyMap<string, MediaUploadPublishResult>,
  persistPublicationMetadata?: (
    mediaId: string,
    publicationMetadata: MediaPublicationMetadata,
  ) => void,
) => {
  const publishInputs: MediaUploadPublishInput[] = [];
  const publishWorkflowInputs: MediaUploadWithMetadataWorkflowInput[] = [];
  const editInputs: PostEditInput[] = [];
  const executeUpdateWithStart = t.mock.method(
    temporalClient.workflow,
    'executeUpdateWithStart',
    async (updateName: unknown, options: unknown) => {
      const request = options as {
        args: readonly unknown[];
        startWorkflowOperation: { options: { args: readonly unknown[] } };
      };
      if (updateName === MEDIA_UPLOAD_METADATA_PUBLISH_UPDATE_NAME) {
        const workflowInput = request.startWorkflowOperation.options
          .args[0] as MediaUploadWithMetadataWorkflowInput;
        publishInputs.push(request.args[0] as MediaUploadPublishInput);
        publishWorkflowInputs.push(workflowInput);
        persistPublicationMetadata?.(workflowInput.mediaId, workflowInput.publicationMetadata);
        const result = publications.get(workflowInput.mediaId);
        assert.ok(result);
        return result as never;
      }
      assert.equal(updateName, postEditWorkflow.update);
      editInputs.push(request.startWorkflowOperation.options.args[0] as PostEditInput);
      return editOutcome as never;
    },
  );
  return { editInputs, executeUpdateWithStart, publishInputs, publishWorkflowInputs };
};

type EditPostResult = {
  editPost: {
    post: { id: string } | null;
  };
};

const editPost = (input: Record<string, unknown>) =>
  graphql({
    schema,
    source: editPostSource,
    variableValues: {
      input: {
        bodyText: 'edited body',
        id: encodeGlobalId('Post', postId),
        media: [],
        sensitiveMedia: false,
        ...input,
      },
    },
    contextValue: {
      session: {
        accountId,
        profile: { id: profileId, role: 'MEMBER' },
      },
    },
  }) as Promise<ExecutionResult<EditPostResult>>;

test('editPost rejects a newMedia ID that is not listed in media', async (t) => {
  const select = t.mock.method(db, 'select', () => {
    throw new Error('Unexpected Media lookup');
  });
  const { editInputs, executeUpdateWithStart } = setupWorkflowUpdates(t, new Map());
  const result = await editPost({
    media: [encodeGlobalId('Media', existingMediaId)],
    newMedia: [{ mediaId: encodeGlobalId('Media', newMediaId) }],
  });

  const error = result.errors?.[0]?.originalError;
  assert.ok(error instanceof ValidationError);
  assert.equal(error.field, 'newMedia.0');
  assert.equal(select.mock.callCount(), 0);
  assert.equal(executeUpdateWithStart.mock.callCount(), 0);
  assert.equal(editInputs.length, 0);
});

test('editPost rejects duplicate newMedia IDs', async (t) => {
  const select = t.mock.method(db, 'select', () => {
    throw new Error('Unexpected Media lookup');
  });
  const { editInputs, executeUpdateWithStart } = setupWorkflowUpdates(t, new Map());
  const newMediaGlobalId = encodeGlobalId('Media', newMediaId);
  const result = await editPost({
    media: [newMediaGlobalId],
    newMedia: [{ mediaId: newMediaGlobalId }, { mediaId: newMediaGlobalId }],
  });

  const error = result.errors?.[0]?.originalError;
  assert.ok(error instanceof ValidationError);
  assert.equal(error.field, 'newMedia.1');
  assert.equal(select.mock.callCount(), 0);
  assert.equal(executeUpdateWithStart.mock.callCount(), 0);
  assert.equal(editInputs.length, 0);
});

test('editPost rejects with MEDIA_PROCESSING and skips the edit workflow while new Media is processing', async (t) => {
  setupMediaStorageHead(t);
  const { persistPublicationMetadata } = setupPublicationLookups(t, [
    {
      id: newMediaId,
      source: MediaSource.LOCAL,
      state: MediaState.UPLOADING,
      storageReference: 'nexus:v1:' + newUploadId,
    },
  ]);
  const { editInputs, publishInputs } = setupWorkflowUpdates(
    t,
    new Map<string, MediaUploadPublishResult>([
      [newMediaId, { status: 'processing', id: newMediaId }],
    ]),
    persistPublicationMetadata,
  );
  const execute = t.mock.method(temporalClient.workflow, 'execute');
  const start = t.mock.method(temporalClient.workflow, 'start');
  mockTemporalDeadline(t);

  const result = await editPost({
    media: [encodeGlobalId('Media', newMediaId)],
    newMedia: [{ mediaId: encodeGlobalId('Media', newMediaId) }],
  });

  const error = result.errors?.[0]?.originalError;
  assert.ok(error instanceof MediaProcessingError);
  assert.equal(error.code, 'MEDIA_PROCESSING');
  assert.equal(publishInputs.length, 1);
  assert.equal(editInputs.length, 0);
  assert.equal(execute.mock.callCount(), 0);
  assert.equal(start.mock.callCount(), 0);
});

test('editPost publishes new Media without the AI prohibit filter and passes it to the edit workflow', async (t) => {
  setupMediaStorageHead(t);
  const { persistPublicationMetadata } = setupPublicationLookups(t, [
    {
      id: newMediaId,
      source: MediaSource.LOCAL,
      state: MediaState.UPLOADING,
      storageReference: 'nexus:v1:' + newUploadId,
    },
  ]);
  const { editInputs, executeUpdateWithStart, publishInputs, publishWorkflowInputs } =
    setupWorkflowUpdates(
      t,
      new Map<string, MediaUploadPublishResult>([
        [
          newMediaId,
          {
            status: 'completed',
            id: newMediaId,
            url: 'https://media.example/complete.webp',
            mediaType: 'image/webp',
          },
        ],
      ]),
      persistPublicationMetadata,
    );
  mockTemporalDeadline(t);

  const result = await editPost({
    media: [encodeGlobalId('Media', newMediaId)],
    newMedia: [{ altText: 'new alt', mediaId: encodeGlobalId('Media', newMediaId) }],
  });

  assert.deepEqual(result.errors, undefined);
  assert.equal(result.data?.editPost.post?.id, encodeGlobalId('Post', postId));
  assert.deepEqual(publishInputs, [{ applyAiProhibitFilter: false }]);
  assert.equal(publishWorkflowInputs[0]?.mediaId, newMediaId);
  assert.equal(publishWorkflowInputs[0]?.applyAiProhibitFilter, false);
  assert.equal(editInputs.length, 1);
  assert.deepEqual(editInputs[0]?.newMedia, [{ altText: 'new alt', mediaId: newMediaId }]);
  assert.deepEqual(editInputs[0]?.mediaIds, [newMediaId]);
  assert.equal(editInputs[0]?.postId, postId);
  assert.equal(executeUpdateWithStart.mock.callCount(), 2);
});

test('editPost without newMedia omits the newMedia workflow argument and skips media publication', async (t) => {
  // Only the response Post loader may read a direct table; visibility subqueries stay unexecuted SQL.
  const postReads: unknown[] = [];
  t.mock.method(
    db,
    'select',
    (...args: unknown[]) =>
      ({
        from: (table: unknown) => {
          if (!isDirectReadTable(table)) {
            return realDbSelect(...args).from(table);
          }
          assert.equal(table, Posts, 'Only the response Post may be read');
          postReads.push(table);
          return postLoaderQuery();
        },
      }) as never,
  );
  const { editInputs, executeUpdateWithStart, publishInputs } = setupWorkflowUpdates(t, new Map());
  mockTemporalDeadline(t);

  const result = await editPost({
    bodyText: 'text only edit',
    media: [encodeGlobalId('Media', existingMediaId)],
  });

  assert.deepEqual(result.errors, undefined);
  assert.equal(editInputs.length, 1);
  const [args] = editInputs;
  assert.ok(args);
  assert.equal(Object.hasOwn(args, 'newMedia'), false);
  assert.deepEqual(args.mediaIds, [existingMediaId]);
  assert.equal(publishInputs.length, 0);
  assert.deepEqual(postReads, [Posts]);
  assert.equal(executeUpdateWithStart.mock.callCount(), 1);
});
