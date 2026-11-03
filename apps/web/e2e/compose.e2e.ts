import {
  createE2EAccountProfile,
  createE2EPost,
  createE2ESession,
  resetE2EDatabase,
  setE2ESessionCookie,
} from './db-fixtures';
import { expect, test } from './fixtures';
import { readGraphQLOperation, toGlobalId, waitForGraphQLOperation } from './graphql';
import type { Locator, Page, Route } from '@playwright/test';

const quoteFlagUrl = 'https://flags.kos.moe/ofrep/v1/evaluate/flags';

async function routeQuoteFlag(page: Page, response: { body: string; status?: number }) {
  await page.route('**/channel.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript; charset=UTF-8',
      body: `globalThis.__KOSMO_CHANNEL__ = 'prod';\n`,
    }),
  );
  await page.route(quoteFlagUrl, (route) =>
    route.fulfill({ contentType: 'application/json', status: 200, ...response }),
  );
}

function waitForQuoteFlagResponse(page: Page) {
  return page.waitForResponse(
    (response) => response.url() === quoteFlagUrl && response.request().method() === 'POST',
  );
}

async function pasteComposerImage(input: Locator) {
  await input.evaluate((element) => {
    const clipboardData = new DataTransfer();
    const pngBytes = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      ),
      (character) => character.charCodeAt(0),
    );
    clipboardData.items.add(new File([pngBytes], 'clipboard.png', { type: 'image/png' }));
    clipboardData.setData('text/plain', '이 텍스트는 본문에 들어가면 안 됩니다.');
    element.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
    );
  });
}

type PostRequestAcknowledgementInput = {
  bodyText: string;
  contentWarning?: string | null;
  media: readonly { altText: string | null; applyAiProhibitFilter?: boolean; mediaId: string }[];
  mentions?: readonly { end: number; profileId: string; start: number }[];
  replyParentId?: string | null;
  repostSourceId?: string | null;
  sensitiveMedia: boolean;
  visibility: string;
};

const acknowledgedRequestId = '00000000-0000-4000-8000-000000000001';

function acknowledgedPostRequest(
  input: PostRequestAcknowledgementInput,
  author: { displayName: string; handle: string; id: string },
) {
  return {
    data: {
      createPost: {
        post: null,
        request: {
          authorProfile: {
            avatar: null,
            displayName: author.displayName,
            handle: author.handle,
            id: toGlobalId('Profile', author.id),
            relativeHandle: `@${author.handle}`,
          },
          bodyText: input.bodyText,
          contentWarning: input.contentWarning ?? null,
          id: toGlobalId('PostRequest', acknowledgedRequestId),
          media: input.media.map(({ altText, mediaId }) => ({
            __typename: 'Media',
            altText,
            id: mediaId,
            url: `https://media.example/${mediaId}.webp`,
          })),
          post: null,
          requestId: acknowledgedRequestId,
          sensitiveMedia: input.sensitiveMedia,
          status: 'QUEUED',
        },
      },
    },
  };
}

