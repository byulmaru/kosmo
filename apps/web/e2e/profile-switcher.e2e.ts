import {
  createE2EAccountProfile,
  createE2EPost,
  createE2ESession,
  resetE2EDatabase,
  setE2ESessionCookie,
} from './db-fixtures';
import { expect, test } from './fixtures';
import { readGraphQLOperation, toGlobalId } from './graphql';
import type { BrowserContext, Page } from '@playwright/test';

test.beforeEach(async () => {
  await resetE2EDatabase();
});

test('다른 Profile의 Unread badge에서 전환하면 기존 badge와 알림 목록이 새 actor에 수렴한다', async ({
  browser,
  context,
  page,
}) => {
  const recipient = await createE2ESession({
    displayName: 'E2E Picker Recipient A',
    handle: 'e2e-picker-recipient-a',
  });
  const recipientProfileB = await createE2EAccountProfile({
    accountId: recipient.account.id,
    displayName: 'E2E Picker Recipient B',
    handle: 'e2e-picker-recipient-b',
  });
  const follower = await createE2ESession({
    displayName: 'E2E Picker Follower',
    handle: 'e2e-picker-follower',
  });

  await setE2ESessionCookie(context, recipient.token);
  await page.goto('/notifications');
  await selectProfileFromSwitcher(page, recipientProfileB.handle);
  await expect(page.getByText('아직 알림이 없어요')).toBeVisible();

  const followerContext = await browser.newContext();
  const followerPage = await followerContext.newPage();

  try {
    await setE2ESessionCookie(followerContext, follower.token);
    await followerPage.goto(`/@${recipient.profile!.handle}`);
    const followResponse = waitForGraphQLOperation(
      followerPage,
      'FollowButtonFollowProfileMutation',
    );
    await followerPage.getByRole('button', { name: '팔로우' }).click();
    await followResponse;

    await page.reload();
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    const trigger = page.getByRole('button', {
      name: '프로필 목록, 읽지 않은 알림 있음',
    });
    await expect(trigger.getByTestId('profile-switcher-closed-unread')).toBeVisible();
    await trigger.click();

    const list = page.getByLabel('전환할 프로필 목록');
    const unreadOption = list.getByRole('button', {
      name: `${recipient.profile!.displayName}, @${recipient.profile!.handle}, 읽지 않은 알림 있음`,
    });
    const selectedOption = list.getByRole('button', {
      name: `${recipientProfileB.displayName}, @${recipientProfileB.handle}`,
    });

    await expect(unreadOption).toBeVisible();
    await expect(unreadOption.getByTestId('profile-switcher-unread-count')).toHaveText('1');
    await expect(unreadOption).not.toHaveAccessibleName(/1개/);
    await expect(selectedOption).toHaveAttribute('aria-pressed', 'true');
    await expect(selectedOption.getByTestId('profile-switcher-unread-count')).toHaveCount(0);
    await expect(page.getByTestId('profile-switcher-closed-unread')).toHaveCount(0);

    const selectResponse = waitForGraphQLOperation(page, 'ProfileSwitcherSelectProfileMutation');
    await unreadOption.click();
    await selectResponse;
    await expect(page.getByRole('progressbar')).toHaveCount(0);

    await expect(page.getByRole('link', { name: '알림, 읽지 않은 알림 1개' })).toBeVisible();
    await expect(
      page.getByRole('link', {
        name: /E2E Picker Follower님이 팔로우했습니다.*읽지 않은 알림.*프로필로 이동/,
      }),
    ).toBeVisible();
  } finally {
    await followerContext.close();
  }
});

test('selectProfile response identifies the selected profile and recreates the active Relay environment', async ({
  page,
}) => {
  const graphQLRequests = collectGraphQLRequests(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto('/login');
  await page.waitForURL('**/first-profile/handle');
  await expect(page).toHaveURL(/\/first-profile\/handle$/);

  const alphaProfileId = await createProfileFromSwitcher(page, 'alpha');
  await expect(page.getByText('프로필을 만들어 시작하세요')).toBeHidden();
  await expect(page.getByText('홈', { exact: true }).last()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Composer 확장' })).toBeVisible();
  await expect(composerProfileHandle(page, 'alpha')).toBeVisible();
  await expect(sidebarProfileHandle(page, 'alpha')).toBeVisible();

  await createProfileFromSwitcher(page, 'beta');
  await expect(sidebarProfileHandle(page, 'beta')).toBeVisible();
  await expect(composerProfileHandle(page, 'beta')).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);

  graphQLRequests.clear();

  const responseBody = await selectProfileFromSwitcher(page, 'alpha');

  expect(responseBody.data?.selectProfile?.profile?.id).toBe(alphaProfileId);
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page).toHaveURL(/\/home$/);
  await expect(composerProfileHandle(page, 'alpha')).toBeVisible();

  expect(graphQLRequests.operationNames).toContain('ProfileSwitcherSelectProfileMutation');
  expect(graphQLRequests.operationNames).toContain('SessionProviderQuery');
  expect(graphQLRequests.operationNames).toContain('UniversalShellQuery');
});

