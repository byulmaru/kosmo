import {
  addE2EPostRevision,
  createE2EPost,
  createE2ESession,
  resetE2EDatabase,
  setE2ESessionCookie,
} from './db-fixtures';
import { expect, test } from './fixtures';
import { toGlobalId } from './graphql';

test.beforeEach(async () => {
  await resetE2EDatabase();
});

test('수정 이력 화면은 최신 revision부터 보여주고 내용 경고를 항목별로 연다', async ({
  context,
  page,
}) => {
  await page.setViewportSize({ height: 844, width: 390 });
  const viewer = await createE2ESession({ handle: 'e2e-post-history-viewer' });
  const originalBody = 'E2E history original body';
  const revisedBody = 'E2E history revised body';
  const revisionWarning = 'E2E history revision warning';
  const post = await createE2EPost({
    body: originalBody,
    createdAt: '2026-12-30T00:00:00Z',
    profileId: viewer.profile!.id,
  });
  await addE2EPostRevision({
    body: revisedBody,
    contentWarning: revisionWarning,
    createdAt: '2026-12-31T00:00:00Z',
    postId: post.id,
  });
  const detailPath = `/@${viewer.profile!.handle}/${toGlobalId('Post', post.id)}`;
  await setE2ESessionCookie(context, viewer.token);
  await page.goto(detailPath);

  await page.getByRole('link', { name: /^마지막 수정/ }).click();
  await expect(page).toHaveURL(new RegExp(`${detailPath}/history$`));
  await expect(page.getByRole('heading', { name: '수정 이력', exact: true })).toHaveCount(1);

  const warningButton = page.getByRole('button', {
    name: `${revisionWarning}, 본문, 보기`,
    exact: true,
  });
  await expect(warningButton).toBeVisible();
  await expect(page.getByText(revisedBody, { exact: true })).toHaveCount(0);

  await expect(page.getByText(originalBody, { exact: true })).toBeVisible();
  await expect(page.getByText('최초 작성', { exact: true })).toBeVisible();

  await warningButton.click();
  await expect(page.getByText(revisedBody, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '뒤로 가기' }).click();
  await expect(page).toHaveURL(detailPath);
});
