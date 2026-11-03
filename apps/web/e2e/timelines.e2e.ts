import { PostVisibility, ProfileState } from '@kosmo/core/enums';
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
import { isGraphQLOperation, toGlobalId, waitForGraphQLOperation } from './graphql';
import { installHomeRevalidationReadiness } from './home-revalidation';
import type { Page } from '@playwright/test';

test.use({ trace: 'retain-on-failure' });

const minute = 60_000;
const day = 24 * 60 * minute;

function isoAgo(milliseconds: number) {
  return new Date(Date.now() - milliseconds).toISOString();
}

function formatDateLabel(iso: string) {
  return new Date(iso)
    .toLocaleString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' })
    .replace(/\.$/, '');
}

async function expectPostOrder(page: Page, bodies: string[]) {
  const bodyShortcuts = page.getByText(/^E2E timeline/, { exact: true }).filter({ visible: true });

  await expect(bodyShortcuts).toHaveCount(bodies.length);
  await expect(bodyShortcuts).toHaveText(bodies);
}

test.beforeEach(async () => {
  await resetE2EDatabase();
});

const federatedTimelineFlagUrl = 'https://flags.kos.moe/ofrep/v1/evaluate/flags';

async function routeFederatedTimelineFlag(page: Page, enabled: boolean) {
  await page.route('**/channel.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript; charset=UTF-8',
      body: "globalThis.__KOSMO_CHANNEL__ = 'prod';",
    }),
  );
  await page.route(federatedTimelineFlagUrl, (route) =>
    route.fulfill({
      contentType: 'application/json',
      status: 200,
      body: JSON.stringify({ flags: [{ key: 'federated-timeline', value: enabled }] }),
    }),
  );
}

function waitForFederatedTimelineFlagResponse(page: Page) {
  return page.waitForResponse(
    (response) =>
      response.url() === federatedTimelineFlagUrl && response.request().method() === 'POST',
  );
}

