import { PostVisibility } from '@kosmo/core/enums';
import {
  createE2EFollow,
  createE2EPost,
  createE2EProfile,
  createE2ERemoteProfile,
  createE2ESession,
  resetE2EDatabase,
  setE2ESessionCookie,
} from './db-fixtures';
import { expect, test } from './fixtures';
import {
  isGraphQLOperation,
  readGraphQLOperation,
  toGlobalId,
  waitForGraphQLOperation,
} from './graphql';
import type { Frame, Page, Request } from '@playwright/test';

test.beforeEach(async () => {
  await resetE2EDatabase();
});

const gotoPostDetail = async (page: Page, path: string) => {
  // The previous document's late responses lose their bodies once it unloads, and an
  // aborted request never gets one. Wait only for a PostDetailQuery that the new document
  // started after committing this navigation and that finished loading.
  let committed = false;
  const requestsAfterCommit = new WeakSet<Request>();
  const markCommitted = (frame: Frame) => {
    if (frame === page.mainFrame() && decodeURIComponent(new URL(frame.url()).pathname) === path) {
      committed = true;
    }
  };
  const trackRequest = (request: Request) => {
    if (committed) {
      requestsAfterCommit.add(request);
    }
  };
  page.on('framenavigated', markCommitted);
  page.on('request', trackRequest);

  try {
    const detailRequest = page.waitForEvent('requestfinished', {
      predicate: async (request) => {
        if (
          !requestsAfterCommit.has(request) ||
          new URL(request.url()).pathname !== '/graphql' ||
          !isGraphQLOperation(request.postData(), 'PostDetailQuery')
        ) {
          return false;
        }

        const response = await request.response();
        if (!response) {
          return false;
        }

        await expectGraphQLSuccess(response);
        return true;
      },
    });
    await Promise.all([page.goto(path), detailRequest]);
  } finally {
    page.off('framenavigated', markCommitted);
    page.off('request', trackRequest);
  }
};

const expectGraphQLSuccess = async (response: Awaited<ReturnType<Page['waitForResponse']>>) => {
  const body = (await response.json()) as { errors?: unknown[] };
  expect(response.ok(), JSON.stringify(body, null, 2)).toBe(true);
  expect(body.errors, JSON.stringify(body, null, 2)).toBeUndefined();
};

const expectNoHorizontalOverflow = async (page: Page) => {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
};

const postArticle = (page: Page, body: string) =>
  page.getByRole('article').filter({ hasText: body }).first();

const postActionBar = (page: Page, body: string) =>
  postArticle(page, body).getByRole('toolbar', { name: '액션 바' });

for (const viewport of [
  { height: 844, width: 390 },
  { height: 720, width: 1280 },
]) {
  for (const folded of [false, true]) {
    test(`타래 끝쪽 답글은 ${folded ? '본문이 접혀 있어도' : '본문이 짧아도'} 헤더 바로 아래에 표시된다 (${viewport.width}px)`, async ({
      context,
      page,
    }) => {
      await page.setViewportSize(viewport);
      const viewer = await createE2ESession({ handle: 'e2e-tail-scroll-viewer' });
      const warning = folded ? 'E2E folded tail reply' : undefined;
      const posts = [];
      for (let index = 0; index < 9; index += 1) {
        const body = `E2E tail reply ${index}${folded ? ' 접힌 긴 본문'.repeat(40) : ''}`;
        const post = await createE2EPost({
          body,
          contentWarning: warning,
          profileId: viewer.profile!.id,
          replyParentId: posts.at(-1)?.id,
        });
        posts.push({ body, globalId: toGlobalId('Post', post.id), id: post.id });
      }
      const detailPath = (index: number) => `/@${viewer.profile!.handle}/${posts[index]!.globalId}`;
      await setE2ESessionCookie(context, viewer.token);
      await gotoPostDetail(page, detailPath(8));

      for (const index of [8, 7, 6]) {
        if (index !== 8) {
          const response = waitForGraphQLOperation(page, 'PostDetailQuery');
          await page
            .locator(`a[href="${detailPath(index)}"] [data-testid="post-timestamp"]`)
            .filter({ visible: true })
            .click();
          await expectGraphQLSuccess(await response);
        }
        const current = page.getByTestId(`post-thread-current-${posts[index]!.globalId}`);
        await expect(current).toBeInViewport();
        if (warning) {
          await expect(
            current.getByRole('button', { name: `${warning}, 본문, 보기`, exact: true }),
          ).toBeVisible();
          await expect(current.getByText(posts[index]!.body, { exact: true })).toHaveCount(0);
        }
        const header = page.getByRole('heading', { name: '게시글', exact: true }).locator('..');
        await expect
          .poll(async () => {
            const [currentBox, headerBox] = await Promise.all([
              current.boundingBox(),
              header.boundingBox(),
            ]);
            return currentBox && headerBox
              ? Math.abs(currentBox.y - headerBox.y - headerBox.height)
              : Infinity;
          })
          .toBeLessThanOrEqual(1);
      }
    });
  }
}