test('profile route action follows Profile.viewerState after switching', async ({ page }) => {
  const graphQLRequests = collectGraphQLRequests(page);

  await page.goto('/login');
  await page.waitForURL('**/first-profile/handle');

  const gammaProfileId = await createProfileFromSwitcher(page, 'gamma');
  await createProfileFromSwitcher(page, 'delta');
  await expect(sidebarProfileHandle(page, 'delta')).toBeVisible();

  const profileLayoutResponsePromise = waitForGraphQLOperation(page, 'ProfileLayoutQuery');
  await page.goto('/@gamma');
  const profileLayoutResponse = await profileLayoutResponsePromise;
  await profileLayoutResponse.finished();
  await expect(page.getByRole('button', { name: '팔로우' })).toBeVisible();

  graphQLRequests.clear();

  const responseBody = await selectProfileFromSwitcher(page, 'gamma');

  expect(responseBody.data?.selectProfile?.profile?.id).toBe(gammaProfileId);
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '팔로우' })).toBeHidden();
  await expect(page.getByText('@gamma', { exact: true }).last()).toBeVisible();

  expect(graphQLRequests.operationNames).toContain('ProfileSwitcherSelectProfileMutation');
  expect(graphQLRequests.operationNames).toContain('ProfileLayoutQuery');
});

test('home route active profile query refetches after switching profiles', async ({ page }) => {
  test.setTimeout(60_000);
  const graphQLRequests = collectGraphQLRequests(page);
  const betaPostBody = 'beta profile timeline post';

  await page.goto('/login');
  await page.waitForURL('**/first-profile/handle');

  const alphaHomeProfileId = await createProfileFromSwitcher(page, 'alphahome');
  await createProfileFromSwitcher(page, 'betahome');
  await expect(sidebarProfileHandle(page, 'betahome')).toBeVisible();

  await createPost(page, betaPostBody);
  await page.goto('/home');
  await expect(page.getByText(betaPostBody)).toBeVisible();
  graphQLRequests.clear();

  const homeQueryResponse = page.waitForResponse((response) => {
    if (!isGraphQLResponse(response.url())) {
      return false;
    }

    const requestBody = JSON.parse(response.request().postData() ?? '{}') as {
      extensions?: { selectedProfileId?: string | null } | null;
      operationName?: string | null;
    };
    return (
      requestBody.operationName === 'HomePageQuery' &&
      requestBody.extensions?.selectedProfileId === alphaHomeProfileId
    );
  });

  const responseBody = await selectProfileFromSwitcher(page, 'alphahome');

  expect(responseBody.data?.selectProfile?.profile?.id).toBe(alphaHomeProfileId);
  const homeQueryBody = (await (await homeQueryResponse).json()) as {
    data?: {
      currentSession?: { selectedProfile?: { id?: string | null } | null } | null;
      homeTimeline?: { edges?: unknown[] | null } | null;
    };
  };
  expect(homeQueryBody.data?.currentSession?.selectedProfile?.id).toBe(alphaHomeProfileId);
  expect(homeQueryBody.data?.homeTimeline?.edges).toEqual([]);

  await expect(sidebarProfileHandle(page, 'alphahome')).toBeVisible();
  await expect(page.getByText(betaPostBody)).toBeHidden();

  expect(graphQLRequests.operationNames).toContain('ProfileSwitcherSelectProfileMutation');
  expect(graphQLRequests.operationNames).toContain('HomePageQuery');
});

