import { expect } from './fixtures';
import { isGraphQLOperation } from './graphql';
import type { Page, Route } from '@playwright/test';

// Home queues an automatic HomePageQuery whenever HomeTimelineSubscription connects, so tests that
// gate or count Home refreshes must let that background read finish before they start measuring.
export async function installHomeRevalidationReadiness(page: Page) {
  let subscriptionReady = false;
  let homeQueriesInFlight = 0;
  let settledReadsAfterSubscription = 0;

  const handler = async (route: Route) => {
    const request = route.request();
    const operation = request.postData();

    if (
      request.headers()['accept']?.includes('text/event-stream') &&
      isGraphQLOperation(operation, 'HomeTimelineSubscription')
    ) {
      subscriptionReady = true;
      await route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        body: 'event: complete\ndata: \n\n',
      });
      return;
    }

    if (!isGraphQLOperation(operation, 'HomePageQuery')) {
      await route.fallback();
      return;
    }

    const startedAfterSubscription = subscriptionReady;
    homeQueriesInFlight += 1;
    try {
      const response = await route.fetch();
      await route.fulfill({ response });
      if (startedAfterSubscription) {
        settledReadsAfterSubscription += 1;
      }
    } finally {
      homeQueriesInFlight -= 1;
    }
  };

  await page.route('**/graphql', handler);

  return {
    async waitForSettled() {
      await expect
        .poll(
          () =>
            subscriptionReady && settledReadsAfterSubscription > 0 && homeQueriesInFlight === 0,
        )
        .toBe(true);
    },
    async dispose() {
      await page.unroute('**/graphql', handler);
    },
  };
}
