import assert from 'node:assert/strict';
import test from 'node:test';
import { db, Instances, Media, Posts, Profiles } from '@kosmo/core/db';
import {
  InstanceKind,
  InstanceState,
  MediaSource,
  MediaState,
  MediaUsePermission,
} from '@kosmo/core/enums';
import { MediaProcessingError, ValidationError } from '@kosmo/core/error';
import { encodeGlobalId } from '@kosmo/core/global-id';
import { postContentDocumentFromTextAndMedia } from '@kosmo/core/post-content/server';
import { temporalClient } from '@kosmo/core/temporal/client';
import { MEDIA_UPLOAD_METADATA_PUBLISH_UPDATE_NAME } from '@kosmo/core/temporal/media-upload';
import { postEditWorkflow } from '@kosmo/core/temporal/post';
import { PgDialect } from 'drizzle-orm/pg-core';
import { graphql } from 'graphql';
import { schema } from '@/graphql/schema';
import type { TestContext } from 'node:test';
import type { MediaPublicationMetadata, MediaPublicationRights } from '@kosmo/core/media-metadata';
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

// Post reads: the current revision lookup (innerJoin -> where) and the response Post loader
// (innerJoin -> innerJoin -> where). Both come from the same Posts table.
const postQuery = (revisionRows: { document: unknown; profileId: string }[]) => ({
  innerJoin: () => ({
    innerJoin: () => ({ where: async () => [{ id: postId }] }),
    where: async () => revisionRows,
  }),
});

// Visibility predicates embed subqueries built as db.select(fields).from(alias). Those are never
// executed, so they come from the real builder. Mocked reads cover only the direct loader tables.
const realDbSelect = db.select.bind(db) as unknown as (...args: unknown[]) => {
  from: (table: unknown) => unknown;
};
const isDirectReadTable = (table: unknown) =>
  [Media, Posts, Profiles, Instances].some((directTable) => directTable === table);

type MediaRow = {
  id: string;
  accountId: string;
  source: MediaSource;
  state: MediaState;
  storageReference: string | null;
  altText: string | null;
  publicationMetadata?: MediaPublicationMetadata | null;
  url?: string | null;
};