test('Profile 전환 후 Local query가 새 selected Profile 응답에 수렴한다', async ({
  context,
  page,
}) => {
  const session = await createE2ESession({
    displayName: 'E2E Local Actor A',
    handle: 'e2e-local-actor-a',
  });
  const secondProfile = await createE2EAccountProfile({
    accountId: session.account.id,
    displayName: 'E2E Local Actor B',
    handle: 'e2e-local-actor-b',
  });
  const firstBody = 'E2E local actor A body';
  const secondBody = 'E2E local actor B body';
  const firstPost = await createE2EPost({
    body: firstBody,
    profileId: session.profile!.id,
  });

  await setE2ESessionCookie(context, session.token);
  const firstLocalResponsePromise = waitForGraphQLOperation(page, 'LocalPageQuery');
  await page.goto('/local');
  const firstLocalResponse = await firstLocalResponsePromise;
  const firstLocalBody = (await firstLocalResponse.json()) as {
    data?: {
      localTimeline?: {
        edges?: Array<{
          cursor?: string | null;
          node?: { id?: string | null } | null;
        } | null> | null;
      } | null;
    };
    errors?: unknown[];
  };

  expect(firstLocalResponse.ok(), JSON.stringify(firstLocalBody, null, 2)).toBe(true);
  expect(firstLocalBody.errors, JSON.stringify(firstLocalBody, null, 2)).toBeUndefined();
  expect(firstLocalBody.data?.localTimeline?.edges).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        cursor: expect.any(String),
        node: expect.objectContaining({ id: toGlobalId('Post', firstPost.id) }),
      }),
    ]),
  );
  await expect(page.getByText(firstBody, { exact: true })).toBeVisible();

  const secondPost = await createE2EPost({ body: secondBody, profileId: secondProfile.id });
  const secondLocalResponsePromise = waitForGraphQLOperation(page, 'LocalPageQuery');
  const selectedProfileResponse = await selectProfileFromSwitcher(page, secondProfile.handle);
  const secondLocalResponse = await secondLocalResponsePromise;
  const secondLocalBody = (await secondLocalResponse.json()) as {
    data?: {
      currentSession?: { selectedProfile?: { id?: string | null } | null } | null;
      localTimeline?: {
        edges?: Array<{
          cursor?: string | null;
          node?: { id?: string | null } | null;
        } | null> | null;
      } | null;
    };
    errors?: unknown[];
  };

  expect(selectedProfileResponse.data?.selectProfile?.profile?.id).toBe(
    toGlobalId('Profile', secondProfile.id),
  );
  expect(secondLocalResponse.ok(), JSON.stringify(secondLocalBody, null, 2)).toBe(true);
  expect(secondLocalBody.errors, JSON.stringify(secondLocalBody, null, 2)).toBeUndefined();
  expect(secondLocalBody.data?.currentSession?.selectedProfile?.id).toBe(
    toGlobalId('Profile', secondProfile.id),
  );
  expect(secondLocalBody.data?.localTimeline?.edges).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        cursor: expect.any(String),
        node: expect.objectContaining({ id: toGlobalId('Post', secondPost.id) }),
      }),
    ]),
  );
  await expect(page.getByText(secondBody, { exact: true })).toBeVisible();
});

