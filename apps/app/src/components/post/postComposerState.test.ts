import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PostComposerControllerProps as PostComposerProps } from './PostComposerController';

const typecheckPostComposerRelationships = () => {
  const profile = {} as PostComposerProps['profile'];
  void ({
    profile,
    replyParentId: 'post-parent',
    replyParentVisibility: 'UNLISTED',
  } satisfies PostComposerProps);
  void ({ profile, repostSourceId: 'post-source' } satisfies PostComposerProps);
  void ({ profile, editPostId: 'post-edit' } satisfies PostComposerProps);
  // @ts-expect-error 수정과 답글 관계는 함께 쓸 수 없다.
  const invalidEditRelationship: PostComposerProps = {
    profile,
    editPostId: 'post-edit',
    replyParentId: 'post-parent',
  };
  void invalidEditRelationship;
  // @ts-expect-error Reply와 Quote 관계 입력은 동시에 제공할 수 없다.
  const invalidRelationships: PostComposerProps = {
    profile,
    replyParentId: 'post-parent',
    replyParentVisibility: 'UNLISTED',
    repostSourceId: 'post-source',
  };
  void invalidRelationships;
};

const typecheckPostComposerPresentations = () => {
  const profile = {} as PostComposerProps['profile'];
  void ({
    onExpand: () => undefined,
    onRequestClose: () => undefined,
    presentation: 'rail',
    profile,
  } satisfies PostComposerProps);
  void ({
    onRequestClose: () => undefined,
    presentation: 'overlay',
    profile,
  } satisfies PostComposerProps);
  void ({
    onRequestClose: () => undefined,
    presentation: 'mobile',
    profile,
  } satisfies PostComposerProps);
  // @ts-expect-error Rail은 활성 Expand control의 callback을 필수로 제공한다.
  const invalidRail: PostComposerProps = {
    onRequestClose: () => undefined,
    presentation: 'rail',
    profile,
  };
  // @ts-expect-error Overlay는 활성 close control의 callback을 필수로 제공한다.
  const invalidOverlay: PostComposerProps = { presentation: 'overlay', profile };
  // @ts-expect-error Mobile은 활성 close control의 callback을 필수로 제공한다.
  const invalidMobile: PostComposerProps = { presentation: 'mobile', profile };
  void invalidRail;
  void invalidOverlay;
  void invalidMobile;
};

void typecheckPostComposerRelationships;
void typecheckPostComposerPresentations;