test('현재 Light 정책의 실제 게시글 액션은 Home·Local·Profile·상세와 Web 3폭에서 같은 상태를 유지한다', async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);

  const body = 'E2E cross-route bookmark body';
  const viewer = await createE2ESession({
    displayName: 'E2E Cross Route Viewer',
    handle: 'e2e-cross-route-viewer',
  });
  const author = await createE2EProfile({
    displayName: 'E2E Cross Route Author',
    handle: 'e2e-cross-route-author',
  });
  const post = await createE2EPost({
    body,
    profileId: author.id,
    visibility: PostVisibility.PUBLIC,
  });
  const postId = toGlobalId('Post', post.id);
  const relativeHandle = `@${author.handle}`;
  const detailPath = `/${relativeHandle}/${postId}`;

  await createE2EFollow({
    followerProfileId: viewer.profile!.id,
    followeeProfileId: author.id,
  });
  await setE2ESessionCookie(context, viewer.token);

  const routes = [
    { path: '/home', query: 'HomePageQuery' },
    { path: '/local', query: 'LocalPageQuery' },
    { path: `/${relativeHandle}`, query: 'ProfilePostListPageQuery' },
    { path: detailPath, query: 'PostDetailQuery' },
    { path: '/bookmarks', query: 'BookmarksPageQuery' },
  ] as const;
  const widths = [390, 1024, 1440] as const;
  let bookmarked = false;
  let checkedMoreMenu = false;

  await page.emulateMedia({ colorScheme: 'light' });

  for (const width of widths) {
    await page.setViewportSize({ height: 844, width });

    for (const route of routes) {
      const queryResponse = waitForGraphQLOperation(page, route.query);
      await page.goto(route.path);
      await expectGraphQLSuccess(await queryResponse);

      const article = postArticle(page, body);
      const actionBar = postActionBar(page, body);
      const bookmark = article.getByRole('button', { name: /북마크/ });
      await expect(article).toBeVisible();
      await expect(actionBar).toBeVisible();
      await expect(bookmark).toHaveAttribute('aria-pressed', String(bookmarked));
      await expectNoHorizontalOverflow(page);

      if (!checkedMoreMenu) {
        const url = page.url();
        await article.getByRole('button', { name: '더 보기' }).focus();
        await page.keyboard.press('Enter');
        const menu = page.getByRole('menu', { name: '더 보기 메뉴' });
        await expect(menu).toBeVisible();
        await expect(menu.getByRole('menuitem', { name: '링크 복사' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(article.getByRole('button', { name: '더 보기' })).toBeFocused();
        expect(page.url()).toBe(url);
        checkedMoreMenu = true;
      }

      if (!bookmarked) {
        const createResponse = waitForGraphQLOperation(
          page,
          'PostBookmarkActionCreateBookmarkMutation',
        );
        const url = page.url();
        await bookmark.click();
        await expectGraphQLSuccess(await createResponse);
        await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
        expect(page.url()).toBe(url);
        bookmarked = true;
      }
    }
  }
});

test('실제 GraphQL Home의 Local·Remote 콘텐츠 경고는 행 진입과 분리되고 같은 Post.id의 상세와 상태를 공유한다', async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ height: 844, width: 390 });

  const localBody = 'E2E local content warning body';
  const localWarning = 'E2E local content warning';
  const remoteBody = 'E2E remote content warning body';
  const remoteWarning = 'E2E remote content warning';
  const viewer = await createE2ESession({
    displayName: 'E2E Content Warning Viewer',
    handle: 'e2e-content-warning-viewer',
  });
  const remoteAuthor = await createE2ERemoteProfile({
    displayName: 'E2E Content Warning Remote Author',
    domain: 'e2e-content-warning.remote.example',
    handle: 'e2e-content-warning-remote',
  });
  const localPost = await createE2EPost({
    body: localBody,
    contentWarning: localWarning,
    profileId: viewer.profile!.id,
  });
  await createE2EPost({
    body: remoteBody,
    contentWarning: remoteWarning,
    profileId: remoteAuthor.id,
  });
  await createE2EFollow({
    followerProfileId: viewer.profile!.id,
    followeeProfileId: remoteAuthor.id,
  });
  await setE2ESessionCookie(context, viewer.token);

  const homeResponse = waitForGraphQLOperation(page, 'HomePageQuery');
  await page.goto('/home');
  await expectGraphQLSuccess(await homeResponse);

  const localArticle = postArticle(page, localWarning);
  const remoteArticle = postArticle(page, remoteWarning);
  const localHidden = localArticle.getByRole('button', {
    name: `${localWarning}, 본문, 보기`,
  });
  const remoteHidden = remoteArticle.getByRole('button', {
    name: `${remoteWarning}, 본문, 보기`,
  });

  await expect(localHidden).toBeVisible();
  await expect(remoteHidden).toBeVisible();
  await expect(localArticle.getByText(localBody, { exact: true })).toHaveCount(0);
  await expect(remoteArticle.getByText(remoteBody, { exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  await localHidden.click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(localArticle.getByText(localBody, { exact: true })).toBeVisible();
  await expect(
    localArticle.getByRole('button', { name: `${localWarning}, 본문, 다시 가리기` }),
  ).toBeVisible();

  await remoteHidden.click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(remoteArticle.getByText(remoteBody, { exact: true })).toBeVisible();
  await remoteArticle.getByRole('button', { name: `${remoteWarning}, 본문, 다시 가리기` }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(remoteArticle.getByText(remoteBody, { exact: true })).toHaveCount(0);
  await expect(
    remoteArticle.getByRole('button', { name: `${remoteWarning}, 본문, 보기` }),
  ).toBeVisible();

  const postId = toGlobalId('Post', localPost.id);
  const currentPost = page.getByTestId(`post-thread-current-${postId}`).filter({ visible: true });
  const detailResponse = waitForGraphQLOperation(page, 'PostDetailQuery');
  await localArticle.getByTestId('post-list-row-body').click();
  const response = await detailResponse;
  await expectGraphQLSuccess(response);
  const operation = readGraphQLOperation(response.request().postData());
  expect(operation).toMatchObject({
    operationName: 'PostDetailQuery',
    variables: { postId },
  });
  await expect(page).toHaveURL(`/@${viewer.profile!.handle}/${postId}`);
  await expect(currentPost.getByText(localBody, { exact: true })).toBeVisible();
  await expect(
    currentPost.getByTestId('post-content-warning').getByText('다시 가리기', { exact: true }),
  ).toBeVisible();

  await currentPost.getByTestId('post-content-warning').click();
  await expect(page).toHaveURL(`/@${viewer.profile!.handle}/${postId}`);
  await expect(currentPost.getByText(localBody, { exact: true })).toHaveCount(0);
  await expect(
    currentPost.getByTestId('post-content-warning').getByText('보기', { exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: '뒤로 가기' }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(
    postArticle(page, localWarning).getByRole('button', {
      name: `${localWarning}, 본문, 보기`,
    }),
  ).toBeVisible();
  await expect(postArticle(page, localWarning).getByText(localBody, { exact: true })).toHaveCount(
    0,
  );

  for (const width of [1024, 1440] as const) {
    await page.setViewportSize({ height: 844, width });

    const wideLocalArticle = postArticle(page, localWarning);
    const wideRemoteArticle = postArticle(page, remoteWarning);
    await expect(
      wideLocalArticle.getByRole('button', { name: `${localWarning}, 본문, 보기` }),
    ).toBeVisible();
    await expect(
      wideRemoteArticle.getByRole('button', { name: `${remoteWarning}, 본문, 보기` }),
    ).toBeVisible();
    await expect(wideLocalArticle.getByText(localBody, { exact: true })).toHaveCount(0);
    await expect(wideRemoteArticle.getByText(remoteBody, { exact: true })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  }
});

test('실제 북마크 목록은 GraphQL 삭제 오류에서 상태를 보존하고 재시도 성공 후 제거한다', async ({
  context,
  page,
}) => {
  const body = 'E2E bookmark retry body';
  const viewer = await createE2ESession({
    displayName: 'E2E Bookmark Retry Viewer',
    handle: 'e2e-bookmark-retry-viewer',
  });
  const author = await createE2EProfile({
    displayName: 'E2E Bookmark Retry Author',
    handle: 'e2e-bookmark-retry-author',
  });
  await createE2EPost({
    body,
    profileId: author.id,
    visibility: PostVisibility.PUBLIC,
  });

  await createE2EFollow({
    followerProfileId: viewer.profile!.id,
    followeeProfileId: author.id,
  });
  await setE2ESessionCookie(context, viewer.token);
  await page.goto('/home');
  const homeArticle = postArticle(page, body);
  const createResponse = waitForGraphQLOperation(page, 'PostBookmarkActionCreateBookmarkMutation');
  await homeArticle.getByRole('button', { name: '북마크' }).click();
  await expectGraphQLSuccess(await createResponse);
  await expect(homeArticle.getByRole('button', { name: '북마크 취소' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const bookmarksQuery = waitForGraphQLOperation(page, 'BookmarksPageQuery');
  await page.goto('/bookmarks');
  await expectGraphQLSuccess(await bookmarksQuery);
  const savedArticle = postArticle(page, body);
  await expect(savedArticle).toBeVisible();
  await expect(savedArticle.getByRole('button', { name: '북마크 취소' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  let failDelete = true;
  await page.route('**/graphql', async (route) => {
    if (
      failDelete &&
      isGraphQLOperation(route.request().postData(), 'PostBookmarkActionDeleteBookmarkMutation')
    ) {
      failDelete = false;
      await route.fulfill({
        body: JSON.stringify({
          data: { deleteBookmark: null },
          errors: [{ message: 'E2E bookmark delete failed' }],
        }),
        contentType: 'application/json',
        status: 200,
      });
      return;
    }

    await route.continue();
  });

  const failedDeleteResponse = waitForGraphQLOperation(
    page,
    'PostBookmarkActionDeleteBookmarkMutation',
  );
  await savedArticle.getByRole('button', { name: '북마크 취소' }).click();
  const failedDeleteBody = (await (await failedDeleteResponse).json()) as {
    errors?: Array<{ message?: string }>;
  };
  expect(failedDeleteBody.errors?.[0]?.message).toBe('E2E bookmark delete failed');
  await expect(page.getByRole('alert')).toContainText('북마크를 취소하지 못했습니다');
  await expect(savedArticle).toBeVisible();
  await expect(savedArticle.getByRole('button', { name: '북마크 취소' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const retryDeleteResponse = waitForGraphQLOperation(
    page,
    'PostBookmarkActionDeleteBookmarkMutation',
  );
  await savedArticle.getByRole('button', { name: '북마크 취소' }).click();
  await expectGraphQLSuccess(await retryDeleteResponse);
  await expect(savedArticle).toHaveCount(0);

  const revisitQuery = waitForGraphQLOperation(page, 'BookmarksPageQuery');
  await page.goto('/bookmarks');
  await expectGraphQLSuccess(await revisitQuery);
  await expect(postArticle(page, body)).toHaveCount(0);
  await expect(page.getByText('아직 북마크가 없어요')).toBeVisible();
  await expect(page).toHaveURL(/\/bookmarks$/);
});

test('게시글 목록에서 상세로 이동하고 뒤로 가며 deep-link handle을 정규화한다', async ({
  context,
  page,
}) => {
  await page.setViewportSize({ height: 844, width: 390 });
  const body = 'E2E post detail body';
  const viewer = await createE2ESession({
    displayName: 'E2E Detail Viewer',
    handle: 'e2e-detail-viewer',
  });
  const post = await createE2EPost({
    body,
    profileId: viewer.profile!.id,
    visibility: PostVisibility.PUBLIC,
  });
  const postId = toGlobalId('Post', post.id);
  await setE2ESessionCookie(context, viewer.token);
  await page.goto('/home');

  const detailResponse = waitForGraphQLOperation(page, 'PostDetailQuery');
  await page.getByTestId('post-list-row-body').filter({ hasText: body }).click();
  const response = await detailResponse;
  const operation = readGraphQLOperation(response.request().postData());

  expect(operation?.operationName).toBe('PostDetailQuery');
  expect(operation?.variables).toMatchObject({ postId });
  await expect
    .poll(() => decodeURIComponent(new URL(page.url()).pathname))
    .toBe(`/@${viewer.profile!.handle}/${postId}`);
  const heading = page.getByRole('heading', { name: '게시글' });
  await expect(heading).toBeVisible();
  await expect.poll(async () => (await heading.locator('..').boundingBox())?.height).toBe(64);
  await expect(page.getByRole('button', { name: '메뉴 열기' })).toHaveCount(0);
  const visiblePostBody = page.getByText(body).filter({ visible: true });
  await expect(visiblePostBody).toBeVisible();
  await expect(page.getByText(/전체 공개$/)).toBeVisible();

  await page.getByRole('button', { name: '뒤로 가기' }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(visiblePostBody).toBeVisible();

  await page.goto(`/wrong-handle/${postId}`);
  await expect
    .poll(() => decodeURIComponent(new URL(page.url()).pathname))
    .toBe(`/@${viewer.profile!.handle}/${postId}`);
  await expect(visiblePostBody).toBeVisible();
});

test('순수 Repost 상세는 Quote Source로 replace되고 한 단계 C preview를 표시한다', async ({
  context,
  page,
}) => {
  const viewer = await createE2ESession({ handle: 'e2e-pure-repost-detail-viewer' });
  const author = await createE2EProfile({ handle: 'e2e-pure-repost-detail-author' });
  const quoteAuthor = await createE2EProfile({ handle: 'e2e-reposted-quote-author' });
  const sourceAuthor = await createE2EProfile({ handle: 'e2e-reposted-source-author' });
  const sourceBody = 'E2E repost quote source preview body';
  const quoteBody = 'E2E quote source post body';
  const thirdDepthBody = 'E2E third source depth must stay hidden';
  const thirdDepth = await createE2EPost({
    body: thirdDepthBody,
    profileId: author.id,
    visibility: PostVisibility.PUBLIC,
  });
  const directSource = await createE2EPost({
    body: sourceBody,
    profileId: sourceAuthor.id,
    repostSourceId: thirdDepth.id,
    visibility: PostVisibility.PUBLIC,
  });
  const quote = await createE2EPost({
    body: quoteBody,
    profileId: quoteAuthor.id,
    repostSourceId: directSource.id,
    visibility: PostVisibility.PUBLIC,
  });
  const quoteRepost = await createE2EPost({
    content: false,
    profileId: author.id,
    repostSourceId: quote.id,
    visibility: PostVisibility.PUBLIC,
  });
  const quoteId = toGlobalId('Post', quote.id);
  const repostId = toGlobalId('Post', quoteRepost.id);

  await setE2ESessionCookie(context, viewer.token);
  await page.goto('/home');

  await gotoPostDetail(page, `/@${author.handle}/${repostId}`);
  await expect
    .poll(() => decodeURIComponent(new URL(page.url()).pathname))
    .toBe(`/@${quoteAuthor.handle}/${quoteId}`);
  await expect(page.getByText(quoteBody)).toBeVisible();
  await expect(page.getByTestId('source-post-preview')).toHaveCount(1);
  await expect(page.getByText(sourceBody)).toBeVisible();
  await expect(page.getByText(thirdDepthBody)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '답글', exact: true })).toBeEnabled();

  await page.goBack();
  await expect(page).toHaveURL(/\/home$/);
});

test('연합 프로필 게시글은 relativeHandle URL을 유지하고 정규화한다', async ({ context, page }) => {
  const body = 'E2E federated post detail body';
  const viewer = await createE2ESession({ handle: 'e2e-federated-detail-viewer' });
  const domain = 'remote.example';
  const author = await createE2ERemoteProfile({ domain, handle: 'e2e-federated-author' });
  const post = await createE2EPost({
    body,
    profileId: author.id,
    visibility: PostVisibility.PUBLIC,
  });
  const postId = toGlobalId('Post', post.id);
  const relativeHandle = `@${author.handle}@${domain}`;

  await setE2ESessionCookie(context, viewer.token);

  const canonicalPath = `/${relativeHandle}/${postId}`;

  await gotoPostDetail(page, canonicalPath);
  await expect.poll(() => decodeURIComponent(new URL(page.url()).pathname)).toBe(canonicalPath);
  await expect(page.getByText(body)).toBeVisible();

  await gotoPostDetail(page, `/wrong-handle/${postId}`);
  await expect.poll(() => decodeURIComponent(new URL(page.url()).pathname)).toBe(canonicalPath);
  await expect(page.getByText(body)).toBeVisible();
});

test('Child Reply 상세의 Parent 답글은 좁은 Web에서 fullscreen Composer로 연다', async ({
  context,
  page,
}) => {
  await page.setViewportSize({ height: 844, width: 390 });
  const parentBody = 'E2E parent reply body';
  const childBody = 'E2E child reply body';
  const viewer = await createE2ESession({
    displayName: 'E2E Reply Thread Viewer',
    handle: 'e2e-reply-thread-viewer',
  });
  const parent = await createE2EPost({
    body: parentBody,
    profileId: viewer.profile!.id,
    visibility: PostVisibility.PUBLIC,
  });
  const child = await createE2EPost({
    body: childBody,
    profileId: viewer.profile!.id,
    replyParentId: parent.id,
    visibility: PostVisibility.PUBLIC,
  });
  const parentId = toGlobalId('Post', parent.id);
  const childId = toGlobalId('Post', child.id);

  await setE2ESessionCookie(context, viewer.token);
  const detailResponse = waitForGraphQLOperation(page, 'PostDetailQuery');
  await page.goto(`/@${viewer.profile!.handle}/${childId}`);
  await detailResponse;
  const currentPost = page.getByTestId(`post-thread-current-${childId}`).filter({ visible: true });
  await expect(currentPost.getByText(childBody)).toBeVisible();

  const parentRow = page.getByTestId(`post-thread-item-${parentId}`);
  await expect(parentRow).toBeVisible();
  await parentRow.getByRole('button', { name: '답글' }).click();

  const composer = page.getByRole('dialog', { name: '답글 쓰기' });
  await expect(composer).toBeVisible();
  const parentText = composer.getByText(parentBody, { exact: true });
  const parentPreview = composer.getByTestId('reply-parent');
  const composerScroll = composer.getByTestId('mobile-fullscreen-composer-scroll');
  const visibility = composer.getByRole('button', { name: '공개 범위: 조용한 공개' });
  const bodyTextbox = composer.getByRole('textbox', { name: '답글 본문' });
  const parentIsAboveComposerScroll = async () => {
    const [parentBox, scrollBox] = await Promise.all([
      parentPreview.boundingBox(),
      composerScroll.boundingBox(),
    ]);
    return (
      parentBox !== null && scrollBox !== null && parentBox.y + parentBox.height <= scrollBox.y + 1
    );
  };
  const parentIntersectsComposerScroll = async () => {
    const [parentBox, scrollBox] = await Promise.all([
      parentPreview.boundingBox(),
      composerScroll.boundingBox(),
    ]);
    return (
      parentBox !== null &&
      scrollBox !== null &&
      parentBox.y < scrollBox.y + scrollBox.height &&
      parentBox.y + parentBox.height > scrollBox.y
    );
  };
  await expect(composerScroll).toBeVisible();
  await expect(bodyTextbox).toBeFocused();
  await expect(bodyTextbox).toBeInViewport();
  await expect(parentText).toBeVisible();
  await expect(parentText).not.toBeInViewport();
  await expect.poll(parentIsAboveComposerScroll).toBe(true);
  await expect(visibility).toBeInViewport();
  await expect(composer.getByText(`@${viewer.profile!.handle}님에게 답글`)).toBeVisible();
  await expect(parentRow.getByRole('textbox', { name: '답글 본문' })).toHaveCount(0);

  await composerScroll.hover();
  await page.mouse.wheel(0, -300);
  await expect.poll(parentIntersectsComposerScroll).toBe(true);
  await expect(parentText).toBeInViewport();
  await expect(bodyTextbox).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(visibility).toBeFocused();
  await expect(visibility).toBeInViewport();
  await expect.poll(parentIntersectsComposerScroll).toBe(true);
  await page.keyboard.press('Tab');
  await expect(bodyTextbox).toBeFocused();
  await expect(bodyTextbox).toBeInViewport();
  await expect.poll(parentIsAboveComposerScroll).toBe(true);

  await page.setViewportSize({ height: 844, width: 320 });
  await expect(composer).toBeVisible();
  await expect(bodyTextbox).toBeInViewport();
  await expect(visibility).toBeInViewport();
  await composer.getByRole('button', { name: '글쓰기 닫기', exact: true }).click();
  await page
    .getByRole('alertdialog', { name: '답글 작성을 취소할까요?' })
    .getByRole('button', { name: '작성 취소' })
    .click();
  await expect(composer).toHaveCount(0);
});