// 모바일에서는 프로필 전환기와 주요 메뉴가 drawer 안에 있으므로 먼저 drawer를 연다.
async function runDelayedShellProfileSwitch(
  page: Page,
  context: BrowserContext,
  viewport: 'desktop' | 'mobile',
) {
  await page.setViewportSize(
    viewport === 'mobile' ? { height: 844, width: 390 } : { height: 900, width: 1440 },
  );
  const actorA = await createE2ESession({
    displayName: 'E2E Shell Actor A',
    handle: 'e2e-shell-actor-a',
  });
  const actorB = await createE2EAccountProfile({
    accountId: actorA.account.id,
    displayName: 'E2E Shell Actor B',
    handle: 'e2e-shell-actor-b',
  });
  const actorAHandle = actorA.profile!.handle;
  const actorADisplayName = actorA.profile!.displayName;

  await setE2ESessionCookie(context, actorA.token);
  await page.goto('/local');
  await expect(page).toHaveURL(/\/local$/);
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  if (viewport === 'mobile') {
    await page.getByRole('button', { name: '메뉴 열기' }).click();
  }
  await expect(sidebarProfileHandle(page, actorAHandle)).toBeVisible();

  // 전환 mutation 이후 새 actor가 보내는 UniversalShellQuery만 보류한다.
  // 전환 직전에 열린 query는 없으므로 보류 대상은 새 actor의 shell 응답이다.
  const shellGate = createGate();
  const heldShellRequests: string[] = [];
  let holdShellQueries = false;
  await page.route('**/graphql', async (route) => {
    const operation = readGraphQLOperation(route.request().postData());
    if (!holdShellQueries || operation?.operationName !== 'UniversalShellQuery') {
      await route.fallback();
      return;
    }

    heldShellRequests.push(route.request().url());
    await shellGate.promise;
    await route.fallback();
  });

  try {
    holdShellQueries = true;
    const selectionBody = await selectProfileFromSwitcher(page, actorB.handle);
    expect(selectionBody.data?.selectProfile?.profile?.id).toBe(toGlobalId('Profile', actorB.id));
    await expect.poll(() => heldShellRequests.length).toBeGreaterThan(0);

    // (1) shell 응답이 보류된 동안에도 주요 탐색이 계속 보인다.
    await expect(page.getByRole('navigation', { name: '주요 메뉴' })).toBeVisible();

    // (2) 이전 Profile의 핸들과 표시 이름이 활성 프로필 영역과 주요 메뉴에 없다.
    // 본문 전체는 보지 않는다. A가 Local feed에 쓴 글에는 A의 이름과 핸들이 정상적으로 나온다.
    const activeProfileArea = page.getByLabel('활성 프로필', { exact: true });
    const mainNavigation = page.getByRole('navigation', { name: '주요 메뉴' });
    await expect(sidebarProfileHandle(page, actorAHandle)).toHaveCount(0);
    await expect(activeProfileArea.getByText(`@${actorAHandle}`, { exact: true })).toHaveCount(0);
    await expect(activeProfileArea.getByText(actorADisplayName, { exact: true })).toHaveCount(0);
    await expect(mainNavigation.getByText(`@${actorAHandle}`, { exact: true })).toHaveCount(0);
    await expect(mainNavigation.getByText(actorADisplayName, { exact: true })).toHaveCount(0);

    // (3) 응답을 풀면 전환 전 주소가 유지되고 새 Profile로 수렴한다.
    shellGate.open();
    await expect(sidebarProfileHandle(page, actorB.handle)).toBeVisible();
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await expect(page).toHaveURL(/\/local$/);
    await expect(mainNavigation).toBeVisible();
    await expect(activeProfileArea.getByText(`@${actorAHandle}`, { exact: true })).toHaveCount(0);
  } finally {
    shellGate.open();
    await page.unroute('**/graphql');
  }
}

test('Profile 전환 중 지연된 shell query 동안 탐색을 유지하고 이전 Profile을 보이지 않으며 응답 후 전환 전 주소로 수렴한다', async ({
  context,
  page,
}) => {
  await runDelayedShellProfileSwitch(page, context, 'desktop');
});

test('모바일 viewport에서도 Profile 전환 중 지연된 shell query 동안 drawer 탐색을 유지하고 이전 Profile을 보이지 않는다', async ({
  context,
  page,
}) => {
  await runDelayedShellProfileSwitch(page, context, 'mobile');
});

