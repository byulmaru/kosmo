import { sql } from 'drizzle-orm';
import {
  boolean,
  bytea,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import * as Enum from './enums';
import { datetime } from './types';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { fraciBinary, FractionalIndexOf } from 'fraci';
import type { MediaPublicationMetadata } from '../media-metadata';
import type { PostContentDocumentV1 } from '../post-content';

type JsonWebKeyRecord = Record<string, unknown>;
export type ProfilePinOrderKey = Buffer & FractionalIndexOf<ReturnType<typeof fraciBinary>>;

const createdAt = () =>
  datetime('created_at')
    .notNull()
    .default(sql`now()`);

const updatedAt = () =>
  datetime('updated_at')
    .notNull()
    .default(sql`now()`);

const id = () =>
  uuid('id')
    .primaryKey()
    .default(sql`uuidv7()`);

export const Accounts = pgTable('account', {
  id: id(),
  oidcSubject: text('oidc_subject').unique().notNull(),
  displayName: text('display_name').notNull(),
  featureFlags: text('feature_flags').array().notNull().default([]),
  metadata: jsonb('metadata').$type<Record<string, string>>().notNull().default({}),
  state: Enum.accountState('state').notNull(),
  createdAt: createdAt(),
});

export const AccountProfiles = pgTable(
  'account_profile',
  {
    id: id(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => Accounts.id, { onDelete: 'cascade' }),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    role: Enum.accountProfileRole('role').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.accountId, table.profileId),
    index().on(table.accountId),
    index().on(table.profileId),
  ],
);

