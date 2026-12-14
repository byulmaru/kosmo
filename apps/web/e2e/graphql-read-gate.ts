import { expect } from './fixtures';
import type { Page, Request, Route } from '@playwright/test';

const isGraphQLRead = (request: Request) =>
  new URL(request.url()).pathname === '/graphql' &&
  !request.headers()['accept']?.includes('text/event-stream');

// Background Relay reads overwrite shared root fields such as currentSession, so a test that changes
// server state behind an open page must drain them first and hold new requests until it has acted.
export function trackGraphQLReads(page: Page) {
  const inFlight = new Set<Request>();
  const settle = (request: Request) => {
    inFlight.delete(request);
  };

  page.on('request', (request) => {
    if (isGraphQLRead(request)) {
      inFlight.add(request);
    }
  });
  page.on('requestfinished', settle);
  page.on('requestfailed', settle);

  return {
    async drainAndHold() {
      const held = new Set<Request>();
      let release!: () => void;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      const hold = async (route: Route) => {
        held.add(route.request());
        await released;
        await route.fallback();
      };

      await page.route('**/graphql', hold);
      await expect.poll(() => [...inFlight].filter((request) => !held.has(request)).length).toBe(0);

      return async () => {
        release();
        await page.unroute('**/graphql', hold);
      };
    },
  };
}