test('Home no-data 오류는 actor revision 변경으로 새 actor query와 timeline을 복구한다', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const betaPostBody = 'actor revision recovery timeline post';
  await page.goto('/login');
  await page.waitForURL('**/first-profile/handle');

  const alphaProfileId = await createProfileFromSwitcher(page, 'revisionalpha');
  const betaProfileId = await createProfileFromSwitcher(page, 'revisionbeta');
  await createPost(page, betaPostBody);
  await page.goto('/home');
  await expect(page.getByText(betaPostBody)).toBeVisible();

  const alphaSelectionResponse = await selectProfileFromSwitcher(page, 'revisionalpha');
  const selectedAlphaProfileId = alphaSelectionResponse.data?.selectProfile?.profile?.id;
  expect(selectedAlphaProfileId).toBe(alphaProfileId);
  const alphaHomeQueryResponse = waitForGraphQLOperation(page, 'HomePageQuery');
  await page.goto('/home');
  const alphaHomeQueryBody = (await (await alphaHomeQueryResponse).json()) as {
    data?: { currentSession?: { selectedProfile?: { id?: string | null } | null } | null };
  };
  expect(alphaHomeQueryBody.data?.currentSession?.selectedProfile?.id).toBe(selectedAlphaProfileId);
  await expect(page.getByRole('progressbar')).toHaveCount(0);

  let failHomeQueries = true;
  await page.route('**/graphql', async (route) => {
    const operation = readGraphQLOperation(route.request().postData());
    if (operation?.operationName !== 'HomePageQuery') {
      await route.fallback();
      return;
    }

    if (failHomeQueries) {
      await route.abort('failed');
      return;
    }
    await route.fallback();
  });

  try {
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('홈을 불러오지 못했어요');

    const betaHomeQueryResponse = page.waitForResponse((response) => {
      if (!isGraphQLResponse(response.url())) {
        return false;
      }
      const requestBody = JSON.parse(response.request().postData() ?? '{}') as {
        extensions?: { selectedProfileId?: string | null } | null;
        operationName?: string | null;
      };
      return (
        requestBody.operationName === 'HomePageQuery' &&
        requestBody.extensions?.selectedProfileId === betaProfileId
      );
    });
    failHomeQueries = false;
    const selectProfileResponse = await selectProfileFromSwitcher(page, 'revisionbeta');
    const selectedProfileId = selectProfileResponse.data?.selectProfile?.profile?.id;
    expect(selectedProfileId).toBe(betaProfileId);

    const betaHomeQueryResponseBody = (await (await betaHomeQueryResponse).json()) as {
      data?: { currentSession?: { selectedProfile?: { id?: string | null } | null } | null };
      errors?: unknown[];
    };
    expect(
      betaHomeQueryResponseBody.errors,
      JSON.stringify(betaHomeQueryResponseBody, null, 2),
    ).toBeUndefined();
    expect(betaHomeQueryResponseBody.data?.currentSession?.selectedProfile?.id).toBe(
      selectedProfileId,
    );
    await expect(page.getByText(betaPostBody)).toBeVisible();
  } finally {
    await page.unroute('**/graphql');
  }
});

test('home onboarding stays hidden while the home active profile query errors', async ({
  page,
}) => {
  const graphQLRequests = collectGraphQLRequests(page);

  await page.goto('/login');
  await page.waitForURL('**/first-profile/handle');

  await createProfileFromSwitcher(page, 'errorhome');
  await expect(sidebarProfileHandle(page, 'errorhome')).toBeVisible();
  await expect(composerProfileHandle(page, 'errorhome')).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  graphQLRequests.clear();

  await failGraphQLOperation(page, 'HomePageQuery');
  await page.reload();

  await expect(page.getByText('사용할 프로필을 선택해주세요')).toBeHidden();
  await expect(page.getByText('프로필을 만들어 시작하세요')).toBeHidden();
  await expect(page.getByRole('alert')).toContainText('홈을 불러오지 못했어요');
  await expect(page.getByText('잠시 후 다시 시도해주세요.')).toBeVisible();
  expect(graphQLRequests.operationNames).toContain('HomePageQuery');
});

function collectGraphQLRequests(page: Page) {
  const operationNames: string[] = [];

  page.on('request', (request) => {
    if (request.method() !== 'POST' || !isGraphQLResponse(request.url())) {
      return;
    }

    const operation = readGraphQLOperation(request.postData());
    if (operation?.operationName) {
      operationNames.push(operation.operationName);
    }
  });

  return {
    operationNames,
    clear: () => {
      operationNames.length = 0;
    },
  };
}