// Revision: the current Post revision contains `revisionMediaIds`. Rows: Media rows the edit reads.
const setupEditDatabase = (
  t: TestContext,
  rows: MediaRow[],
  revisionMediaIds: readonly string[],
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

  const revisionRows = [
    {
      document: postContentDocumentFromTextAndMedia(
        'edited body',
        revisionMediaIds.map((mediaId) => ({ mediaId })),
      ),
      profileId,
    },
  ];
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
  const select = t.mock.method(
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
                    url: null,
                    ...row,
                    publicationMetadata:
                      publicationMetadataByMediaId.get(row.id) ?? row.publicationMetadata ?? null,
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
            return postQuery(revisionRows);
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
    select,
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

const existingMediaRow = (
  altText: string | null = null,
  publicationMetadata: MediaPublicationMetadata | null = null,
): MediaRow => ({
  id: existingMediaId,
  accountId,
  source: MediaSource.LOCAL,
  state: MediaState.READY,
  storageReference: null,
  altText,
  publicationMetadata,
});

const newMediaRow = (overrides: Partial<MediaRow> = {}): MediaRow => ({
  id: newMediaId,
  accountId,
  source: MediaSource.LOCAL,
  state: MediaState.UPLOADING,
  storageReference: 'nexus:v1:' + newUploadId,
  altText: null,
  ...overrides,
});

const storedRights: MediaPublicationRights = {
  commercial: MediaUsePermission.DENY,
  noncommercial: MediaUsePermission.ORIGINAL,
  personal: MediaUsePermission.EDIT,
};

const storedPublicationMetadata: MediaPublicationMetadata = {
  attributionName: '@author@kosmo.example',
  attributionUrl: 'https://kosmo.example/@author',
  rights: storedRights,
};

test('editPost rejects a new item with applyAiProhibitFilter before any workflow starts', async (t) => {
  setupMediaStorageHead(t);
  setupEditDatabase(t, [existingMediaRow()], [existingMediaId]);
  const { editInputs, executeUpdateWithStart, publishInputs } = setupWorkflowUpdates(t, new Map());

  const result = await editPost({
    media: [
      {
        applyAiProhibitFilter: true,
        mediaId: encodeGlobalId('Media', newMediaId),
      },
    ],
  });

  const error = result.errors?.[0]?.originalError;
  assert.ok(error instanceof ValidationError);
  assert.equal(error.field, 'media.0.applyAiProhibitFilter');
  assert.equal(publishInputs.length, 0);
  assert.equal(executeUpdateWithStart.mock.callCount(), 0);
  assert.equal(editInputs.length, 0);
});

test('editPost rejects duplicate media IDs before reading any Media', async (t) => {
  const { select } = setupEditDatabase(t, [], []);
  const { editInputs, executeUpdateWithStart } = setupWorkflowUpdates(t, new Map());
  const mediaGlobalId = encodeGlobalId('Media', newMediaId);

  const result = await editPost({
    media: [{ mediaId: mediaGlobalId }, { mediaId: mediaGlobalId }],
  });

  const error = result.errors?.[0]?.originalError;
  assert.ok(error instanceof ValidationError);
  assert.equal(error.field, 'media');
  assert.equal(select.mock.callCount(), 0);
  assert.equal(executeUpdateWithStart.mock.callCount(), 0);
  assert.equal(editInputs.length, 0);
});

test('editPost rejects with MEDIA_PROCESSING and skips the edit workflow while new Media is processing', async (t) => {
  setupMediaStorageHead(t);
  const { persistPublicationMetadata } = setupEditDatabase(t, [newMediaRow()], [existingMediaId]);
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
    media: [{ mediaId: encodeGlobalId('Media', newMediaId) }],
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
  const { persistPublicationMetadata } = setupEditDatabase(
    t,
    [existingMediaRow(), newMediaRow()],
    [existingMediaId],
  );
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
    media: [
      { mediaId: encodeGlobalId('Media', existingMediaId) },
      { altText: 'new alt', mediaId: encodeGlobalId('Media', newMediaId) },
    ],
  });

  assert.deepEqual(result.errors, undefined);
  assert.equal(result.data?.editPost.post?.id, encodeGlobalId('Post', postId));
  assert.deepEqual(publishInputs, [{ applyAiProhibitFilter: false }]);
  assert.equal(publishWorkflowInputs[0]?.mediaId, newMediaId);
  assert.equal(publishWorkflowInputs[0]?.applyAiProhibitFilter, false);
  assert.equal(editInputs.length, 1);
  assert.deepEqual(editInputs[0]?.newMedia, [{ altText: 'new alt', mediaId: newMediaId }]);
  assert.deepEqual(editInputs[0]?.mediaIds, [existingMediaId, newMediaId]);
  assert.equal(editInputs[0]?.postId, postId);
  assert.equal(executeUpdateWithStart.mock.callCount(), 2);
});

test('editPost with only existing Media keeps unchanged Alt Text, skips publication, and omits newMedia', async (t) => {
  setupEditDatabase(t, [existingMediaRow(null)], [existingMediaId]);
  const { editInputs, executeUpdateWithStart, publishInputs } = setupWorkflowUpdates(t, new Map());
  mockTemporalDeadline(t);

  const result = await editPost({
    bodyText: 'text only edit',
    media: [{ altText: '   ', mediaId: encodeGlobalId('Media', existingMediaId) }],
  });

  assert.deepEqual(result.errors, undefined);
  assert.equal(editInputs.length, 1);
  const [args] = editInputs;
  assert.ok(args);
  assert.equal(Object.hasOwn(args, 'newMedia'), false);
  assert.deepEqual(args.mediaIds, [existingMediaId]);
  assert.equal(publishInputs.length, 0);
  assert.equal(executeUpdateWithStart.mock.callCount(), 1);
});

test('editPost rejects a changed Alt Text on existing Media', async (t) => {
  setupEditDatabase(t, [existingMediaRow('before')], [existingMediaId]);
  const { editInputs, executeUpdateWithStart, publishInputs } = setupWorkflowUpdates(t, new Map());

  const result = await editPost({
    media: [{ altText: 'after', mediaId: encodeGlobalId('Media', existingMediaId) }],
  });

  const error = result.errors?.[0]?.originalError;
  assert.ok(error instanceof ValidationError);
  assert.equal(error.field, 'media.0.altText');
  assert.equal(publishInputs.length, 0);
  assert.equal(executeUpdateWithStart.mock.callCount(), 0);
  assert.equal(editInputs.length, 0);
});