async function openComposer(page: Page) {
  await page.goto('/home');
  await expect(page.getByRole('progressbar')).toHaveCount(0);

  const expand = page.getByRole('button', { name: 'Composer 확장' });
  const open = page.getByRole('button', { name: '글쓰기', exact: true });
  await expect(expand.or(open)).toBeVisible();
  if (await expand.isVisible()) {
    await expand.click();
  } else {
    await open.click();
  }

  const composer = page.getByRole('form', { name: /^게시글 작성 \(@/ });
  await expect(composer).toBeVisible();
  return composer;
}

test.beforeEach(async () => {
  await resetE2EDatabase();
});

test('목록의 재게시 메뉴에서 Quote Composer를 연다', async ({ context, page }) => {
  const sourceBody = 'E2E Quote direct source body';
  const viewer = await createE2ESession({
    displayName: 'E2E Quote Entry Viewer',
    handle: 'e2e-quote-entry-viewer',
  });
  await createE2EPost({
    body: sourceBody,
    profileId: viewer.profile!.id,
  });
  await setE2ESessionCookie(context, viewer.token);
  await page.setViewportSize({ width: 1024, height: 800 });
  await routeQuoteFlag(page, {
    body: JSON.stringify({ flags: [{ key: 'quote', value: true }] }),
  });
  const quoteFlagResponse = waitForQuoteFlagResponse(page);
  await page.goto('/local');
  await (await quoteFlagResponse).finished();

  const sourceRow = page.getByRole('article').filter({ hasText: sourceBody });
  const trigger = sourceRow.getByRole('button', { name: '재게시' });
  await trigger.click();
  const menu = page.getByRole('menu', { name: '재게시 메뉴' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: '재게시하기' })).toBeVisible();
  await menu.getByRole('menuitem', { name: '인용하기' }).click();

  const composer = page.getByRole('dialog', { name: '인용 게시글 쓰기' });
  await expect(composer).toBeVisible();
  await expect(composer.getByText(sourceBody)).toBeVisible();
  await expect(composer.getByRole('textbox', { name: '인용 게시글 본문' })).toBeFocused();
  const dialogBox = await composer.boundingBox();
  const titleBox = await composer.getByRole('heading', { name: '글쓰기' }).boundingBox();
  expect(dialogBox).not.toBeNull();
  expect(titleBox).not.toBeNull();
  expect(
    Math.abs(titleBox!.x + titleBox!.width / 2 - (dialogBox!.x + dialogBox!.width / 2)),
  ).toBeLessThanOrEqual(1);
  const scroll = composer.getByTestId('post-composer-scroll');
  const visibility = composer.getByRole('button', { name: /^공개 범위:/ });
  const footer = composer.getByTestId('post-composer-footer');
  const visibilityBox = await visibility.boundingBox();
  const footerBox = await footer.boundingBox();
  await expect(scroll.getByTestId('post-composer-author')).toBeVisible();
  await expect(scroll.getByRole('button', { name: /^공개 범위:/ })).toHaveCount(0);
  expect(visibilityBox).not.toBeNull();
  expect(footerBox).not.toBeNull();
  // 트리거와 푸터 사이에는 Separator 한 줄(1px)만 있다.
  expect(footerBox!.y - (visibilityBox!.y + visibilityBox!.height)).toBeCloseTo(1, 0);
  expect(Math.abs(visibilityBox!.x - footerBox!.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(visibilityBox!.width - footerBox!.width)).toBeLessThanOrEqual(1);
  await expect(footer).toBeVisible();
  await expect(composer.getByTestId('post-composer-editor')).toHaveCSS('border-width', '0px');
});

for (const [state, response] of [
  [
    'off',
    {
      body: JSON.stringify({ flags: [{ key: 'quote', value: false }] }),
    },
  ],
  ['unconfigured', { body: '{"flags":[]}' }],
] as const) {
  test(`Quote flag ${state} hides Quote while Reply and Repost remain usable`, async ({
    context,
    page,
  }) => {
    const body = `E2E Quote flag ${state} source`;
    const viewer = await createE2ESession({
      displayName: `E2E Quote flag ${state} Viewer`,
      handle: `e2e-quote-flag-${state}`,
    });
    await createE2EPost({ body, profileId: viewer.profile!.id });
    await setE2ESessionCookie(context, viewer.token);
    await routeQuoteFlag(page, response);
    const quoteFlagResponse = waitForQuoteFlagResponse(page);
    await page.goto('/local');
    await (await quoteFlagResponse).finished();

    const post = page.getByRole('article').filter({ hasText: body });
    await post.getByRole('button', { name: '재게시' }).click();
    const menu = page.getByRole('menu', { name: '재게시 메뉴' });
    await expect(menu.getByRole('menuitem', { name: '재게시하기' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: '인용하기' })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await post.getByRole('button', { name: '답글' }).click();
    await expect(page.getByRole('dialog', { name: '답글 쓰기' })).toBeVisible();
  });
}

for (const mode of ['reply', 'quote'] as const) {
  test(`390px ${mode === 'reply' ? 'Reply' : 'Quote'}의 Escape·닫기·Browser Back/Forward는 초안을 보호한다`, async ({
    context,
    page,
  }) => {
    const composerLabel = mode === 'reply' ? '답글' : '인용 게시글';
    const parentBody = `E2E Browser Back ${composerLabel} parent`;
    const childBody = `E2E Browser Back ${composerLabel} child`;
    const draft = `E2E Browser Back ${composerLabel} draft`;
    const viewer = await createE2ESession({
      displayName: `E2E Browser Back ${composerLabel} Viewer`,
      handle: `e2e-browser-back-${mode}-viewer`,
    });
    const parent = await createE2EPost({ body: parentBody, profileId: viewer.profile!.id });
    const child = await createE2EPost({
      body: childBody,
      profileId: viewer.profile!.id,
      replyParentId: parent.id,
    });
    const parentPath = `/@${viewer.profile!.handle}/${toGlobalId('Post', parent.id)}`;
    const childPath = `/@${viewer.profile!.handle}/${toGlobalId('Post', child.id)}`;

    await setE2ESessionCookie(context, viewer.token);
    await page.setViewportSize({ width: 390, height: 844 });
    if (mode === 'quote') {
      await routeQuoteFlag(page, {
        body: JSON.stringify({ flags: [{ key: 'quote', value: true }] }),
      });
    }
    const quoteFlagResponse = mode === 'quote' ? waitForQuoteFlagResponse(page) : undefined;
    await page.goto('/local');
    if (quoteFlagResponse) {
      await (await quoteFlagResponse).finished();
    }

    const post = page.getByRole('article').filter({ hasText: parentBody });
    await expect(post).toBeVisible();
    await post.getByTestId('post-list-row-body').click();
    await expect(page).toHaveURL(new RegExp(`${parentPath.replaceAll('/', '\\/')}$`));
    const childRow = page.getByTestId(`post-thread-item-${toGlobalId('Post', child.id)}`);
    await expect(childRow).toBeVisible();
    await childRow.getByTestId('post-list-row-body').click();
    await expect(page).toHaveURL(new RegExp(`${childPath.replaceAll('/', '\\/')}$`));
    await page.evaluate(() => window.history.back());
    await expect(page).toHaveURL(new RegExp(`${parentPath.replaceAll('/', '\\/')}$`));
    await expect(
      page.getByText(parentBody, { exact: true }).filter({ visible: true }),
    ).toBeVisible();

    const historyLength = await page.evaluate(() => window.history.length);
    const detailEngagement = page.getByTestId('post-layout-engagement').filter({ visible: true });
    if (mode === 'reply') {
      await detailEngagement.getByTestId('post-action-reply').click();
    } else {
      await detailEngagement.getByTestId('post-action-repost').click();
      const repostMenu = page.getByRole('menu', { name: '재게시 메뉴' });
      await expect(repostMenu).toBeVisible();
      await repostMenu.getByRole('menuitem', { name: '인용하기' }).click();
    }
    const composer = page.getByRole('dialog', { name: `${composerLabel} 쓰기` });
    const input = composer.getByRole('textbox', { name: `${composerLabel} 본문` });
    await input.fill(draft);
    await expect(input).toHaveValue(draft);
    await expect.poll(() => page.evaluate(() => window.history.length)).toBe(historyLength);

    await composer.getByRole('heading', { name: '글쓰기' }).click();
    await page.keyboard.press('Escape');
    const discardDialog = page.getByRole('alertdialog', {
      name: `${composerLabel} 작성을 취소할까요?`,
    });
    await expect(discardDialog).toBeVisible();
    await discardDialog.getByRole('button', { name: '계속 작성' }).click();
    await expect(composer).toBeVisible();
    await expect(input).toHaveValue(draft);
    await expect(page).toHaveURL(new RegExp(`${parentPath.replaceAll('/', '\\/')}$`));

    await composer.getByRole('button', { name: '글쓰기 닫기', exact: true }).click();
    await expect(discardDialog).toBeVisible();
    await discardDialog.getByRole('button', { name: '계속 작성' }).click();
    await expect(composer).toBeVisible();
    await expect(input).toHaveValue(draft);

    await page.evaluate(() => window.history.forward());

    await expect(page).toHaveURL(new RegExp(`${parentPath.replaceAll('/', '\\/')}$`));
    await expect(discardDialog).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.history.length)).toBe(historyLength);
    await discardDialog.getByRole('button', { name: '계속 작성' }).click();
    await expect(composer).toBeVisible();
    await expect(input).toHaveValue(draft);
    await expect.poll(() => page.evaluate(() => window.history.length)).toBe(historyLength);

    await page.evaluate(() => window.history.back());
    await expect(page).toHaveURL(new RegExp(`${parentPath.replaceAll('/', '\\/')}$`));
    await expect(discardDialog).toBeVisible();
    await discardDialog.getByRole('button', { name: '계속 작성' }).click();
    await expect(composer).toBeVisible();
    await expect(input).toHaveValue(draft);
    await expect.poll(() => page.evaluate(() => window.history.length)).toBe(historyLength);

    await page.evaluate(() => window.history.back());
    await expect(discardDialog).toBeVisible();
    await discardDialog.getByRole('button', { name: '작성 취소' }).click();
    await expect(page).toHaveURL(/\/local$/);
    await expect(page.getByRole('dialog', { name: `${composerLabel} 쓰기` })).toHaveCount(0);
  });
}