async function createProfileFromSwitcher(page: Page, handle: string) {
  if (new URL(page.url()).pathname === '/first-profile/handle') {
    await page.getByRole('textbox', { name: '핸들', exact: true }).fill(handle);
    const created = waitForGraphQLOperation(page, 'FirstProfileOnboardingCreateMutation');
    await page.getByRole('button', { name: '바로 시작' }).click();
    const body = (await (await created).json()) as {
      data?: { createProfile?: { profile?: { id?: string } } };
      errors?: unknown[];
    };
    expect(body.errors).toBeUndefined();
    const id = body.data?.createProfile?.profile?.id;
    expect(id).toEqual(expect.any(String));
    await expect(page).toHaveURL(/\/home$/);
    await expect(sidebarProfileHandle(page, handle)).toBeVisible();
    return id as string;
  }
  let createProfilePostData: string | null = null;
  const createProfileResponse = page.waitForResponse(async (response) => {
    if (!isGraphQLResponse(response.url())) {
      return false;
    }

    createProfilePostData = response.request().postData();
    const operation = readGraphQLOperation(createProfilePostData);

    return operation?.operationName === 'ProfileSwitcherCreateProfileMutation';
  });

  await openProfileSwitcher(page);
  await page.getByRole('button', { name: '새 프로필 추가' }).click();
  const creationForm = page.getByRole('form', { name: '새 프로필 만들기' });

  await creationForm.getByPlaceholder('새 프로필 핸들').fill(handle);
  await creationForm.getByRole('button', { name: '만들기', exact: true }).click();

  const responseBody = (await (await createProfileResponse).json()) as {
    data?: {
      createProfile?: {
        account?: {
          profiles?: Array<{ id?: string | null; handle?: string | null } | null> | null;
        } | null;
      } | null;
    };
    errors?: Array<{
      extensions?: Record<string, unknown> | null;
      message?: string | null;
      path?: Array<string | number> | null;
    }> | null;
  };

  expect(
    responseBody.errors,
    JSON.stringify({ errors: responseBody.errors, request: createProfilePostData }, null, 2),
  ).toBeUndefined();
  const createdProfile = responseBody.data?.createProfile?.account?.profiles?.find(
    (profile) => profile?.handle === handle,
  );
  expect(createdProfile?.handle).toBe(handle);
  expect(createdProfile?.id).toEqual(expect.any(String));
  await expect(sidebarProfileHandle(page, handle)).toBeVisible();

  return createdProfile?.id as string;
}

async function openProfileSwitcher(page: Page) {
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await page.getByRole('button', { name: '프로필 목록' }).first().click();
  await expect(page.getByLabel('프로필 전환')).toBeVisible();
}

async function selectProfileFromSwitcher(page: Page, handle: string) {
  const selectProfileResponse = waitForGraphQLOperation(
    page,
    'ProfileSwitcherSelectProfileMutation',
  );

  await openProfileSwitcher(page);
  await page
    .getByLabel('전환할 프로필 목록')
    .getByRole('button')
    .filter({ hasText: `@${handle}` })
    .click();

  const responseBody = (await (await selectProfileResponse).json()) as {
    data?: {
      selectProfile?: {
        profile?: {
          id?: string | null;
        } | null;
      } | null;
    };
  };
  return responseBody;
}

async function createPost(page: Page, body: string) {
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

  await composer.getByRole('textbox', { name: '게시글 본문' }).fill(body);
  const submitResponsePromise = waitForGraphQLOperation(page, 'PostComposerCreatePostMutation');
  await composer.getByRole('button', { name: '게시', exact: true }).click();
  const submitResponse = await submitResponsePromise;
  const responseBody = (await submitResponse.json()) as {
    data?: { createPost?: { post?: { id?: string | null } | null } | null };
    errors?: unknown[];
  };
  const operation = readGraphQLOperation(submitResponse.request().postData());
  const createdPostId = responseBody.data?.createPost?.post?.id;

  expect(submitResponse.ok(), JSON.stringify(responseBody, null, 2)).toBe(true);
  expect(responseBody.errors, JSON.stringify(responseBody, null, 2)).toBeUndefined();
  expect(createdPostId).toEqual(expect.any(String));
  expect(operation?.variables?.input).not.toHaveProperty('requestId');
  expect(operation?.variables).toMatchObject({
    input: { bodyText: body },
  });
}

async function failGraphQLOperation(page: Page, operationName: string) {
  await page.route('**/graphql', async (route) => {
    const operation = readGraphQLOperation(route.request().postData());

    if (operation?.operationName !== operationName) {
      await route.fallback();
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ errors: [{ message: `${operationName} failed for test` }] }),
    });
  });
}

function createGate() {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

function composerProfileHandle(page: Page, handle: string) {
  return page
    .getByRole('form', { name: `게시글 작성 (@${handle})`, exact: true })
    .getByText(`@${handle}`);
}

function sidebarProfileHandle(page: Page, handle: string) {
  return page
    .getByRole('group', { name: '활성 프로필', exact: true })
    .getByText(`@${handle}`, { exact: true });
}

function waitForGraphQLOperation(page: Page, operationName: string) {
  return page.waitForResponse(async (response) => {
    if (!isGraphQLResponse(response.url())) {
      return false;
    }

    const operation = readGraphQLOperation(response.request().postData());

    return operation?.operationName === operationName;
  });
}

function isGraphQLResponse(url: string) {
  return new URL(url).pathname === '/graphql';
}