test('editPost treats the stored rights on existing Media as an unchanged retry', async (t) => {
  setupEditDatabase(t, [existingMediaRow(null, storedPublicationMetadata)], [existingMediaId]);
  const { editInputs, executeUpdateWithStart, publishInputs } = setupWorkflowUpdates(t, new Map());
  mockTemporalDeadline(t);

  const result = await editPost({
    media: [
      {
        mediaId: encodeGlobalId('Media', existingMediaId),
        rights: { commercial: 'DENY', noncommercial: 'ORIGINAL', personal: 'EDIT' },
      },
    ],
  });

  assert.deepEqual(result.errors, undefined);
  assert.equal(editInputs.length, 1);
  const [args] = editInputs;
  assert.ok(args);
  assert.equal(Object.hasOwn(args, 'newMedia'), false);
  assert.deepEqual(args.mediaIds, [existingMediaId]);
  assert.equal(publishInputs.length, 0);
  assert.equal(executeUpdateWithStart.mock.callCount(), 1);
});

test('editPost rejects rights that differ from the published rights of new Media before publication', async (t) => {
  setupEditDatabase(
    t,
    [
      newMediaRow({
        publicationMetadata: storedPublicationMetadata,
        state: MediaState.READY,
        storageReference: null,
        url: 'https://media.example/ready.webp',
      }),
    ],
    [existingMediaId],
  );
  const { editInputs, executeUpdateWithStart, publishInputs } = setupWorkflowUpdates(t, new Map());

  const result = await editPost({
    media: [
      {
        mediaId: encodeGlobalId('Media', newMediaId),
        rights: { commercial: 'ORIGINAL', noncommercial: 'ORIGINAL', personal: 'ORIGINAL' },
      },
    ],
  });

  const error = result.errors?.[0]?.originalError;
  assert.ok(error instanceof ValidationError);
  assert.equal(error.field, 'media.0.rights');
  assert.equal(publishInputs.length, 0);
  assert.equal(executeUpdateWithStart.mock.callCount(), 0);
  assert.equal(editInputs.length, 0);
});

test('editPost accepts the same rights as the published new Media and passes it to the edit workflow', async (t) => {
  setupMediaStorageHead(t);
  setupEditDatabase(
    t,
    [
      newMediaRow({
        publicationMetadata: storedPublicationMetadata,
        state: MediaState.READY,
        storageReference: null,
        url: 'https://media.example/ready.webp',
      }),
    ],
    [existingMediaId],
  );
  t.mock.method(
    temporalClient.workflow,
    'getHandle',
    () => ({ executeUpdate: async () => ({ status: 'completed', id: newMediaId }) }) as never,
  );
  const { editInputs, executeUpdateWithStart, publishInputs } = setupWorkflowUpdates(t, new Map());
  mockTemporalDeadline(t);

  const result = await editPost({
    media: [
      {
        mediaId: encodeGlobalId('Media', newMediaId),
        rights: { commercial: 'DENY', noncommercial: 'ORIGINAL', personal: 'EDIT' },
      },
    ],
  });

  assert.deepEqual(result.errors, undefined);
  assert.equal(publishInputs.length, 0);
  assert.equal(editInputs.length, 1);
  assert.deepEqual(editInputs[0]?.newMedia, [{ altText: null, mediaId: newMediaId }]);
  assert.deepEqual(editInputs[0]?.mediaIds, [newMediaId]);
  assert.equal(executeUpdateWithStart.mock.callCount(), 1);
});

test('editPost rejects rights on existing Media', async (t) => {
  setupEditDatabase(t, [existingMediaRow()], [existingMediaId]);
  const { editInputs, executeUpdateWithStart, publishInputs } = setupWorkflowUpdates(t, new Map());

  const result = await editPost({
    media: [
      {
        mediaId: encodeGlobalId('Media', existingMediaId),
        rights: { commercial: 'ORIGINAL', noncommercial: 'ORIGINAL', personal: 'ORIGINAL' },
      },
    ],
  });

  const error = result.errors?.[0]?.originalError;
  assert.ok(error instanceof ValidationError);
  assert.equal(error.field, 'media.0.rights');
  assert.equal(publishInputs.length, 0);
  assert.equal(executeUpdateWithStart.mock.callCount(), 0);
  assert.equal(editInputs.length, 0);
});