test('Web Composer는 긴 본문을 중앙에서 스크롤하고 footer를 modal 바닥에 유지한다', async ({
  context,
  page,
}) => {
  const viewer = await createE2ESession({
    displayName: 'E2E Web Composer Layout',
    handle: 'e2e-web-composer-layout',
  });
  await setE2ESessionCookie(context, viewer.token);
  await page.setViewportSize({ width: 1024, height: 380 });

  const composer = await openComposer(page);
  const input = composer.getByRole('textbox', { name: '게시글 본문' });
  await input.fill('긴 본문 줄\n'.repeat(60));

  const scroll = composer.getByTestId('post-composer-scroll');
  const footer = composer.getByTestId('post-composer-footer');
  const metrics = await scroll.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  const footerBox = await footer.boundingBox();

  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  expect(footerBox).not.toBeNull();
  expect(footerBox!.y + footerBox!.height).toBeLessThanOrEqual(380);
});

test('compose에서 공개 범위와 500자 제한을 적용해 게시 요청을 접수하고 실제 게시한다', async ({
  context,
  page,
}) => {
  test.setTimeout(60_000);
  const body = 'E2E compose createPost body';
  const editorBody = `  ${body}\n\nsecond line  `;
  const viewer = await createE2ESession({
    displayName: 'E2E Composer',
    handle: 'e2e-composer',
  });
  await setE2ESessionCookie(context, viewer.token);
  await page.setViewportSize({ width: 320, height: 720 });
  const composer = await openComposer(page);
  const input = composer.getByRole('textbox', { name: '게시글 본문' });
  const submit = composer.getByRole('button', { name: '게시', exact: true });

  await expect(input).toBeVisible();
  const footer = composer.getByTestId('mobile-composer-footer');
  await expect.poll(async () => (await footer.boundingBox())?.y).toBe(720 - 64);
  expect((await input.boundingBox())!.height).toBeGreaterThan(300);

  await expect(composer.getByText('@e2e-composer')).toBeVisible();
  await expect(submit).toBeDisabled();
  await input.fill('x'.repeat(501));
  await expect(composer.getByText('-1', { exact: true })).toBeVisible();
  await expect(submit).toBeDisabled();
  await input.fill(' '.repeat(500));
  await expect(composer.getByText('500', { exact: true })).toBeVisible();
  await expect(submit).toBeDisabled();

  await input.fill(editorBody);
  const visibilityTrigger = composer.getByRole('button', { name: /^공개 범위:/ });
  const editorBeforeOpen = await input.boundingBox();
  expect(editorBeforeOpen).not.toBeNull();

  await visibilityTrigger.click();
  const visibilityMenu = page.getByRole('listbox', { name: '공개 범위 선택' });
  await expect(visibilityMenu).toBeVisible();
  // listbox는 Surface 테두리 안쪽의 스크롤 영역이라 메뉴 상자는 부모 요소로 잰다.
  const visibilityMenuBox = await visibilityMenu.locator('xpath=..').boundingBox();
  const viewport = page.viewportSize();
  expect(visibilityMenuBox).not.toBeNull();
  expect(visibilityMenuBox?.width).toBe(280);
  expect(viewport).not.toBeNull();
  expect(visibilityMenuBox?.x).toBeGreaterThanOrEqual(0);
  expect(visibilityMenuBox!.x + visibilityMenuBox!.width).toBeLessThanOrEqual(viewport!.width);

  const editorAfterOpen = await input.boundingBox();
  expect(editorAfterOpen).not.toBeNull();
  expect(editorAfterOpen?.y).toBe(editorBeforeOpen?.y);

  await expect(visibilityMenu.getByRole('option', { name: '조용한 공개' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await composer.getByRole('heading', { name: '글쓰기' }).click();
  await expect(visibilityMenu).toHaveCount(0);

  await visibilityTrigger.click();
  await page.keyboard.press('Escape');
  await expect(visibilityMenu).toHaveCount(0);
  await expect(visibilityTrigger).toBeFocused();

  await visibilityTrigger.click();
  await page.keyboard.press('End');
  const directOption = visibilityMenu.getByRole('option', { name: '언급한 프로필만' });
  await expect(directOption).toBeFocused();
  await expect(directOption).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowUp');
  const followersOption = visibilityMenu.getByRole('option', { name: '팔로워만' });
  await expect(followersOption).toBeFocused();
  await expect(followersOption).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(visibilityMenu).toHaveCount(0);
  await expect(composer.getByRole('button', { name: '공개 범위: 팔로워만' })).toBeVisible();

  await visibilityTrigger.click();
  await page.keyboard.press('Home');
  const publicOption = visibilityMenu.getByRole('option', { name: '공개', exact: true });
  await expect(publicOption).toBeFocused();
  await page.keyboard.press('Space');
  await expect(visibilityMenu).toHaveCount(0);
  await expect(composer.getByRole('button', { name: '공개 범위: 공개' })).toBeFocused();

  const mutationResponse = waitForGraphQLOperation(page, 'PostComposerCreatePostMutation');
  await submit.click();
  const response = await mutationResponse;
  const operation = readGraphQLOperation(response.request().postData());
  const responseBody = (await response.json()) as {
    data?: {
      createPost?: { post?: { id?: string | null } | null } | null;
    };
    errors?: unknown[];
  };
  const createdPostId = responseBody.data?.createPost?.post?.id;

  expect(response.ok(), JSON.stringify(responseBody, null, 2)).toBe(true);
  expect(responseBody.errors, JSON.stringify(responseBody, null, 2)).toBeUndefined();
  expect(operation?.operationName).toBe('PostComposerCreatePostMutation');
  expect(operation?.variables?.input).not.toHaveProperty('requestId');
  expect(operation?.variables).toMatchObject({
    input: {
      bodyText: `${body}\n\nsecond line`,
      visibility: 'PUBLIC',
    },
  });
  expect(createdPostId).toEqual(expect.any(String));
  await expect(page.getByRole('dialog', { name: '글쓰기' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/home$/);
  await expect
    .poll(() => page.getByRole('article').filter({ hasText: body }).count(), {
      timeout: 30_000,
    })
    .toBeGreaterThan(0);

  await page.goto('/@e2e-composer');
  const publishedArticle = page.getByRole('article').filter({ hasText: body }).first();
  await expect(publishedArticle).toBeVisible();
  await publishedArticle.getByTestId('post-list-row-body').click();
  await expect(page).toHaveURL(/\/@e2e-composer\/[^/]+$/);
  const publishedPath = decodeURIComponent(new URL(page.url()).pathname);
  expect(publishedPath).toMatch(/^\/@e2e-composer\/[^/]+$/);
  await expect(
    page
      .getByTestId('post-detail-scroll')
      .getByTestId(`post-thread-current-${publishedPath.split('/').at(-1)}`)
      .getByText(body),
  ).toBeVisible();
  const publishedPostResponse = waitForGraphQLOperation(page, 'PostDetailQuery').then(
    async (response) => ({
      response,
      body: (await response.json()) as {
        data?: {
          node?: {
            __typename?: string | null;
            id?: string | null;
            profile?: { relativeHandle?: string | null } | null;
            replyParent?: { id?: string | null } | null;
          } | null;
        };
        errors?: unknown[];
      },
    }),
  );
  await page.reload();
  const { response: publishedPost, body: publishedBody } = await publishedPostResponse;
  const publishedOperation = readGraphQLOperation(publishedPost.request().postData());
  expect(publishedPost.ok(), JSON.stringify(publishedBody, null, 2)).toBe(true);
  expect(publishedBody.errors, JSON.stringify(publishedBody, null, 2)).toBeUndefined();
  expect(publishedOperation?.variables?.postId).toEqual(expect.any(String));
  expect(publishedOperation?.variables?.postId).toBe(publishedPath.split('/').at(-1));
  expect(publishedBody.data?.node).toMatchObject({
    __typename: 'Post',
    id: publishedOperation?.variables?.postId,
    profile: { relativeHandle: '@e2e-composer' },
    replyParent: null,
  });
  await expect(page.getByText(body).filter({ visible: true })).toBeVisible();
});

test('좁은 Web에서 게시 성공 알림이 떠 있는 동안 하단 탭으로 이동한다', async ({
  context,
  page,
}) => {
  const viewer = await createE2ESession({
    displayName: 'E2E Composer Navigation',
    handle: 'e2e-composer-navigation',
  });
  await setE2ESessionCookie(context, viewer.token);
  await page.setViewportSize({ width: 390, height: 500 });
  const composer = await openComposer(page);
  await composer.getByRole('textbox', { name: '게시글 본문' }).fill('E2E post before navigation');
  await composer.getByRole('button', { name: '게시', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '글쓰기' })).toHaveCount(0);

  const successToast = page.getByRole('alert').filter({ hasText: '게시했어요' });
  await expect(successToast).toBeVisible();
  await page
    .getByRole('navigation', { name: '하단 탐색' })
    .getByRole('link', { name: '검색', exact: true })
    .click();
  await expect(successToast).toBeVisible();
  await expect(page).toHaveURL(/\/search$/);
});

test('기본 공개 범위 저장부터 Local 재선택까지 production wiring을 유지한다', async ({
  context,
  page,
}) => {
  test.setTimeout(60_000);
  const viewer = await createE2ESession({
    displayName: 'E2E Production Wiring',
    handle: 'e2e-production-wiring',
  });
  await setE2ESessionCookie(context, viewer.token);

  await page.goto('/settings/default-post-visibility');
  await expect(page).toHaveURL(/\/settings\/profile$/);
  const visibilityControl = page.getByRole('button', { name: /^게시물 기본 공개 범위: / });
  const visibilityLabel = (label: string) => `게시물 기본 공개 범위: ${label}`;
  const chooseVisibility = async (label: string) => {
    await visibilityControl.click();
    await page
      .getByRole('dialog', { name: '게시물 기본 공개 범위' })
      .getByRole('radio', { name: label, exact: true })
      .click();
  };
  const automaticApproval = page.getByRole('switch', { name: '팔로우 요청 자동 승인' });

  await expect(visibilityControl).toBeEnabled();
  await expect(visibilityControl).toHaveAccessibleName(visibilityLabel('조용한 공개'));
  await expect(automaticApproval).toBeEnabled();
  await expect(page.getByRole('button', { name: '프로필 게시 설정 저장' })).toHaveCount(0);

  let abortFirstSettingsMutation = true;
  const failFirstSettingsMutation = async (route: Route) => {
    const operation = readGraphQLOperation(route.request().postData());
    if (
      abortFirstSettingsMutation &&
      operation?.operationName === 'SettingsProfileDetailUpdateProfileMutation'
    ) {
      abortFirstSettingsMutation = false;
      await route.abort('failed');
      return;
    }
    await route.fallback();
  };
  await page.route('**/graphql', failFirstSettingsMutation);

  await chooseVisibility('전체 공개');
  await expect(page.getByRole('alert')).toContainText(
    '설정을 저장하지 못했어요. 다시 변경해주세요.',
  );
  await expect(visibilityControl).toHaveAccessibleName(visibilityLabel('조용한 공개'));
  await expect(visibilityControl).toBeEnabled();

  const visibilityMutationResponse = waitForGraphQLOperation(
    page,
    'SettingsProfileDetailUpdateProfileMutation',
  );
  await chooseVisibility('전체 공개');
  const visibilityResponse = await visibilityMutationResponse;
  const visibilityBody = (await visibilityResponse.json()) as {
    data?: {
      updateProfile?: {
        profile?: {
          private?: { defaultPostVisibility?: string | null } | null;
        } | null;
      } | null;
    };
    errors?: unknown[];
  };

  expect(visibilityResponse.ok(), JSON.stringify(visibilityBody, null, 2)).toBe(true);
  expect(visibilityBody.errors, JSON.stringify(visibilityBody, null, 2)).toBeUndefined();
  expect(visibilityBody.data?.updateProfile?.profile?.private?.defaultPostVisibility).toBe(
    'PUBLIC',
  );
  expect(readGraphQLOperation(visibilityResponse.request().postData())?.variables).toEqual({
    input: { defaultPostVisibility: 'PUBLIC' },
  });
  await expect(visibilityControl).toHaveAccessibleName(visibilityLabel('전체 공개'));
  await expect(visibilityControl).toBeEnabled();

  const followPolicyMutationResponse = waitForGraphQLOperation(
    page,
    'SettingsProfileDetailUpdateProfileMutation',
  );
  await automaticApproval.uncheck();
  const followPolicyResponse = await followPolicyMutationResponse;
  const followPolicyBody = (await followPolicyResponse.json()) as {
    data?: {
      updateProfile?: {
        profile?: { followPolicy?: string } | null;
      } | null;
    };
    errors?: unknown[];
  };

  expect(followPolicyResponse.ok(), JSON.stringify(followPolicyBody, null, 2)).toBe(true);
  expect(followPolicyBody.errors, JSON.stringify(followPolicyBody, null, 2)).toBeUndefined();
  expect(followPolicyBody.data?.updateProfile?.profile?.followPolicy).toBe('APPROVAL_REQUIRED');
  expect(readGraphQLOperation(followPolicyResponse.request().postData())?.variables).toEqual({
    input: { followPolicy: 'APPROVAL_REQUIRED' },
  });
  await expect(automaticApproval).not.toBeChecked();
  await expect(automaticApproval).toBeEnabled();
  await page.unroute('**/graphql', failFirstSettingsMutation);

  await page.reload();
  await expect(visibilityControl).toHaveAccessibleName(visibilityLabel('전체 공개'));
  await expect(automaticApproval).not.toBeChecked();

  const body = 'E2E production wiring local body';
  const composer = await openComposer(page);
  const input = composer.getByRole('textbox', { name: '게시글 본문' });
  const submit = composer.getByRole('button', { name: '게시', exact: true });

  await expect(composer.getByRole('button', { name: '공개 범위: 공개' })).toBeVisible();
  await input.fill(body);
  const submitResponsePromise = waitForGraphQLOperation(page, 'PostComposerCreatePostMutation');
  await submit.click();
  const submitResponse = await submitResponsePromise;
  const submitOperation = readGraphQLOperation(submitResponse.request().postData());
  const submitBody = (await submitResponse.json()) as {
    data?: {
      createPost?: { post?: { id?: string | null } | null } | null;
    };
    errors?: unknown[];
  };

  expect(submitResponse.ok(), JSON.stringify(submitBody, null, 2)).toBe(true);
  expect(submitBody.errors, JSON.stringify(submitBody, null, 2)).toBeUndefined();
  expect(submitOperation?.variables?.input).not.toHaveProperty('requestId');
  expect(submitOperation?.variables).toMatchObject({
    input: {
      bodyText: body,
      visibility: 'PUBLIC',
    },
  });
  expect(submitBody.data?.createPost?.post?.id).toEqual(expect.any(String));
  const localResponsePromise = waitForGraphQLOperation(page, 'LocalPageQuery');
  await page.goto('/local');
  const localResponse = await localResponsePromise;
  const localBody = (await localResponse.json()) as {
    data?: {
      localTimeline?: {
        edges?: Array<{
          node?: {
            id?: string | null;
            content?: { bodyText?: string | null } | null;
          } | null;
        } | null> | null;
      } | null;
    };
    errors?: unknown[];
  };

  expect(localResponse.ok(), JSON.stringify(localBody, null, 2)).toBe(true);
  expect(localBody.errors, JSON.stringify(localBody, null, 2)).toBeUndefined();
  const createdPostId = localBody.data?.localTimeline?.edges?.find(
    (edge) => edge?.node?.content?.bodyText === body,
  )?.node?.id;
  expect(createdPostId).toEqual(expect.any(String));
  expect(localBody.data?.localTimeline?.edges).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ node: expect.objectContaining({ id: createdPostId }) }),
    ]),
  );
  await expect(page.getByText(body, { exact: true })).toBeVisible();

  const reselectResponsePromise = waitForGraphQLOperation(page, 'LocalContentRefetchQuery');
  await page
    .getByRole('navigation', { name: '주요 메뉴' })
    .getByRole('link', { name: '홈', exact: true })
    .click();
  const reselectResponse = await reselectResponsePromise;
  const reselectBody = (await reselectResponse.json()) as {
    data?: {
      localTimeline?: {
        edges?: Array<{
          node?: {
            id?: string | null;
            content?: { bodyText?: string | null } | null;
          } | null;
        } | null> | null;
      } | null;
    };
    errors?: unknown[];
  };

  expect(reselectResponse.ok(), JSON.stringify(reselectBody, null, 2)).toBe(true);
  expect(reselectBody.errors, JSON.stringify(reselectBody, null, 2)).toBeUndefined();
  expect(
    reselectBody.data?.localTimeline?.edges?.some(
      (edge) => edge?.node?.content?.bodyText === body && edge?.node?.id === createdPostId,
    ),
  ).toBe(true);
  expect(reselectBody.data?.localTimeline?.edges).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ node: expect.objectContaining({ id: createdPostId }) }),
    ]),
  );
  await expect(page.getByText(body, { exact: true })).toBeVisible();
});