test('Federated flag off hides its tab while Home, Local and direct entry remain usable', async ({
  context,
  page,
}) => {
  const viewer = await createE2ESession({
    displayName: 'E2E Federated Flag Off Viewer',
    handle: 'e2e-federated-flag-off-viewer',
  });
  const remoteAuthor = await createE2ERemoteProfile({
    displayName: 'E2E Federated Flag Off Writer',
    domain: 'e2e-federated-flag-off.remote.example',
    handle: 'e2e-federated-flag-off-writer',
  });
  const postBody = 'E2E federated flag off post';
  await createE2EPost({
    body: postBody,
    profileId: remoteAuthor.id,
    visibility: PostVisibility.PUBLIC,
  });
  await setE2ESessionCookie(context, viewer.token);
  await routeFederatedTimelineFlag(page, false);

  let flagResponse = waitForFederatedTimelineFlagResponse(page);
  await page.goto('/home');
  await (await flagResponse).finished();

  let timelineTabs = page.getByRole('tablist', { name: '타임라인' });
  await expect(timelineTabs.getByRole('tab', { name: '홈', exact: true })).toBeVisible();
  await expect(timelineTabs.getByRole('tab', { name: '로컬', exact: true })).toBeVisible();
  await expect(timelineTabs.getByRole('tab', { name: '연합', exact: true })).toHaveCount(0);

  await timelineTabs.getByRole('tab', { name: '로컬', exact: true }).click();
  await expect(page).toHaveURL(/\/local$/);
  timelineTabs = page.getByRole('tablist', { name: '타임라인' });
  await timelineTabs.getByRole('tab', { name: '홈', exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);

  flagResponse = waitForFederatedTimelineFlagResponse(page);
  await page.goto('/federated');
  await (await flagResponse).finished();
  await expect(page).toHaveURL(/\/federated$/);
  await expect(page.getByText(postBody, { exact: true })).toBeVisible();
  timelineTabs = page.getByRole('tablist', { name: '타임라인' });
  await expect(timelineTabs.getByRole('tab', { name: '연합', exact: true })).toHaveCount(0);
  await timelineTabs.getByRole('tab', { name: '홈', exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
});

test('Federated flag on shows its tab and opens the eligible timeline post', async ({
  context,
  page,
}) => {
  const viewer = await createE2ESession({
    displayName: 'E2E Federated Flag On Viewer',
    handle: 'e2e-federated-flag-on-viewer',
  });
  const remoteAuthor = await createE2ERemoteProfile({
    displayName: 'E2E Federated Flag On Writer',
    domain: 'e2e-federated-flag-on.remote.example',
    handle: 'e2e-federated-flag-on-writer',
  });
  const postBody = 'E2E federated flag on post';
  await createE2EPost({
    body: postBody,
    profileId: remoteAuthor.id,
    visibility: PostVisibility.PUBLIC,
  });
  await setE2ESessionCookie(context, viewer.token);
  await routeFederatedTimelineFlag(page, true);

  const flagResponse = waitForFederatedTimelineFlagResponse(page);
  await page.goto('/home');
  await (await flagResponse).finished();

  const timelineTabs = page.getByRole('tablist', { name: '타임라인' });
  const federatedTab = timelineTabs.getByRole('tab', { name: '연합', exact: true });
  await expect(federatedTab).toBeVisible();
  await federatedTab.click();

  await expect(page).toHaveURL(/\/federated$/);
  await expect(page.getByText(postBody, { exact: true })).toBeVisible();
});

test('홈 타임라인은 본인 글과 팔로우한 프로필 글만 최신순으로 보여준다', async ({
  context,
  page,
}) => {
  const viewer = await createE2ESession({
    displayName: 'E2E Timeline Viewer',
    handle: 'e2e-timeline-viewer',
  });
  const followedProfile = await createE2EProfile({
    displayName: 'E2E Followed Writer',
    handle: 'e2e-followed-writer',
  });
  const unfollowedProfile = await createE2EProfile({
    displayName: 'E2E Hidden Writer',
    handle: 'e2e-hidden-writer',
  });
  const viewerPostTime = isoAgo(10 * minute);
  const followedPostTime = isoAgo(2 * minute);
  const oldFollowedPostTime = isoAgo(2 * day);

  await createE2EFollow({
    followerProfileId: viewer.profile!.id,
    followeeProfileId: followedProfile.id,
  });
  await createE2EPost({
    profileId: followedProfile.id,
    body: 'E2E timeline followed old body',
    createdAt: oldFollowedPostTime,
  });
  await createE2EPost({
    profileId: viewer.profile!.id,
    body: 'E2E timeline viewer body',
    createdAt: viewerPostTime,
  });
  await createE2EPost({
    profileId: followedProfile.id,
    body: 'E2E timeline followed latest body',
    createdAt: followedPostTime,
  });
  await createE2EPost({
    profileId: unfollowedProfile.id,
    body: 'E2E timeline hidden body',
    createdAt: isoAgo(minute),
  });
  await setE2ESessionCookie(context, viewer.token);

  await page.goto('/home');

  await expect(page.getByRole('heading', { name: '홈' })).toBeVisible();
  await expectPostOrder(page, [
    'E2E timeline followed latest body',
    'E2E timeline viewer body',
    'E2E timeline followed old body',
  ]);
  await expect(page.getByText('E2E timeline hidden body')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'E2E Followed Writer @e2e-followed-writer' }),
  ).toHaveCount(2);
  await expect(
    page.getByRole('link', { name: 'E2E Timeline Viewer @e2e-timeline-viewer' }),
  ).toHaveCount(1);
  await expect(page.getByRole('link', { name: /분 전|시간 전|지금/ }).first()).toBeVisible();
  await expect(
    page.getByRole('link', { name: formatDateLabel(oldFollowedPostTime) }),
  ).toBeVisible();
  await expect(page.getByText('게시글 목록을 불러오는 중입니다.')).toHaveCount(0);
  await expect(page.getByText('아직 게시글이 없어요')).toHaveCount(0);
});

test('Local 탭은 configured Local의 공개 top-level Content Post와 Quote만 보여준다', async ({
  context,
  page,
}) => {
  let localQueryCount = 0;
  const viewer = await createE2ESession({
    displayName: 'E2E Local Viewer',
    handle: 'e2e-local-viewer',
  });
  const localAuthor = await createE2EProfile({
    displayName: 'E2E Local Writer',
    handle: 'e2e-local-writer',
  });
  const suspendedLocalAuthor = await createE2EProfile({
    displayName: 'E2E Suspended Local Writer',
    handle: 'e2e-suspended-local-writer',
    state: ProfileState.SUSPENDED,
  });
  const remoteAuthor = await createE2ERemoteProfile({
    displayName: 'E2E Remote Writer',
    domain: 'e2e-local-timeline.remote.example',
    handle: 'e2e-local-timeline-remote',
  });
  const quoteSource = await createE2EPost({
    profileId: remoteAuthor.id,
    body: 'Quote source body',
  });
  const repostSource = await createE2EPost({
    profileId: remoteAuthor.id,
    body: 'E2E timeline contentless repost source',
  });
  const replyParent = await createE2EPost({
    profileId: remoteAuthor.id,
    body: 'Reply parent body',
  });

  await createE2EPost({
    profileId: localAuthor.id,
    body: 'E2E timeline local ordinary body',
  });
  await createE2EPost({
    profileId: localAuthor.id,
    body: 'E2E timeline local quote body',
    repostSourceId: quoteSource.id,
  });
  await createE2EPost({
    profileId: remoteAuthor.id,
    body: 'E2E timeline remote excluded body',
  });
  await createE2EPost({
    profileId: localAuthor.id,
    body: 'E2E timeline unlisted excluded body',
    visibility: PostVisibility.UNLISTED,
  });
  await createE2EPost({
    profileId: localAuthor.id,
    body: 'E2E timeline reply excluded body',
    replyParentId: replyParent.id,
  });
  await createE2EPost({
    content: false,
    profileId: localAuthor.id,
    repostSourceId: repostSource.id,
  });
  await createE2EPost({
    profileId: suspendedLocalAuthor.id,
    body: 'E2E timeline suspended excluded body',
  });
  await setE2ESessionCookie(context, viewer.token);
  await page.route('**/graphql', async (route) => {
    if (isGraphQLOperation(route.request().postData(), 'LocalPageQuery')) {
      localQueryCount += 1;
    }
    await route.continue();
  });

  await page.goto('/home');
  const timelineTabs = page.getByRole('tablist', { name: '타임라인' });
  await expect(timelineTabs.getByRole('tab', { name: '홈' })).toHaveAttribute(
    'aria-selected',
    'true',
  );

  await timelineTabs.getByRole('tab', { name: '로컬' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/local$/);
  await expect(timelineTabs.getByRole('tab', { name: '로컬' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('heading', { name: '로컬' })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: '주요 메뉴' }).getByRole('link', { name: '홈' }),
  ).toHaveAttribute('aria-current', 'page');
  await expectPostOrder(page, [
    'E2E timeline local quote body',
    'E2E timeline local ordinary body',
  ]);
  for (const excludedBody of [
    'E2E timeline contentless repost source',
    'E2E timeline remote excluded body',
    'E2E timeline unlisted excluded body',
    'E2E timeline reply excluded body',
    'E2E timeline suspended excluded body',
  ]) {
    await expect(page.getByText(excludedBody)).toHaveCount(0);
  }
  await page.setViewportSize({ height: 844, width: 390 });
  await expect(page.getByRole('heading', { name: '로컬' })).toBeVisible();
  await expect(page.getByRole('link', { name: '홈' })).toHaveCount(1);
  await expect(
    page.getByRole('navigation', { name: '하단 탐색' }).getByRole('link', { name: '홈' }),
  ).toHaveAttribute('aria-current', 'page');

  expect(localQueryCount).toBe(1);

  await page.getByRole('link', { name: 'E2E Local Writer 프로필 보기' }).click();
  await expect(page).toHaveURL(/\/@e2e-local-writer$/);
  await page.goBack();
  await expect(page.getByText('E2E timeline local quote body', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'E2E Local Writer의 게시글 보기' }).click();
  await expect(page).toHaveURL(/\/@e2e-local-writer\/.+$/);
});

test('Local 재조회 실패에도 열린 답글 작성 상태와 입력 내용을 유지한다', async ({
  context,
  page,
}) => {
  const draftPostBody = 'E2E local draft retention post';
  const viewer = await createE2ESession({
    displayName: 'E2E Local Draft Viewer',
    handle: 'e2e-local-draft-viewer',
  });
  await createE2EPost({
    body: draftPostBody,
    profileId: viewer.profile!.id,
  });

  await setE2ESessionCookie(context, viewer.token);

  let releaseRefetch!: () => void;
  let resolveRefetchStarted!: () => void;
  const refetchStarted = new Promise<void>((resolve) => {
    resolveRefetchStarted = resolve;
  });
  const refetchGate = new Promise<void>((resolve) => {
    releaseRefetch = resolve;
  });

  await page.route('**/graphql', async (route) => {
    if (isGraphQLOperation(route.request().postData(), 'LocalContentRefetchQuery')) {
      resolveRefetchStarted();
      await refetchGate;
      await route.abort('failed');
      return;
    }

    await route.continue();
  });

  try {
    await page.goto('/local');
    const post = page.getByRole('article').filter({
      has: page.getByText(draftPostBody, { exact: true }),
    });
    await expect(post).toBeVisible();

    await page
      .getByRole('navigation', { name: '주요 메뉴' })
      .getByRole('link', { name: '홈', exact: true })
      .click();
    await refetchStarted;

    await post.getByRole('button', { name: '답글' }).click();
    const composer = page.getByLabel('답글 작성');
    const textarea = composer.getByRole('textbox', { name: '답글 본문' });
    await expect(textarea).toBeVisible();

    const draft = 'E2E unsaved reply draft';
    await textarea.fill(draft);
    await expect(textarea).toBeFocused();

    releaseRefetch();
    await expect(page.getByRole('alert')).toContainText('로컬 타임라인을 불러오지 못했어요');
    await expect(composer).toBeVisible();
    await expect(textarea).toHaveValue(draft);
    await expect(textarea).toBeFocused();
  } finally {
    releaseRefetch();
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('Local 타임라인은 다음 페이지를 기존 목록에 누적한다', async ({ context, page }) => {
  const viewer = await createE2ESession({ handle: 'e2e-local-page-viewer' });
  const localAuthor = await createE2EProfile({ handle: 'e2e-local-page-writer' });

  for (let index = 0; index < 21; index += 1) {
    await createE2EPost({
      body: `E2E local page ${index.toString().padStart(2, '0')}`,
      profileId: localAuthor.id,
    });
  }

  await setE2ESessionCookie(context, viewer.token);
  await page.goto('/local');

  const posts = page.getByText(/^E2E local page/, { exact: true });
  await expect(posts).toHaveCount(20);

  const nextPageResponse = waitForGraphQLOperation(page, 'PostListLocalNextPageQuery');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await nextPageResponse;
  await expect(posts).toHaveCount(21);
});

test('프로필 게시글 목록은 해당 프로필이 작성한 글만 보여준다', async ({ context, page }) => {
  const viewer = await createE2ESession({
    displayName: 'E2E Profile Viewer',
    handle: 'e2e-profile-viewer',
  });
  const targetProfile = await createE2EProfile({
    displayName: 'E2E Profile Writer',
    handle: 'e2e-profile-writer',
  });

  await createE2EPost({
    profileId: targetProfile.id,
    body: 'E2E timeline profile older body',
    createdAt: isoAgo(90 * minute),
  });
  await createE2EPost({
    profileId: targetProfile.id,
    body: 'E2E timeline profile latest body',
    createdAt: isoAgo(3 * minute),
  });
  await createE2EPost({
    profileId: viewer.profile!.id,
    body: 'E2E timeline other profile body',
    createdAt: isoAgo(minute),
  });
  await setE2ESessionCookie(context, viewer.token);

  await page.goto('/@e2e-profile-writer');

  await expect(page.getByRole('link', { name: /E2E Profile Writer/ }).first()).toContainText(
    '@e2e-profile-writer',
  );
  await expectPostOrder(page, [
    'E2E timeline profile latest body',
    'E2E timeline profile older body',
  ]);
  await expect(
    page
      .getByRole('article')
      .filter({ visible: true })
      .getByText('E2E timeline other profile body', { exact: true }),
  ).toHaveCount(0);
});

test('게시글이 없는 홈, Local과 프로필 목록은 빈 상태를 보여준다', async ({ context, page }) => {
  const viewer = await createE2ESession({
    displayName: 'E2E Empty Viewer',
    handle: 'e2e-empty-viewer',
  });
  const emptyProfile = await createE2EProfile({
    displayName: 'E2E Empty Profile',
    handle: 'e2e-empty-profile',
  });

  await setE2ESessionCookie(context, viewer.token);

  await page.goto('/home');
  await expect(page.getByRole('heading', { name: '홈' })).toBeVisible();
  await expect(page.getByText('아직 게시글이 없어요')).toBeVisible();

  await page.goto('/local');
  await expect(page.getByRole('tab', { name: '로컬' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('아직 게시글이 없어요')).toBeVisible();

  await page.goto(`/@${emptyProfile.handle}`);
  await expect(page.getByText('아직 게시글이 없어요').filter({ visible: true })).toBeVisible();
});

test('로컬 타임라인 조회에 실패해도 다시 시도해 게시글을 볼 수 있다', async ({ context, page }) => {
  const postBody = 'E2E 로컬 타임라인 재시도 후 표시되는 게시글';
  const viewer = await createE2ESession({
    displayName: 'E2E Local Error Viewer',
    handle: 'e2e-local-error-viewer',
  });
  await createE2EPost({ body: postBody, profileId: viewer.profile!.id });

  await setE2ESessionCookie(context, viewer.token);
  await page.clock.install();
  let failLocalRequests = true;
  await page.route('**/graphql', async (route) => {
    if (failLocalRequests && isGraphQLOperation(route.request().postData(), 'LocalPageQuery')) {
      await route.fulfill({
        body: JSON.stringify({ errors: [{ message: 'E2E forced Local error' }] }),
        contentType: 'application/json',
        status: 500,
      });
    } else {
      await route.continue();
    }
  });

  const alert = page.getByRole('alert').filter({ hasText: '로컬 타임라인을 불러오지 못했어요' });
  const retry = alert.getByRole('button', { name: '다시 시도' });
  const tabs = page.getByRole('tablist', { name: '타임라인' });
  const post = page.getByText(postBody, { exact: true });
  await page.goto('/local');
  await expect(alert).toBeVisible();
  await expect(page.getByText('아직 게시글이 없어요')).toBeHidden();

  await tabs.getByRole('tab', { name: '홈', exact: true }).click();
  await expect(page.getByRole('heading', { name: '홈' })).toBeVisible();
  await expect(alert).toBeHidden();

  await tabs.getByRole('tab', { name: '로컬', exact: true }).click();
  await expect(retry).toBeVisible();
  await page.clock.runFor(30_000);
  const failedRetry = waitForGraphQLOperation(page, 'LocalPageQuery');
  await retry.click();
  await (await failedRetry).finished();
  await expect(retry).toBeVisible();
  await expect(post).toBeHidden();

  failLocalRequests = false;
  await retry.click();
  await expect(post).toBeVisible();
  await expect(alert).toBeHidden();
});

test('빈 본문과 긴 본문 게시글도 목록 항목으로 렌더한다', async ({ context, page }) => {
  const viewer = await createE2ESession({
    displayName: 'E2E Body Viewer',
    handle: 'e2e-body-viewer',
  });
  const longBody = `E2E timeline long body ${'긴 본문 '.repeat(80)}`;

  await createE2EPost({
    profileId: viewer.profile!.id,
    body: '',
    createdAt: isoAgo(4 * minute),
  });
  await createE2EPost({
    profileId: viewer.profile!.id,
    body: longBody,
    createdAt: isoAgo(2 * minute),
  });
  await setE2ESessionCookie(context, viewer.token);

  await page.goto('/home');

  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(page.getByText('E2E timeline long body')).toBeVisible();
  await expect(page.getByRole('link', { name: /E2E Body Viewer/ }).first()).toContainText(
    '@e2e-body-viewer',
  );
});

test('프로필 게시글 목록 오류 상태는 다시 시도를 제공한다', async ({ context, page }) => {
  let profilePostsRequestCount = 0;
  const viewer = await createE2ESession({
    displayName: 'E2E Profile Error Viewer',
    handle: 'e2e-profile-error-viewer',
  });
  const targetProfile = await createE2EProfile({
    displayName: 'E2E Profile Error Target',
    handle: 'e2e-profile-error-target',
  });

  await setE2ESessionCookie(context, viewer.token);
  await page.route('**/graphql', async (route) => {
    if (isGraphQLOperation(route.request().postData(), 'ProfilePostListPageQuery')) {
      profilePostsRequestCount += 1;
      await route.fulfill({
        contentType: 'application/json',
        status: 500,
        body: JSON.stringify({ errors: [{ message: 'E2E forced profile posts error' }] }),
      });
      return;
    }

    await route.continue();
  });

  await page.goto(`/@${targetProfile.handle}`);

  await expect(page.getByRole('alert')).toContainText('게시글 목록을 불러오지 못했어요');
  const previousCount = profilePostsRequestCount;
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect.poll(() => profilePostsRequestCount).toBeGreaterThan(previousCount);
});

test('쿠키 없는 루트는 Local 다음 페이지를 최신순으로 누적한다', async ({ context, page }) => {
  const author = await createE2EProfile({ handle: 'e2e-guest-page-writer' });
  for (let index = 0; index < 21; index += 1) {
    await createE2EPost({
      body: `E2E guest page ${index.toString().padStart(2, '0')}`,
      profileId: author.id,
    });
  }

  await page.goto('/');
  const posts = page.getByText(/^E2E guest page/, { exact: true });
  await expect(posts).toHaveCount(20);
  await expect(posts.first()).toHaveText('E2E guest page 20');
  await expect(posts.last()).toHaveText('E2E guest page 01');

  const nextPageResponse = waitForGraphQLOperation(page, 'PostListLocalNextPageQuery');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const response = await nextPageResponse;
  expect(response.ok()).toBe(true);
  expect((await response.json()).errors).toBeUndefined();
  await expect(posts).toHaveText(
    Array.from(
      { length: 21 },
      (_, index) => `E2E guest page ${(20 - index).toString().padStart(2, '0')}`,
    ),
  );
  expect((await context.cookies()).some(({ name }) => name === 'kosmo_session')).toBe(false);
  await expect(page.getByRole('tablist', { name: '타임라인' })).toHaveCount(0);
});

test('쿠키 없는 루트는 상세 이동 중 pagination을 멈추고 복귀 후 끝 스크롤을 재개한다', async ({
  page,
}) => {
  const author = await createE2EProfile({ handle: 'e2e-focus-pagination-author' });
  const posts = [];
  for (let index = 0; index < 41; index += 1) {
    posts.push(
      await createE2EPost({
        body: `E2E focus pagination ${index.toString().padStart(2, '0')}\n첫째 줄\n둘째 줄\n셋째 줄`,
        profileId: author.id,
        visibility: PostVisibility.PUBLIC,
      }),
    );
  }

  let nextPageRequests = 0;
  page.on('request', (request) => {
    if (isGraphQLOperation(request.postData(), 'PostListLocalNextPageQuery')) {
      nextPageRequests += 1;
    }
  });

  await page.goto('/');
  const rows = page.getByTestId('post-list-standard-row');
  await expect(rows).toHaveCount(20);
  const detailRowIndex = 10;
  const detailRow = rows.nth(detailRowIndex);
  await detailRow.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const listOffset = await page.evaluate(() => window.scrollY);
  await expect(rows).toHaveCount(20);
  expect(nextPageRequests).toBe(0);
  const detailPost = posts[posts.length - 1 - detailRowIndex]!;
  const detailGlobalId = toGlobalId('Post', detailPost.id);

  await detailRow.getByTestId('post-list-row-body').click();
  await expect(page).toHaveURL(`/@${author.handle}/${detailGlobalId}`);
  await expect(page.getByTestId(`post-thread-current-${detailGlobalId}`)).toBeVisible();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
  });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(nextPageRequests).toBe(0);

  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(rows).toHaveCount(20);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThanOrEqual(Math.max(0, listOffset - 2));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(listOffset + 2);
  expect(nextPageRequests).toBe(0);

  const nextPageResponse = waitForGraphQLOperation(page, 'PostListLocalNextPageQuery');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const response = await nextPageResponse;
  expect(response.ok()).toBe(true);
  await expect(rows).toHaveCount(40);
  expect(nextPageRequests).toBe(1);
});

for (const width of [390, 1440]) {
  for (const timeline of ['home', 'local'] as const) {
    test(`${width}px ${timeline}: 현재 상단 탭 pointer·Enter·Space 재선택은 갱신 중 목록을 유지하고 응답 뒤에도 동작한다`, async ({
      context,
      page,
    }) => {
      const viewer = await createE2ESession({ handle: `e2e-reselect-${timeline}-${width}` });
      for (let index = 0; index < 10; index += 1) {
        await createE2EPost({
          body: `E2E reselect initial post ${index}\n첫째 줄\n둘째 줄\n셋째 줄\n넷째 줄`,
          profileId: viewer.profile!.id,
        });
      }
      await setE2ESessionCookie(context, viewer.token);
      await page.setViewportSize({ width, height: 720 });
      const refreshOperation = timeline === 'home' ? 'HomePageQuery' : 'LocalContentRefetchQuery';
      const initialOperation = timeline === 'home' ? 'HomePageQuery' : 'LocalPageQuery';
      const homeRevalidation =
        timeline === 'home' ? await installHomeRevalidationReadiness(page) : null;
      const initialResponse = waitForGraphQLOperation(page, initialOperation);
      await page.goto(`/${timeline}`);
      await (await initialResponse).finished();
      await expect(page.getByRole('article')).toHaveCount(10);
      if (homeRevalidation) {
        await homeRevalidation.waitForSettled();
        await homeRevalidation.dispose();
      }
      const tab = page
        .getByRole('tablist', { name: '타임라인' })
        .getByRole('tab', { name: timeline === 'home' ? '홈' : '로컬', exact: true });
      const initialPost = page
        .getByRole('article')
        .filter({ hasText: 'E2E reselect initial post 0' });

      let nextRefreshGate: Promise<void> | null = null;
      let releasePendingRefresh: () => void = () => undefined;
      const holdNextRefresh = () => {
        let release!: () => void;
        nextRefreshGate = new Promise<void>((resolve) => {
          release = resolve;
        });
        releasePendingRefresh = release;
        return release;
      };

      await page.route('**/graphql', async (route) => {
        if (!isGraphQLOperation(route.request().postData(), refreshOperation)) {
          await route.continue();
          return;
        }

        const refreshGate = nextRefreshGate;
        nextRefreshGate = null;
        const response = await route.fetch();
        if (refreshGate) {
          await refreshGate;
        }
        await route.fulfill({ response });
      });

      const loadingMessage =
        timeline === 'home' ? '홈을 불러오는 중입니다.' : '로컬 타임라인을 불러오는 중입니다.';
      const inputs = ['pointer', 'Enter', 'Space'] as const;

      try {
        for (const [index, input] of inputs.entries()) {
          const freshPostBody = `E2E reselect fresh post ${index}`;
          await createE2EPost({ body: freshPostBody, profileId: viewer.profile!.id });

          const releaseRefresh = holdNextRefresh();
          const refreshRequest = page.waitForRequest((request) =>
            isGraphQLOperation(request.postData(), refreshOperation),
          );
          const refreshResponse = waitForGraphQLOperation(page, refreshOperation);
          await page.evaluate(() => window.scrollTo(0, 480));
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
          if (input === 'pointer') {
            await tab.click();
          } else {
            await tab.focus();
            await page.keyboard.press(input);
          }

          await refreshRequest;
          await expect(page.getByRole('article')).toHaveCount(10 + index);
          await expect(initialPost).toBeVisible();
          await expect(page.getByText(freshPostBody, { exact: true })).toHaveCount(0);
          await expect(page.getByText(loadingMessage)).toHaveCount(0);
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
          await expect(page).toHaveURL(new RegExp(`/${timeline}$`));
          await expect(tab).toHaveAttribute('aria-selected', 'true');
          await expect(tab).toBeFocused();

          releaseRefresh();
          await (await refreshResponse).finished();
          await expect(page.getByRole('article')).toHaveCount(11 + index);
          await expect(initialPost).toBeVisible();
          await expect(page.getByText(freshPostBody, { exact: true })).toBeVisible();
          await expect(page.getByText(loadingMessage)).toHaveCount(0);
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
          await expect(page).toHaveURL(new RegExp(`/${timeline}$`));
          await expect(tab).toHaveAttribute('aria-selected', 'true');
          await expect(tab).toBeFocused();
        }
      } finally {
        releasePendingRefresh();
        await page.unrouteAll({ behavior: 'wait' });
      }
    });
  }
}