describe('PostComposer Reply context contract', () => {
  it('includes the concrete Parent only for Reply mutation input', async () => {
    const { createPostComposerMutationInput } = await import('./postComposerState');

    assert.deepEqual(createPostComposerMutationInput('일반 게시글', 'PUBLIC'), {
      bodyText: '일반 게시글',
      visibility: 'PUBLIC',
    });
    assert.deepEqual(
      createPostComposerMutationInput(
        '부모에게 보내는 답글',
        'FOLLOWERS',
        'post-parent',
        '스포일러',
      ),
      {
        bodyText: '부모에게 보내는 답글',
        contentWarning: '스포일러',
        replyParentId: 'post-parent',
        visibility: 'FOLLOWERS',
      },
    );
    assert.deepEqual(createPostComposerMutationInput('본문', 'UNLISTED', undefined, '   '), {
      bodyText: '본문',
      visibility: 'UNLISTED',
    });
    assert.deepEqual(
      createPostComposerMutationInput('인용 본문', 'PUBLIC', undefined, '경고', 'post-source'),
      {
        bodyText: '인용 본문',
        contentWarning: '경고',
        repostSourceId: 'post-source',
        visibility: 'PUBLIC',
      },
    );
    assert.deepEqual(
      createPostComposerMutationInput(
        '본문 @alice',
        'DIRECT',
        'post-parent',
        undefined,
        undefined,
        [{ profileId: 'profile-alice', start: 3, end: 9 }],
      ),
      {
        bodyText: '본문 @alice',
        replyParentId: 'post-parent',
        mentions: [{ profileId: 'profile-alice', start: 3, end: 9 }],
        visibility: 'DIRECT',
      },
    );
  });

  it('changes context identity when either selected Profile or Parent changes', async () => {
    const { createPostComposerContextKey } = await import('./postComposerState');

    assert.notEqual(
      createPostComposerContextKey('profile-a', 'post-parent'),
      createPostComposerContextKey('profile-b', 'post-parent'),
    );
    assert.notEqual(
      createPostComposerContextKey('profile-a', 'post-parent'),
      createPostComposerContextKey('profile-a', 'post-other'),
    );
    assert.notEqual(
      createPostComposerContextKey('profile-a'),
      createPostComposerContextKey('profile-a', 'post-parent'),
    );
    assert.notEqual(
      createPostComposerContextKey('profile-a', undefined, 'post-source'),
      createPostComposerContextKey('profile-a', undefined, 'post-other-source'),
    );
  });

  it('projects only supported Profile defaults and falls back to UNLISTED', async () => {
    const { resolvePostComposerVisibility } = await import('./postComposerState');

    assert.equal(resolvePostComposerVisibility('PUBLIC'), 'PUBLIC');
    assert.equal(resolvePostComposerVisibility('FOLLOWERS'), 'FOLLOWERS');
    assert.equal(resolvePostComposerVisibility('UNLISTED'), 'UNLISTED');
    assert.equal(resolvePostComposerVisibility('DIRECT'), 'UNLISTED');
    assert.equal(resolvePostComposerVisibility(null), 'UNLISTED');
  });

  it('seeds Reply visibility at the more restrictive profile or Parent visibility', async () => {
    const { resolvePostComposerVisibility } = await import('./postComposerState');
    const pairs = [
      ['PUBLIC', 'PUBLIC', 'PUBLIC'],
      ['UNLISTED', 'PUBLIC', 'UNLISTED'],
      ['FOLLOWERS', 'PUBLIC', 'FOLLOWERS'],
      ['PUBLIC', 'UNLISTED', 'UNLISTED'],
      ['UNLISTED', 'UNLISTED', 'UNLISTED'],
      ['FOLLOWERS', 'UNLISTED', 'FOLLOWERS'],
      ['PUBLIC', 'FOLLOWERS', 'FOLLOWERS'],
      ['UNLISTED', 'FOLLOWERS', 'FOLLOWERS'],
      ['FOLLOWERS', 'FOLLOWERS', 'FOLLOWERS'],
      ['PUBLIC', 'DIRECT', 'DIRECT'],
      ['UNLISTED', 'DIRECT', 'DIRECT'],
      ['FOLLOWERS', 'DIRECT', 'DIRECT'],
    ] as const;

    for (const [profileDefault, parentVisibility, expected] of pairs) {
      assert.equal(resolvePostComposerVisibility(profileDefault, parentVisibility), expected);
    }

    const fallbackResults = {
      DIRECT: 'DIRECT',
      FOLLOWERS: 'FOLLOWERS',
      PUBLIC: 'UNLISTED',
      UNLISTED: 'UNLISTED',
    } as const;
    for (const parentVisibility of ['PUBLIC', 'UNLISTED', 'FOLLOWERS', 'DIRECT'] as const) {
      for (const profileDefault of [null, undefined, 'INVALID', 'DIRECT'] as const) {
        assert.equal(
          resolvePostComposerVisibility(profileDefault, parentVisibility),
          fallbackResults[parentVisibility],
        );
      }
    }
    assert.equal(resolvePostComposerVisibility('FOLLOWERS', '%future added value'), 'FOLLOWERS');
  });

  it('shifts untouched repeated mention ranges and drops ranges changed by the edit', async () => {
    const { updatePostComposerMentionRanges } = await import('./postComposerState');
    const body = '😀 @one and @two';
    const ranges = [
      { profileId: 'profile-a', start: 3, end: 7 },
      { profileId: 'profile-a', start: 12, end: 16 },
    ];

    const prefixedBody = `x${body}`;
    const shifted = updatePostComposerMentionRanges(body, prefixedBody, ranges);
    assert.deepEqual(shifted, [
      { profileId: 'profile-a', start: 4, end: 8 },
      { profileId: 'profile-a', start: 13, end: 17 },
    ]);

    const editedBody = `${prefixedBody.slice(0, 5)}z${prefixedBody.slice(5)}`;
    assert.deepEqual(updatePostComposerMentionRanges(prefixedBody, editedBody, shifted), [
      { profileId: 'profile-a', start: 14, end: 18 },
    ]);
  });

  it('drops a selected identity when an edit joins either edge of its handle token', async () => {
    const { updatePostComposerMentionRanges } = await import('./postComposerState');
    const range = [{ profileId: 'profile-alice', start: 0, end: 6 }];

    assert.deepEqual(updatePostComposerMentionRanges('@alice', '@alicex', range), []);
    assert.deepEqual(updatePostComposerMentionRanges('@alice', 'ordinaryword@alice', range), []);
    assert.deepEqual(updatePostComposerMentionRanges('@alice', '', range), []);
    assert.deepEqual(updatePostComposerMentionRanges('@alice', '@alice!', range), range);
    assert.deepEqual(updatePostComposerMentionRanges('@alice', '@alice.', range), range);
    assert.deepEqual(updatePostComposerMentionRanges('@alice.', '@alice.x', range), []);
    assert.deepEqual(updatePostComposerMentionRanges('@alice', '@alice.x', range), []);
  });

  it('uses validated selection hints and drops only identities with ambiguous new offsets', async () => {
    const { updatePostComposerMentionRanges } = await import('./postComposerState');
    const alice = [{ profileId: 'profile-alice', start: 0, end: 6 }];

    assert.deepEqual(
      updatePostComposerMentionRanges('@alice', '@alice. ', alice, [{ start: 6, end: 6 }]),
      alice,
    );
    assert.deepEqual(
      updatePostComposerMentionRanges('@alice.', '@alice.x', alice, [{ start: 7, end: 7 }]),
      [],
    );

    const body = '@a @a';
    const nextBody = '@a @a @a';
    assert.deepEqual(
      updatePostComposerMentionRanges(
        body,
        nextBody,
        [
          { profileId: 'first', start: 0, end: 2 },
          { profileId: 'second', start: 3, end: 5 },
        ],
        [
          { start: 0, end: 0 },
          { start: 3, end: 3 },
        ],
      ),
      [{ profileId: 'second', start: 6, end: 8 }],
    );
  });

  it('uses the canonical changed span for a replacement without selection hints', async () => {
    const { updatePostComposerMentionRanges } = await import('./postComposerState');

    assert.deepEqual(
      updatePostComposerMentionRanges('@alice', '@axice', [
        { profileId: 'profile-alice', start: 0, end: 6 },
      ]),
      [],
    );
  });

  it('does not transfer an identity to a remaining duplicate after deletion', async () => {
    const {
      normalizePostComposerMentionDraft,
      updatePostComposerDraftBody,
      updatePostComposerMentionRanges,
    } = await import('./postComposerState');
    const mentionRanges = [{ profileId: 'profile-alice', start: 0, end: 6 }];
    const duplicateBody = '@alice @alice';

    const selectedDeletion = updatePostComposerDraftBody(
      {
        body: duplicateBody,
        mentionRanges,
        previousSelection: { start: 0, end: 6 },
        selection: { start: 0, end: 0 },
      },
      ' @alice',
    );
    assert.deepEqual(selectedDeletion.mentionRanges, []);
    assert.deepEqual(
      normalizePostComposerMentionDraft(selectedDeletion.body, selectedDeletion.mentionRanges),
      {
        bodyText: '@alice',
        mentions: [],
      },
    );

    const collapsedBackspace = updatePostComposerDraftBody(
      {
        body: duplicateBody,
        mentionRanges,
        previousSelection: { start: 6, end: 6 },
        selection: { start: 6, end: 6 },
      },
      '@alic @alice',
    );
    assert.deepEqual(collapsedBackspace.mentionRanges, []);
    assert.deepEqual(
      normalizePostComposerMentionDraft(collapsedBackspace.body, collapsedBackspace.mentionRanges),
      { bodyText: '@alic @alice', mentions: [] },
    );

    assert.deepEqual(
      updatePostComposerMentionRanges(duplicateBody, '@alice', mentionRanges, [
        { start: duplicateBody.length + 1, end: duplicateBody.length + 1 },
      ]),
      [],
    );

    const repeatedMentions = [
      { profileId: 'first-alice', start: 0, end: 6 },
      { profileId: 'second-alice', start: 7, end: 13 },
    ];
    const withTailEdit = `${duplicateBody} draft`;
    assert.deepEqual(
      updatePostComposerMentionRanges(withTailEdit, `${withTailEdit}!`, repeatedMentions, [
        { start: withTailEdit.length + 1, end: withTailEdit.length + 1 },
      ]),
      repeatedMentions,
    );
  });

  it('finds a token-boundary mention query at the editor caret', async () => {
    const { findPostComposerMentionQuery } = await import('./postComposerState');

    assert.deepEqual(findPostComposerMentionQuery('topic @al', 9, 9), {
      end: 9,
      query: 'al',
      start: 6,
    });
    assert.deepEqual(findPostComposerMentionQuery('@', 1, 1), {
      end: 1,
      query: '',
      start: 0,
    });
    assert.deepEqual(findPostComposerMentionQuery('@alice@domain', 13, 13), {
      end: 13,
      query: 'alice@domain',
      start: 0,
    });
    assert.equal(findPostComposerMentionQuery('word@alice', 10, 10), null);
    assert.equal(findPostComposerMentionQuery('@alice', 3, 5), null);
    assert.deepEqual(findPostComposerMentionQuery('Hi (@al), rest', 7, 7), {
      end: 7,
      query: 'al',
      start: 4,
    });
    assert.equal(findPostComposerMentionQuery('𐐀@', 3, 3), null);
  });

  it('replaces only a current nonempty query and returns the selected Profile range', async () => {
    const { findPostComposerMentionQuery, replacePostComposerMentionQuery } =
      await import('./postComposerState');
    const candidate = { id: 'profile-alice', relativeHandle: '@alice' };
    const query = { end: 11, query: 'ali', start: 7 };

    assert.deepEqual(replacePostComposerMentionQuery('prefix @ali', query, candidate), {
      body: 'prefix @alice ',
      range: { profileId: 'profile-alice', start: 7, end: 13 },
    });
    assert.equal(replacePostComposerMentionQuery('prefix @bob', query, candidate), null);
    assert.equal(
      replacePostComposerMentionQuery('prefix @', { ...query, query: '' }, candidate),
      null,
    );

    const punctuationQuery = findPostComposerMentionQuery('Hi (@al), rest', 7, 7);
    assert.ok(punctuationQuery);
    assert.equal(
      replacePostComposerMentionQuery('Hi (@al), rest', punctuationQuery, candidate)?.body,
      'Hi (@alice ), rest',
    );
  });

  it('preserves separate repeated occurrences of the same Profile identity', async () => {
    const { normalizePostComposerMentionDraft } = await import('./postComposerState');

    assert.deepEqual(
      normalizePostComposerMentionDraft('@alice @alice', [
        { profileId: 'profile-alice', start: 0, end: 6 },
        { profileId: 'profile-alice', start: 7, end: 13 },
      ]),
      {
        bodyText: '@alice @alice',
        mentions: [
          { profileId: 'profile-alice', start: 0, end: 6 },
          { profileId: 'profile-alice', start: 7, end: 13 },
        ],
      },
    );
  });

  it('normalizes line endings and trimming while remapping UTF-16 mention offsets', async () => {
    const { normalizePostComposerMentionDraft } = await import('./postComposerState');

    assert.deepEqual(
      normalizePostComposerMentionDraft(' \r\n😀 @alice\r\n', [
        { profileId: 'profile-alice', start: 6, end: 12 },
      ]),
      {
        bodyText: '😀 @alice',
        mentions: [{ profileId: 'profile-alice', start: 3, end: 9 }],
      },
    );
    assert.deepEqual(
      normalizePostComposerMentionDraft(' \r\n😀\r@alice\r\n', [
        { profileId: 'profile-alice', start: 6, end: 12 },
        { profileId: 'invalid', start: 6.5, end: 8 },
        { profileId: 'empty', start: 6, end: 6 },
      ]),
      {
        bodyText: '😀\n@alice',
        mentions: [{ profileId: 'profile-alice', start: 3, end: 9 }],
      },
    );
    assert.deepEqual(normalizePostComposerMentionDraft('@alice', []), {
      bodyText: '@alice',
      mentions: [],
    });
  });
});