test('Composer 프로필 선택은 draft와 공개 범위를 유지하고 선택 프로필로 실제 게시한다', async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  const body = 'E2E composer profile body';
  const contentWarning = 'E2E composer content warning';
  const session = await createE2ESession({
    displayName: 'E2E Composer Profile A',
    handle: 'e2e-composer-profile-a',
  });
  const selectedProfile = await createE2EAccountProfile({
    accountId: session.account.id,
    displayName: 'E2E Composer Profile B',
    handle: 'e2e-composer-profile-b',
  });
  const sessionProfileId = toGlobalId('Profile', session.profile!.id);
  const selectedProfileId = toGlobalId('Profile', selectedProfile.id);

  await setE2ESessionCookie(context, session.token);
  const mediaId = 'media-composer-profile-e2e';
  await page.route('**/graphql', async (route) => {
    const operation = readGraphQLOperation(route.request().postData());
    if (operation?.operationName === 'PostComposerIssueMediaUploadUrlMutation') {
      await route.fulfill({
        body: JSON.stringify({
          data: {
            issueMediaUploadUrl: {
              media: { id: mediaId },
              uploadUrl: 'https://upload.example/composer-profile-e2e',
            },
          },
        }),
        contentType: 'application/json',
        status: 200,
      });
      return;
    }
    await route.fallback();
  });
  await page.route('https://upload.example/**', async (route) => {
    await route.fulfill({ body: '', status: 204 });
  });

  const initialHomeResponse = waitForGraphQLOperation(page, 'HomePageQuery');
  const composer = await openComposer(page);
  const initialHomeBody = (await (await initialHomeResponse).json()) as {
    data?: {
      currentSession?: { selectedProfile?: { id?: string | null } | null } | null;
    };
    errors?: unknown[];
  };

  expect(initialHomeBody.errors, JSON.stringify(initialHomeBody, null, 2)).toBeUndefined();
  expect(initialHomeBody.data?.currentSession?.selectedProfile?.id).toBe(sessionProfileId);

  const input = composer.getByRole('textbox', { name: '게시글 본문', exact: true });
  await input.fill(body);
  await composer.getByRole('button', { name: '콘텐츠 경고 켜기', exact: true }).click();
  const contentWarningInput = composer.getByRole('textbox', {
    name: '콘텐츠 경고',
    exact: true,
  });
  await contentWarningInput.fill(contentWarning);

  const visibilityTrigger = composer.getByRole('button', { name: /^공개 범위:/ });
  await visibilityTrigger.click();
  const visibilityMenu = page.getByRole('listbox', { name: '공개 범위 선택' });
  await visibilityMenu.getByRole('option', { name: '팔로워만', exact: true }).click();

  await composer.getByRole('button', { name: '작성 프로필', exact: true }).click();
  const profilePicker = page
    .getByRole('dialog', { name: '글쓰기', exact: true })
    .getByLabel('프로필 전환');
  await expect(profilePicker).toBeVisible();
  await profilePicker
    .getByRole('button', {
      name: `${selectedProfile.displayName}, @${selectedProfile.handle}`,
      exact: true,
    })
    .click();

  await expect(composer.getByText(selectedProfile.displayName, { exact: true })).toBeVisible();
  await expect(input).toHaveValue(body);
  await expect(contentWarningInput).toHaveValue(contentWarning);
  await expect(composer.getByRole('button', { name: '공개 범위: 팔로워만' })).toBeVisible();

  const issueMediaResponse = waitForGraphQLOperation(
    page,
    'PostComposerIssueMediaUploadUrlMutation',
  );
  await pasteComposerImage(input);
  const issueMediaOperation = readGraphQLOperation((await issueMediaResponse).request().postData());
  await expect(composer.getByLabel('첨부 이미지 1, 업로드 완료')).toBeVisible();
  expect(issueMediaOperation?.variables).toMatchObject({
    input: { actorProfileId: selectedProfileId },
  });
  await expect(input).toHaveValue(body);
  await composer.getByRole('button', { name: '첨부 이미지 1 제거', exact: true }).click();
  await expect(composer.getByLabel('첨부 이미지 1, 업로드 완료')).toHaveCount(0);

  const submitResponsePromise = waitForGraphQLOperation(page, 'PostComposerCreatePostMutation');
  await composer.getByRole('button', { name: '게시', exact: true }).click();
  const response = await submitResponsePromise;
  const operation = readGraphQLOperation(response.request().postData());
  const responseBody = (await response.json()) as {
    data?: {
      createPost?: { post?: { id?: string | null } | null } | null;
    };
    errors?: unknown[];
  };
  const createdPostId = responseBody.data?.createPost?.post?.id;

  expect(response.ok(), JSON.stringify(responseBody, null, 2)).toBe(true);
  expect(responseBody.errors, JSON.stringify(responseBody, null, 2)).toBeUndefined();
  expect(createdPostId).toEqual(expect.any(String));
  expect(operation?.variables?.input).not.toHaveProperty('requestId');
  expect(operation?.variables).toMatchObject({
    input: {
      bodyText: body,
      contentWarning,
      media: [],
      actorProfileId: selectedProfileId,
      sensitiveMedia: false,
      visibility: 'FOLLOWERS',
    },
  });

  const refreshedHomeResponse = waitForGraphQLOperation(page, 'HomePageQuery').then(
    async (response) => ({
      response,
      body: (await response.json()) as {
        data?: {
          currentSession?: { selectedProfile?: { id?: string | null } | null } | null;
        };
        errors?: unknown[];
      },
    }),
  );
  await page.reload();
  const { body: refreshedHomeBody } = await refreshedHomeResponse;
  expect(refreshedHomeBody.errors, JSON.stringify(refreshedHomeBody, null, 2)).toBeUndefined();
  expect(refreshedHomeBody.data?.currentSession?.selectedProfile?.id).toBe(sessionProfileId);

  await page.getByRole('button', { name: '프로필 목록' }).first().click();
  const profileSwitcher = page.getByLabel('프로필 전환');
  await expect(profileSwitcher).toBeVisible();
  const selectedSessionResponse = waitForGraphQLOperation(page, 'SessionProviderQuery');
  await page
    .getByLabel('전환할 프로필 목록')
    .getByRole('button')
    .filter({ hasText: `@${selectedProfile.handle}` })
    .click();

  const selectedSessionBody = await (await selectedSessionResponse).json();
  expect(selectedSessionBody.data?.currentSession?.selectedProfile?.id).toBe(selectedProfileId);
  await expect(
    page
      .getByRole('group', { name: '활성 프로필', exact: true })
      .getByText(`@${selectedProfile.handle}`, { exact: true }),
  ).toBeVisible();
  await page.goto(`/@${selectedProfile.handle}`);
  const publishedPostRow = page
    .getByTestId('post-list-standard-row')
    .filter({ hasText: contentWarning, visible: true });
  await expect(publishedPostRow).toBeVisible();
  await publishedPostRow.getByRole('link').last().click();
  await expect(page).toHaveURL(/\/@e2e-composer-profile-b\/[^/]+$/);
  const publishedPostPathId = new URL(page.url()).pathname.split('/').at(-1);
  const publishedPostId = decodeURIComponent(publishedPostPathId ?? '');
  const publishedArticle = page.getByRole('article').filter({ hasText: contentWarning }).first();
  const showBody = publishedArticle.getByRole('button', {
    name: `${contentWarning}, 본문, 보기`,
    exact: true,
  });
  await expect(showBody).toBeVisible();
  await showBody.click();
  await expect(publishedArticle.getByText(body, { exact: true })).toBeVisible();

  const detailResponse = waitForGraphQLOperation(page, 'PostDetailQuery').then(
    async (response) => ({
      response,
      body: (await response.json()) as {
        data?: {
          node?: {
            __typename?: string | null;
            id?: string | null;
            profile?: { relativeHandle?: string | null } | null;
            replyParent?: { id?: string | null } | null;
          } | null;
        };
        errors?: unknown[];
      },
    }),
  );
  await page.reload();
  const { response: detail, body: detailBody } = await detailResponse;
  const detailOperation = readGraphQLOperation(detail.request().postData());
  expect(detail.ok(), JSON.stringify(detailBody, null, 2)).toBe(true);
  expect(detailBody.errors, JSON.stringify(detailBody, null, 2)).toBeUndefined();
  expect(detailOperation?.variables?.postId).toBe(publishedPostId);
  expect(detailBody.data?.node).toMatchObject({
    __typename: 'Post',
    id: publishedPostId,
    profile: { relativeHandle: `@${selectedProfile.handle}` },
    replyParent: null,
  });
});