export const ActivityPubActors = pgTable(
  'activitypub_actor',
  {
    id: id(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    uri: text('uri').unique().notNull(),
    profileUrl: text('profile_url'),
    type: Enum.activityPubActorType('type').notNull(),
    inboxUri: text('inbox_uri'),
    outboxUri: text('outbox_uri'),
    followersUri: text('followers_uri'),
    followingUri: text('following_uri'),
    sharedInboxUri: text('shared_inbox_uri'),
    featuredUri: text('featured_uri'),
    lastFetchedAt: datetime('last_fetched_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [unique().on(table.profileId)],
);

export const ActivityPubActorKeys = pgTable(
  'activitypub_actor_key',
  {
    id: id(),
    activityPubActorId: uuid('activitypub_actor_id')
      .notNull()
      .references(() => ActivityPubActors.id, { onDelete: 'cascade' }),
    kind: Enum.activityPubActorKeyKind('kind').notNull(),
    publicKeyJwk: jsonb('public_key_jwk').$type<JsonWebKeyRecord>().notNull(),
    privateKeyJwk: jsonb('private_key_jwk').$type<JsonWebKeyRecord>(),
    createdAt: createdAt(),
  },
  (table) => [unique().on(table.activityPubActorId, table.kind)],
);

export const ActivityPubPosts = pgTable('activitypub_post', {
  id: id(),
  uri: text('uri').unique().notNull(),
  postId: uuid('post_id')
    .unique()
    .notNull()
    .references(() => Posts.id, { onDelete: 'cascade' }),
  receivedAt: datetime('received_at').notNull(),
  publishedAt: datetime('published_at'),
});

export const ActivityPubReactions = pgTable('activitypub_reaction', {
  uri: text('uri').unique().notNull(),
  reactionId: uuid('reaction_id')
    .primaryKey()
    .references(() => Reactions.id, { onDelete: 'cascade' }),
});

export const Applications = pgTable(
  'application',
  {
    id: id(),
    ownerAccountId: uuid('owner_account_id').references(() => Accounts.id, {
      onDelete: 'set null',
    }),
    clientId: text('client_id').notNull(),
    clientSecretHash: text('client_secret_hash'),
    name: text('name').notNull(),
    redirectUris: text('redirect_uris').array().notNull(),
    scopes: text('scopes').array().notNull(),
    type: Enum.applicationType('type').notNull(),
    state: Enum.applicationState('state').notNull(),
    createdAt: createdAt(),
  },
  (table) => [unique().on(table.clientId), index().on(table.ownerAccountId)],
);

export const ApplicationAuthorizations = pgTable(
  'application_authorization',
  {
    id: id(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => Applications.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => Accounts.id, { onDelete: 'cascade' }),
    profileId: uuid('profile_id').references(() => Profiles.id, { onDelete: 'set null' }),
    scopes: text('scopes').array().notNull(),
    createdAt: createdAt(),
    revokedAt: datetime('revoked_at'),
  },
  (table) => [
    unique().on(table.applicationId, table.accountId, table.profileId),
    index().on(table.accountId),
    index().on(table.applicationId),
  ],
);

export const Bookmarks = pgTable(
  'bookmark',
  {
    id: id(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => Posts.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.profileId, table.postId),
    index().on(table.profileId, table.id.desc()),
  ],
);

export const Hashtags = pgTable('hashtag', {
  id: id(),
  name: text('name').notNull().unique(),
  displayName: text('display_name').notNull(),
  createdAt: createdAt(),
});

export const HashtagMuteRules = pgTable(
  'hashtag_mute_rule',
  {
    id: id(),
    ownerProfileId: uuid('owner_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    targetHashtagId: uuid('target_hashtag_id')
      .notNull()
      .references(() => Hashtags.id, { onDelete: 'cascade' }),
    scopes: Enum.hashtagMuteScope('scopes').array().notNull(),
    decision: Enum.hashtagMuteDecision('decision').notNull(),
    expiresAt: datetime('expires_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    unique().on(table.ownerProfileId, table.targetHashtagId),
    index().on(table.ownerProfileId, table.id.desc()),
    index().on(table.targetHashtagId),
    check('hashtag_mute_rule_scopes_nonempty', sql`cardinality(${table.scopes}) > 0`),
    check('hashtag_mute_rule_scopes_no_null', sql`array_position(${table.scopes}, NULL) IS NULL`),
  ],
);

export const Instances = pgTable(
  'instance',
  {
    id: id(),
    domain: text('domain').unique().notNull(),
    canonicalOrigin: text('canonical_origin'),
    kind: Enum.instanceKind('kind').notNull(),
    state: Enum.instanceState('state').notNull().default('ACTIVE'),
    suspensionReason: text('suspension_reason'),
    activityPubKeyPairs:
      jsonb('activitypub_key_pairs').$type<
        { publicKeyJwk: JsonWebKeyRecord; privateKeyJwk: JsonWebKeyRecord }[]
      >(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index().on(table.kind, table.state)],
);

export const LinkPreviews = pgTable(
  'link_preview',
  {
    id: id(),
    urlHash: varchar('url_hash', { length: 64 }).notNull(),
    url: text('url').notNull(),
    title: text('title'),
    description: text('description'),
    imageUrl: text('image_url'),
    imageWidth: integer('image_width'),
    imageHeight: integer('image_height'),
    lastSuccessfulFetchAt: datetime('last_successful_fetch_at'),
    lastFailureAt: datetime('last_failure_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex('link_preview_url_hash_unique').on(table.urlHash)],
);

export const Media = pgTable(
  'media',
  {
    id: id(),
    source: Enum.mediaSource('source').notNull(),
    state: Enum.mediaState('state').notNull(),
    accountId: uuid('account_id').references(() => Accounts.id),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => Profiles.id),
    mediaType: text('media_type'),
    url: text('url'),
    altText: text('alt_text'),
    publicationMetadata: jsonb('publication_metadata').$type<MediaPublicationMetadata>(),
    aiProhibitFilterApplied: boolean('ai_prohibit_filter_applied'),
    thumbhash: text('thumbhash'),
    storageReference: text('storage_reference').unique(),
    uploadExpiresAt: datetime('upload_expires_at'),
    readyAt: datetime('ready_at'),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      'media_source_state_fields_check',
      sql`
        (
          ${table.source} = 'LOCAL'
          AND ${table.accountId} IS NOT NULL
          AND ${table.storageReference} IS NOT NULL
          AND ${table.uploadExpiresAt} IS NOT NULL
          AND (
            (
              ${table.state} = 'UPLOADING'
              AND ${table.mediaType} IS NULL
              AND ${table.url} IS NULL
              AND ${table.readyAt} IS NULL
            )
            OR (
              ${table.state} = 'READY'
              AND ${table.mediaType} IS NOT NULL
              AND ${table.url} IS NOT NULL
              AND ${table.readyAt} IS NOT NULL
            )
          )
        )
        OR (
          ${table.source} = 'REMOTE'
          AND ${table.state} = 'READY'
          AND ${table.accountId} IS NULL
          AND ${table.storageReference} IS NULL
          AND ${table.uploadExpiresAt} IS NULL
          AND ${table.url} IS NOT NULL
          AND ${table.readyAt} IS NULL
        )
      `,
    ),
    index().on(table.accountId),
    index().on(table.profileId),
  ],
);

export const NaturalLanguageMuteRules = pgTable(
  'natural_language_mute_rule',
  {
    id: id(),
    ownerProfileId: uuid('owner_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    condition: text('condition').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index().on(table.ownerProfileId)],
);

export const Notifications = pgTable(
  'notification',
  {
    id: id(),
    recipientProfileId: uuid('recipient_profile_id').references(() => Profiles.id, {
      onDelete: 'cascade',
    }),
    recipientAccountId: uuid('recipient_account_id')
      .notNull()
      .references(() => Accounts.id, { onDelete: 'cascade' }),
    kind: Enum.notificationKind('kind').notNull(),
    sourceId: uuid('source_id').notNull(),
    data: jsonb('data').$type<NotificationData>().notNull().default({}),
    createdAt: createdAt(),
    readAt: datetime('read_at'),
  },
  (table) => [
    uniqueIndex('notification_account_profile_kind_source_unique')
      .on(table.recipientAccountId, table.recipientProfileId, table.kind, table.sourceId)
      .where(sql`${table.recipientProfileId} IS NOT NULL`),
    uniqueIndex()
      .on(table.recipientAccountId, table.kind, table.sourceId)
      .where(sql`${table.recipientProfileId} IS NULL`),
    index().on(table.recipientProfileId, table.id.desc()),
    index().on(table.recipientProfileId, table.createdAt.desc(), table.id.desc()),
    index().on(table.recipientAccountId, table.createdAt.desc(), table.id.desc()),
    index()
      .on(table.recipientProfileId)
      .where(sql`${table.readAt} IS NULL`),
    index().on(table.kind, table.sourceId, table.id),
  ],
);

export type NotificationFeedSnapshotItem = {
  readonly id: string;
  readonly kind: 'NOTIFICATION' | 'REACTION_GROUP';
};

export const NotificationFeedSnapshots = pgTable(
  'notification_feed_snapshot',
  {
    id: id(),
    recipientAccountId: uuid('recipient_account_id')
      .notNull()
      .references(() => Accounts.id, { onDelete: 'cascade' }),
    recipientProfileId: uuid('recipient_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    items: jsonb('items').$type<readonly NotificationFeedSnapshotItem[]>().notNull(),
    expiresAt: datetime('expires_at')
      .notNull()
      .default(sql`now() + interval '30 minutes'`),
    createdAt: createdAt(),
  },
  (table) => [
    index().on(table.expiresAt),
    index().on(table.recipientAccountId, table.recipientProfileId),
  ],
);

export type OperationalNotificationData = {
  readonly title: string;
  readonly body?: string;
  readonly href: string;
};

export type NotificationData = Record<string, never> | OperationalNotificationData;

export const NotificationRollouts = pgTable('notification_rollout', {
  key: text('key').primaryKey(),
  activatedAt: datetime('activated_at').notNull(),
  enabled: boolean('enabled').notNull().default(false),
});

export const OAuthAuthorizationCodes = pgTable(
  'oauth_authorization_code',
  {
    id: id(),
    codeHash: text('code_hash').notNull(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => Applications.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => Accounts.id, { onDelete: 'cascade' }),
    profileId: uuid('profile_id').references(() => Profiles.id, { onDelete: 'set null' }),
    redirectUri: text('redirect_uri').notNull(),
    scopes: text('scopes').array().notNull(),
    codeChallenge: text('code_challenge').notNull(),
    codeChallengeMethod: text('code_challenge_method').notNull(),
    createdAt: createdAt(),
    expiresAt: datetime('expires_at').notNull(),
    consumedAt: datetime('consumed_at'),
  },
  (table) => [
    unique().on(table.codeHash),
    index().on(table.applicationId),
    index().on(table.expiresAt),
  ],
);

export const OAuthTokens = pgTable(
  'oauth_token',
  {
    id: id(),
    accessTokenHash: text('access_token_hash').notNull(),
    refreshTokenHash: text('refresh_token_hash'),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => Applications.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => Accounts.id, { onDelete: 'cascade' }),
    profileId: uuid('profile_id').references(() => Profiles.id, { onDelete: 'set null' }),
    scopes: text('scopes').array().notNull(),
    state: Enum.oauthTokenState('state').notNull(),
    issuedAt: datetime('issued_at').notNull(),
    lastUsedAt: datetime('last_used_at').notNull(),
    expiresAt: datetime('expires_at').notNull(),
    revokedAt: datetime('revoked_at'),
  },
  (table) => [
    unique().on(table.accessTokenHash),
    unique().on(table.refreshTokenHash),
    index().on(table.accountId),
    index().on(table.applicationId),
    index().on(table.state, table.expiresAt),
  ],
);

export const Posts = pgTable(
  'post',
  {
    id: id(),
    actorAccountId: uuid('actor_account_id').references(() => Accounts.id, {
      onDelete: 'set null',
    }),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => Profiles.id),
    visibility: Enum.postVisibility('visibility').notNull(),
    state: Enum.postState('state').notNull(),
    currentContentId: uuid('current_content_id').references((): AnyPgColumn => PostContents.id),
    replyParentId: uuid('reply_parent_id').references((): AnyPgColumn => Posts.id, {
      onDelete: 'set null',
    }),
    repostSourceId: uuid('repost_source_id').references((): AnyPgColumn => Posts.id),
    quoteConsentStatus: Enum.postQuoteConsentStatus('quote_consent_status'),
    quoteConsentApprovalUri: text('quote_consent_approval_uri'),
    createdAt: createdAt(),
    deletedAt: datetime('deleted_at'),
    lastEditedAt: datetime('last_edited_at'),
  },
  (table) => [
    check(
      'post_reply_parent_not_self',
      sql`${table.replyParentId} IS NULL OR ${table.replyParentId} <> ${table.id}`,
    ),
    index().on(table.profileId, table.id.desc()),
    index('post_reply_parent_id_index')
      .on(table.replyParentId)
      .where(sql`${table.replyParentId} IS NOT NULL`),
    index('post_repost_source_id_index')
      .on(table.repostSourceId)
      .where(sql`${table.repostSourceId} IS NOT NULL`),
    uniqueIndex('post_active_repost_profile_source_unique')
      .on(table.profileId, table.repostSourceId)
      .where(
        sql`${table.state} = 'ACTIVE' AND ${table.currentContentId} IS NULL AND ${table.repostSourceId} IS NOT NULL`,
      ),
  ],
);

export const PostContents = pgTable(
  'post_content',
  {
    id: id(),
    postId: uuid('post_id').references((): AnyPgColumn => Posts.id),
    document: jsonb('document').$type<PostContentDocumentV1>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index().on(table.postId)],
);

export const PostContentHashtags = pgTable(
  'post_content_hashtag',
  {
    postContentId: uuid('post_content_id')
      .notNull()
      .references(() => PostContents.id, { onDelete: 'cascade' }),
    hashtagId: uuid('hashtag_id')
      .notNull()
      .references(() => Hashtags.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.postContentId, table.hashtagId] }),
    index().on(table.hashtagId, table.postContentId),
  ],
);

export const PostMentions = pgTable(
  'post_mentions',
  {
    postContentId: uuid('post_content_id')
      .notNull()
      .references(() => PostContents.id, { onDelete: 'cascade' }),
    postId: uuid('post_id').references(() => Posts.id, { onDelete: 'cascade' }),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.postContentId, table.profileId] }),
    index().on(table.profileId),
    uniqueIndex('post_mentions_post_id_profile_id_unique')
      .on(table.postId, table.profileId)
      .where(sql`${table.postId} IS NOT NULL`),
  ],
);

export const NotificationQuoteJudgments = pgTable(
  'notification_quote_judgment',
  {
    quotePostId: uuid('quote_post_id')
      .notNull()
      .references(() => Posts.id, { onDelete: 'cascade' }),
    recipientProfileId: uuid('recipient_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    outcome: text('outcome').notNull(),
    representativeKind: text('representative_kind'),
    representativeNotificationId: uuid('representative_notification_id'),
    decidedAt: datetime('decided_at')
      .notNull()
      .default(sql`now()`),
  },
  (table) => [
    primaryKey({ columns: [table.quotePostId, table.recipientProfileId] }),
    index().on(table.recipientProfileId, table.quotePostId),
    check(
      'notification_quote_judgment_outcome_check',
      sql`${table.outcome} IN ('EMITTED', 'SUPPRESSED', 'REPRESENTED_BY_EXISTING', 'EXCLUDED_PRELAUNCH')`,
    ),
  ],
);

export const Profiles = pgTable(
  'profile',
  {
    id: id(),
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => Instances.id),
    state: Enum.profileState('state').notNull().default('ACTIVE'),
    suspensionReason: text('suspension_reason'),
    handle: text('handle').notNull(),
    normalizedHandle: text('normalized_handle').notNull(),
    displayName: text('display_name').notNull(),
    bio: text('bio'),
    defaultPostVisibility: Enum.postVisibility('default_post_visibility'),
    followPolicy: Enum.profileFollowPolicy('follow_policy').notNull(),
    followersCount: integer('followers_count').notNull().default(0),
    followingCount: integer('following_count').notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [unique().on(table.instanceId, table.normalizedHandle)],
);

export const ProfileMigrations = pgTable(
  'profile_migration',
  {
    id: id(),
    targetProfileId: uuid('target_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    sourceProfileId: uuid('source_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [unique().on(table.targetProfileId), unique().on(table.sourceProfileId)],
);

export const ProfileBlocks = pgTable(
  'profile_block',
  {
    id: id(),
    ownerProfileId: uuid('owner_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    targetProfileId: uuid('target_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.ownerProfileId, table.targetProfileId),
    check(
      'profile_block_owner_not_target',
      sql`${table.ownerProfileId} <> ${table.targetProfileId}`,
    ),
    index().on(table.targetProfileId),
  ],
);

export const ProfileFollows = pgTable(
  'profile_follow',
  {
    id: id(),
    actorAccountId: uuid('actor_account_id').references(() => Accounts.id, {
      onDelete: 'set null',
    }),
    followerProfileId: uuid('follower_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    followeeProfileId: uuid('followee_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.followerProfileId, table.followeeProfileId),
    index().on(table.followeeProfileId),
    index().on(table.followerProfileId),
  ],
);

export const ProfileFollowRequests = pgTable(
  'profile_follow_request',
  {
    id: id(),
    actorAccountId: uuid('actor_account_id').references(() => Accounts.id, {
      onDelete: 'set null',
    }),
    followerProfileId: uuid('follower_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    followeeProfileId: uuid('followee_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.followerProfileId, table.followeeProfileId),
    index().on(table.followeeProfileId),
    index().on(table.followerProfileId),
  ],
);

export const ProfileHashtags = pgTable(
  'profile_hashtag',
  {
    id: id(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    hashtagId: uuid('hashtag_id')
      .notNull()
      .references(() => Hashtags.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (table) => [unique().on(table.profileId, table.hashtagId), index().on(table.hashtagId)],
);

export const ProfileMedia = pgTable(
  'profile_media',
  {
    id: id(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    mediaId: uuid('media_id')
      .notNull()
      .references(() => Media.id, { onDelete: 'cascade' }),
    kind: Enum.profileMediaKind('kind').notNull(),
    createdAt: createdAt(),
  },
  (table) => [unique().on(table.profileId, table.kind), index().on(table.mediaId)],
);

export const ProfileMutes = pgTable(
  'profile_mute',
  {
    id: id(),
    ownerProfileId: uuid('owner_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    targetProfileId: uuid('target_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: datetime('expires_at'),
  },
  (table) => [
    unique().on(table.ownerProfileId, table.targetProfileId),
    index().on(table.ownerProfileId, table.id.desc()),
    index().on(table.targetProfileId),
  ],
);

export const ProfilePinnedPosts = pgTable(
  'profile_pinned_post',
  {
    id: id(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => Posts.id, { onDelete: 'cascade' }),
    position: integer('position'),
    orderKey: bytea('order_key').$type<ProfilePinOrderKey>().notNull(),
  },
  (table) => [
    unique().on(table.profileId, table.postId),
    unique().on(table.profileId, table.position),
    unique().on(table.profileId, table.orderKey),
    index().on(table.profileId, table.id),
    check(
      'profile_pinned_post_position_nonnegative',
      sql`${table.position} IS NULL OR ${table.position} >= 0`,
    ),
  ],
);

export const Reactions = pgTable(
  'reaction',
  {
    id: id(),
    actorAccountId: uuid('actor_account_id').references(() => Accounts.id, {
      onDelete: 'set null',
    }),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => Posts.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique().on(table.postId, table.type, table.profileId),
    index().on(table.profileId),
    index().on(table.postId, table.type, table.createdAt.desc(), table.id.desc()),
  ],
);

export const ReactionNotificationGroups = pgTable(
  'reaction_notification_group',
  {
    id: id(),
    recipientAccountId: uuid('recipient_account_id')
      .notNull()
      .references(() => Accounts.id, { onDelete: 'cascade' }),
    recipientProfileId: uuid('recipient_profile_id')
      .notNull()
      .references(() => Profiles.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => Posts.id, { onDelete: 'cascade' }),
    startedAt: datetime('started_at').notNull(),
    anchorNotificationId: uuid('anchor_notification_id').notNull().unique(),
  },
  (table) => [
    index().on(table.recipientAccountId, table.recipientProfileId, table.postId, table.startedAt),
  ],
);

export const ReactionNotificationGroupMembers = pgTable(
  'reaction_notification_group_member',
  {
    notificationId: uuid('notification_id')
      .primaryKey()
      .references(() => Notifications.id, { onDelete: 'cascade' }),
    groupId: uuid('group_id')
      .notNull()
      .references(() => ReactionNotificationGroups.id, { onDelete: 'cascade' }),
  },
  (table) => [index().on(table.groupId)],
);

export const Sessions = pgTable(
  'session',
  {
    id: id(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => Accounts.id),
    applicationId: uuid('application_id').references(() => Applications.id),
    /**
     * @deprecated Selected Profile is client-owned via request extension and client storage; compatibility-only field.
     * Keep existing fallback and legacy writes until a separate migration; do not add readers or writers.
     */
    activeProfileId: uuid('active_profile_id').references(() => Profiles.id),
    oidcSessionKey: text('oidc_session_key'),
    token: text('token').unique().notNull(),
    state: Enum.sessionState('state').notNull(),
    issuedAt: datetime('issued_at')
      .notNull()
      .default(sql`now()`),
    lastUsedAt: datetime('last_used_at')
      .notNull()
      .default(sql`now()`),
  },
  (table) => [index().on(table.accountId)],
);

export const PushInstallations = pgTable(
  'push_installation',
  {
    id: id(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => Accounts.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => Sessions.id, { onDelete: 'cascade' }),
    platform: Enum.pushInstallationPlatform('platform').notNull(),
    token: text('token').notNull(),
    registrationEpoch: datetime('registration_epoch')
      .notNull()
      .default(sql`now()`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // Escape backslashes before PostgreSQL's text-to-bytea cast so opaque strings stay distinct.
    uniqueIndex('push_installation_token_hash_unique').using(
      'btree',
      sql`sha256(replace(${table.token}, chr(92), chr(92) || chr(92))::bytea)`,
    ),
    index().on(table.accountId),
    index().on(table.sessionId),
  ],
);