describe('post edit composer state', () => {
  it('keeps the composer context key distinct per edited post', async () => {
    const { createPostComposerContextKey } = await import('./postComposerState');

    assert.notEqual(
      createPostComposerContextKey('profile-1', undefined, undefined, 'post-a'),
      createPostComposerContextKey('profile-1', undefined, undefined, 'post-b'),
    );
    assert.notEqual(
      createPostComposerContextKey('profile-1', undefined, undefined, 'post-a'),
      createPostComposerContextKey('profile-1'),
    );
  });

  it('builds the edit mutation input with an id, nullable content warning, and passthrough mentions', async () => {
    const { createPostEditMutationInput } = await import('./postComposerState');

    assert.deepEqual(
      createPostEditMutationInput({
        bodyText: '@alice 안녕',
        contentWarning: '',
        media: [{ isExisting: true, mediaId: 'media-1', storedAltText: null }],
        mentions: [{ profileId: 'profile-alice', start: 0, end: 6 }],
        postId: 'post-1',
        sensitiveMedia: true,
      }),
      {
        bodyText: '@alice 안녕',
        contentWarning: null,
        id: 'post-1',
        media: [{ altText: null, mediaId: 'media-1' }],
        mentions: [{ end: 6, profileId: 'profile-alice', start: 0 }],
        sensitiveMedia: true,
      },
    );
    assert.equal(
      createPostEditMutationInput({
        bodyText: '본문',
        contentWarning: '스포일러',
        media: [],
        mentions: [],
        postId: 'post-2',
        sensitiveMedia: false,
      }).contentWarning,
      '스포일러',
    );
  });

  it('sends every media item in final order with the same per-image input as create', async () => {
    const { createPostEditMutationInput } = await import('./postComposerState');
    const rights = { commercial: 'DENY', noncommercial: 'EDIT', personal: 'ORIGINAL' } as const;

    assert.deepEqual(
      createPostEditMutationInput({
        bodyText: '본문',
        contentWarning: null,
        media: [
          { isExisting: true, mediaId: 'media-1', storedAltText: '  기존  ' },
          { altText: '  새 이미지  ', isExisting: false, mediaId: 'media-2' },
          { altText: '   ', isExisting: false, mediaId: 'media-3', rights },
          { isExisting: true, mediaId: 'media-4', storedAltText: null },
        ],
        mentions: [],
        postId: 'post-3',
        sensitiveMedia: false,
      }),
      {
        bodyText: '본문',
        contentWarning: null,
        id: 'post-3',
        media: [
          { altText: '기존', mediaId: 'media-1' },
          { altText: '새 이미지', mediaId: 'media-2' },
          { altText: null, mediaId: 'media-3', rights },
          { altText: null, mediaId: 'media-4' },
        ],
        mentions: [],
        sensitiveMedia: false,
      },
    );
  });

  it('never sends rights or an AI prohibit filter field for existing media', async () => {
    const { createPostEditMutationInput } = await import('./postComposerState');
    const input = createPostEditMutationInput({
      bodyText: '본문',
      contentWarning: null,
      media: [{ isExisting: true, mediaId: 'media-1', storedAltText: '기존' }],
      mentions: [],
      postId: 'post-4',
      sensitiveMedia: false,
    });

    assert.deepEqual(input.media, [{ altText: '기존', mediaId: 'media-1' }]);
    assert.equal(JSON.stringify(input).includes('rights'), false);
    assert.equal(JSON.stringify(input).includes('applyAiProhibitFilter'), false);
    assert.equal('newMedia' in input, false);
  });
});