test('compose에서 이미지 clipboard paste는 본문을 보존하고 기존 Media 제출 흐름을 사용한다', async ({
  context,
  page,
}) => {
  const viewer = await createE2ESession({
    displayName: 'E2E Clipboard Composer',
    handle: 'e2e-clipboard-composer',
  });
  await setE2ESessionCookie(context, viewer.token);

  let mediaCount = 0;
  const rawUploads: Array<{ byteLength: number; contentType?: string; url: string }> = [];
  let createPostVariables: Record<string, unknown> | null = null;
  await page.route('**/graphql', async (route) => {
    const operation = readGraphQLOperation(route.request().postData());
    if (operation?.operationName === 'PostComposerIssueMediaUploadUrlMutation') {
      mediaCount += 1;
      await route.fulfill({
        body: JSON.stringify({
          data: {
            issueMediaUploadUrl: {
              media: { id: `media-clipboard-e2e-${mediaCount}` },
              uploadUrl: `https://upload.example/clipboard-${mediaCount}`,
            },
          },
        }),
        contentType: 'application/json',
        status: 200,
      });
      return;
    }
    if (operation?.operationName === 'PostComposerCreatePostMutation') {
      createPostVariables = operation.variables ?? null;
      const input = operation.variables?.input as PostRequestAcknowledgementInput;
      await route.fulfill({
        body: JSON.stringify(
          acknowledgedPostRequest(input, {
            displayName: viewer.profile!.displayName,
            handle: viewer.profile!.handle,
            id: viewer.profile!.id,
          }),
        ),
        contentType: 'application/json',
        status: 200,
      });
      return;
    }
    await route.fallback();
  });
  await page.route('https://upload.example/**', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      rawUploads.push({
        byteLength: request.postDataBuffer()?.byteLength ?? 0,
        contentType: request.headers()['content-type'],
        url: request.url(),
      });
    }
    await route.fulfill({ body: '', status: 204 });
  });

  const composer = await openComposer(page);
  const input = composer.getByRole('textbox', { name: '게시글 본문' });
  const submit = composer.getByRole('button', { name: '게시', exact: true });
  await input.fill('기존 본문');
  await input.evaluate((element) => element.setSelectionRange(2, 2));

  await pasteComposerImage(input);

  await expect(input).toHaveValue('기존 본문');
  await expect(input).toHaveJSProperty('selectionStart', 2);
  await expect(composer.getByLabel('첨부 이미지 1, 업로드 완료')).toBeVisible();
  await expect(submit).toBeEnabled();

  const edit = composer.getByRole('button', { name: '첨부 이미지 1 편집', exact: true });
  await edit.click();
  await expect(composer.getByTestId('web-composer-media-editor')).toBeVisible();
  await composer.getByRole('textbox', { name: '이미지 설명' }).fill('보존할 이미지 설명');
  await composer.getByRole('tab', { name: '민감도', exact: true }).click();
  await composer.getByRole('switch', { name: '민감한 이미지' }).check();
  await composer.getByRole('button', { name: '완료', exact: true }).click();
  await expect(input).toHaveValue('기존 본문');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(composer.getByTestId('mobile-fullscreen-composer-candidate')).toBeVisible();
  await pasteComposerImage(input);
  await expect(composer.getByLabel('첨부 이미지 2, 업로드 완료')).toBeVisible();
  const footer = composer.getByTestId('mobile-composer-footer');
  await expect.poll(async () => (await footer.boundingBox())?.y).toBe(844 - 64);

  await edit.click();
  await expect(composer.getByRole('textbox', { name: '이미지 설명' })).toHaveValue(
    '보존할 이미지 설명',
  );
  await page.setViewportSize({ width: 390, height: 320 });
  const altInput = composer.getByRole('textbox', { name: '이미지 설명' });
  await altInput.fill('보존할 이미지 설명');
  await expect(altInput).toBeInViewport();
  const completeEdit = composer.getByRole('button', { name: '완료', exact: true });
  await expect(completeEdit).toBeInViewport();
  await completeEdit.click();
  await expect(composer.getByTestId('mobile-composer-media-editor')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '글쓰기' })).toHaveCount(0);
  await page.getByRole('button', { name: '글쓰기', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(composer.getByTestId('mobile-fullscreen-composer-candidate')).toBeVisible();
  await expect(composer.getByTestId('mobile-composer-media-editor')).toHaveCount(0);
  await expect(input).toHaveValue('기존 본문');
  await expect(composer.getByLabel('첨부 이미지 2, 업로드 완료')).toBeVisible();

  const submitResponsePromise = waitForGraphQLOperation(page, 'PostComposerCreatePostMutation');
  await submit.click();
  const response = await submitResponsePromise;
  const responseBody = (await response.json()) as {
    data?: { createPost?: { request?: { requestId?: string | null } | null } | null };
    errors?: unknown[];
  };
  expect(response.status()).toBe(200);
  expect(responseBody.errors, JSON.stringify(responseBody, null, 2)).toBeUndefined();
  expect(responseBody.data?.createPost?.request?.requestId).toBe(acknowledgedRequestId);
  expect(rawUploads.map(({ url }) => url)).toEqual([
    'https://upload.example/clipboard-1',
    'https://upload.example/clipboard-2',
  ]);
  expect(
    rawUploads.every(
      ({ byteLength, contentType }) =>
        byteLength > 0 && /^image\/(png|webp)$/.test(contentType ?? ''),
    ),
  ).toBe(true);
  expect(createPostVariables).toMatchObject({
    input: {
      bodyText: '기존 본문',
      media: [
        {
          altText: '보존할 이미지 설명',
          applyAiProhibitFilter: false,
          mediaId: 'media-clipboard-e2e-1',
        },
        { altText: null, applyAiProhibitFilter: false, mediaId: 'media-clipboard-e2e-2' },
      ],
      sensitiveMedia: true,
    },
  });
  await expect(page.getByRole('dialog', { name: '글쓰기' })).toHaveCount(0);
});

test('Composer 프로필 전환은 첨부 이미지 편집 상태와 draft를 유지한다', async ({
  context,
  page,
}) => {
  const body = 'E2E profile switcher media draft';
  const mediaId = 'media-profile-switcher-e2e-1';
  const altText = '프로필 전환 뒤에도 유지할 대체 텍스트';
  const session = await createE2ESession({
    displayName: 'E2E Composer Media A',
    handle: 'e2e-composer-media-a',
  });
  const secondProfile = await createE2EAccountProfile({
    accountId: session.account.id,
    displayName: 'E2E Composer Media B',
    handle: 'e2e-composer-media-b',
  });
  const firstProfileId = toGlobalId('Profile', session.profile!.id);
  const secondProfileId = toGlobalId('Profile', secondProfile.id);
  let createPostVariables: Record<string, unknown> | null = null;
  let issueMediaProfileId: string | null = null;
  const rawUploads: Array<{ byteLength: number; contentType?: string; url: string }> = [];

  await setE2ESessionCookie(context, session.token);
  await page.route('**/graphql', async (route) => {
    const operation = readGraphQLOperation(route.request().postData());
    if (operation?.operationName === 'PostComposerIssueMediaUploadUrlMutation') {
      issueMediaProfileId =
        (operation.variables?.input as { actorProfileId?: string } | undefined)?.actorProfileId ??
        null;
      await route.fulfill({
        body: JSON.stringify({
          data: {
            issueMediaUploadUrl: {
              media: { id: mediaId },
              uploadUrl: 'https://upload.example/profile-switcher',
            },
          },
        }),
        contentType: 'application/json',
        status: 200,
      });
      return;
    }
    if (operation?.operationName === 'PostComposerCreatePostMutation') {
      createPostVariables = operation.variables ?? null;
      const input = operation.variables?.input as PostRequestAcknowledgementInput;
      await route.fulfill({
        body: JSON.stringify(
          acknowledgedPostRequest(input, {
            displayName: secondProfile.displayName,
            handle: secondProfile.handle,
            id: secondProfile.id,
          }),
        ),
        contentType: 'application/json',
        status: 200,
      });
      return;
    }
    await route.fallback();
  });
  await page.route('https://upload.example/**', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      rawUploads.push({
        byteLength: request.postDataBuffer()?.byteLength ?? 0,
        contentType: request.headers()['content-type'],
        url: request.url(),
      });
    }
    await route.fulfill({ body: '', status: 204 });
  });

  const composer = await openComposer(page);
  const input = composer.getByRole('textbox', { name: '게시글 본문' });
  await input.fill(body);
  const issueMediaResponse = waitForGraphQLOperation(
    page,
    'PostComposerIssueMediaUploadUrlMutation',
  );
  await pasteComposerImage(input);
  await issueMediaResponse;
  expect(issueMediaProfileId).toBe(firstProfileId);
  await expect(composer.getByLabel('첨부 이미지 1, 업로드 완료')).toBeVisible();

  const edit = composer.getByRole('button', { name: '첨부 이미지 1 편집', exact: true });
  await edit.click();
  await expect(composer.getByTestId('web-composer-media-editor')).toBeVisible();
  await composer.getByRole('textbox', { name: '이미지 설명' }).fill(altText);
  await composer.getByRole('tab', { name: '민감도', exact: true }).click();
  await composer.getByRole('switch', { name: '민감한 이미지' }).check();
  await composer.getByRole('button', { name: '완료', exact: true }).click();

  const profileTrigger = composer.getByRole('button', { name: '작성 프로필', exact: true });
  await profileTrigger.click();
  const profilePicker = page
    .getByRole('dialog', { name: '글쓰기', exact: true })
    .getByLabel('프로필 전환');
  await expect(profilePicker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(profilePicker).toHaveCount(0);
  await expect(profileTrigger).toBeFocused();
  await expect(input).toHaveValue(body);
  await expect(composer.getByLabel('첨부 이미지 1, 업로드 완료')).toBeVisible();

  await profileTrigger.click();
  await expect(profilePicker).toBeVisible();
  await profilePicker
    .getByRole('button', {
      name: `${secondProfile.displayName}, @${secondProfile.handle}`,
      exact: true,
    })
    .click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(body);
  await expect(composer.getByLabel('첨부 이미지 1, 업로드 완료')).toBeVisible();

  await edit.click();
  await expect(composer.getByRole('textbox', { name: '이미지 설명' })).toHaveValue(altText);
  await composer.getByRole('tab', { name: '민감도', exact: true }).click();
  await expect(composer.getByRole('switch', { name: '민감한 이미지' })).toBeChecked();
  await composer.getByRole('button', { name: '완료', exact: true }).click();

  const submitResponsePromise = waitForGraphQLOperation(page, 'PostComposerCreatePostMutation');
  await composer.getByRole('button', { name: '게시', exact: true }).click();
  const submitResponse = await submitResponsePromise;
  const submitBody = (await submitResponse.json()) as {
    data?: { createPost?: { request?: { requestId?: string | null } | null } | null };
    errors?: unknown[];
  };
  expect(submitResponse.ok(), JSON.stringify(submitBody, null, 2)).toBe(true);
  expect(submitBody.errors, JSON.stringify(submitBody, null, 2)).toBeUndefined();
  expect(submitBody.data?.createPost?.request?.requestId).toBe(acknowledgedRequestId);
  expect(rawUploads).toHaveLength(1);
  expect(rawUploads[0]).toMatchObject({
    byteLength: expect.any(Number),
    url: 'https://upload.example/profile-switcher',
  });
  expect(rawUploads[0]!.byteLength).toBeGreaterThan(0);
  expect(rawUploads[0]!.contentType).toMatch(/^image\/(png|webp)$/);
  expect(createPostVariables).toMatchObject({
    input: {
      bodyText: body,
      media: [{ altText, applyAiProhibitFilter: false, mediaId }],
      actorProfileId: secondProfileId,
      sensitiveMedia: true,
    },
  });
});