describe('appendPostComposerHashtag', () => {
  const emptyDraft = {
    body: '',
    mentionRanges: [],
    previousSelection: { start: 0, end: 0 },
    selection: { start: 0, end: 0 },
  };

  it('fills an empty body with the hashtag and a trailing space, selecting the end', async () => {
    const { appendPostComposerHashtag } = await import('./postComposerState');
    const draft = appendPostComposerHashtag(emptyDraft, '코스모');

    assert.equal(draft.body, '#코스모 ');
    assert.deepEqual(draft.selection, { start: 5, end: 5 });
    assert.deepEqual(draft.previousSelection, { start: 5, end: 5 });
    assert.deepEqual(draft.selectionToApply, { start: 5, end: 5 });
  });

  it('separates a non-empty body from the hashtag with one newline', async () => {
    const { appendPostComposerHashtag } = await import('./postComposerState');
    const draft = appendPostComposerHashtag({ ...emptyDraft, body: '본문' }, '코스모');

    assert.equal(draft.body, '본문\n#코스모 ');
    assert.deepEqual(draft.selection, { start: draft.body.length, end: draft.body.length });
  });

  it('does not add a second newline when the body already ends with one', async () => {
    const { appendPostComposerHashtag } = await import('./postComposerState');
    const draft = appendPostComposerHashtag({ ...emptyDraft, body: '본문\n' }, '코스모');

    assert.equal(draft.body, '본문\n#코스모 ');
  });

  it('returns the same draft when the hashtag already appears as a standalone tag', async () => {
    const { appendPostComposerHashtag } = await import('./postComposerState');
    const draft = { ...emptyDraft, body: '안녕 #코스모 반가워' };

    assert.equal(appendPostComposerHashtag(draft, '코스모'), draft);

    const leading = { ...emptyDraft, body: '#코스모 반가워' };
    assert.equal(appendPostComposerHashtag(leading, '코스모'), leading);
  });

  it('matches the server parser for slash-prefixed tags, URL fragments and mentions', async () => {
    const { appendPostComposerHashtag } = await import('./postComposerState');
    const slashed = { ...emptyDraft, body: '오늘/#코스모' };
    assert.equal(appendPostComposerHashtag(slashed, '코스모'), slashed);

    const url = appendPostComposerHashtag(
      { ...emptyDraft, body: 'https://a.com/#코스모' },
      '코스모',
    );
    assert.equal(url.body, 'https://a.com/#코스모\n#코스모 ');

    const mention = { profileId: 'p1', start: 0, end: 6 };
    const selected = {
      ...emptyDraft,
      body: '@alice',
      mentionRanges: [mention],
      selection: { start: 0, end: 6 },
    };
    assert.deepEqual(appendPostComposerHashtag(selected, '코스모').mentionRanges, [mention]);
  });

  it('does not treat a longer tag sharing the prefix as the same hashtag', async () => {
    const { appendPostComposerHashtag } = await import('./postComposerState');
    const draft = appendPostComposerHashtag({ ...emptyDraft, body: '#코스모스' }, '코스모');

    assert.equal(draft.body, '#코스모스\n#코스모 ');
  });

  it('matches duplicates case-insensitively and after NFKC normalization', async () => {
    const { appendPostComposerHashtag } = await import('./postComposerState');
    const draft = { ...emptyDraft, body: '#abc' };

    assert.equal(appendPostComposerHashtag(draft, 'ABC'), draft);
    const fullWidth = { ...emptyDraft, body: '#ＡＢＣ' };
    assert.equal(appendPostComposerHashtag(fullWidth, 'abc'), fullWidth);
  });

  it('ignores a matching string that is not a standalone hashtag', async () => {
    const { appendPostComposerHashtag } = await import('./postComposerState');
    const draft = appendPostComposerHashtag({ ...emptyDraft, body: 'a#코스모' }, '코스모');

    assert.equal(draft.body, 'a#코스모\n#코스모 ');
  });
});