test('공개 범위 버튼 밖으로 드래그하면 본문 포커스가 유지되고 탭하면 메뉴가 열린다', async ({
  context,
  page,
}) => {
  const viewer = await createE2ESession({
    displayName: 'E2E Touch Composer',
    handle: 'e2e-touch-composer',
  });
  await setE2ESessionCookie(context, viewer.token);
  await page.setViewportSize({ width: 280, height: 720 });
  const composer = await openComposer(page);
  const input = composer.getByRole('textbox', { name: '게시글 본문' });
  const visibilityTrigger = composer.getByRole('button', { name: '공개 범위: 조용한 공개' });
  const visibilityMenu = page.getByRole('listbox', { name: '공개 범위 선택' });

  await input.fill('touch 취소 뒤에도 포커스를 유지하는 본문입니다.');
  await expect(input).toBeFocused();

  const triggerBox = await visibilityTrigger.boundingBox();
  expect(triggerBox).not.toBeNull();
  const session = await context.newCDPSession(page);
  try {
    const x = triggerBox!.x + triggerBox!.width / 2;
    const y = triggerBox!.y + triggerBox!.height / 2;
    const triggerTouch = [{ x, y }];
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: triggerTouch,
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + 180, y: y + 180 }],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });

    await expect(input).toBeFocused();
    await expect(visibilityMenu).toBeHidden();

    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: triggerTouch,
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await expect(visibilityMenu).toBeVisible();
  } finally {
    await session.detach();
  }
});
