import { describe, expect, it } from 'vitest';
import config from './playwright.config';

type WebServerEntry = {
  command?: string;
  gracefulShutdown?: { signal?: string; timeout?: number } | null;
};

// pnpm 11 forwards the stop signal to its child and waits for it; the default SIGKILL would leave
// the Playwright-launched server running and stall teardown.
function pnpmWebServersMissingGracefulShutdown(webServers: readonly WebServerEntry[]) {
  return webServers
    .filter(
      (server) =>
        server.command?.includes('pnpm') &&
        !(
          server.gracefulShutdown?.signal === 'SIGTERM' && server.gracefulShutdown.timeout === 5000
        ),
    )
    .map((server) => server.command);
}

function webServersOf(webServer: WebServerEntry | WebServerEntry[] | undefined) {
  if (!webServer) {
    return [];
  }
  return Array.isArray(webServer) ? webServer : [webServer];
}

describe('playwright webServer shutdown', () => {
  it('gives every pnpm-launched web server a SIGTERM graceful shutdown', () => {
    const webServers = webServersOf(config.webServer);

    expect(webServers.filter((server) => server.command?.includes('pnpm')).length).toBeGreaterThan(
      0,
    );
    expect(pnpmWebServersMissingGracefulShutdown(webServers)).toEqual([]);
  });

  it('reports pnpm web servers without the graceful shutdown on a fake config', () => {
    const fakeWebServers: WebServerEntry[] = [
      { command: 'node e2e/oidc-mock.mjs' },
      { command: 'pnpm --dir ../worker start' },
      {
        command: 'pnpm --dir ../api exec node --import tsx src/index.ts',
        gracefulShutdown: { signal: 'SIGKILL', timeout: 5000 },
      },
      {
        command: 'pnpm --dir ../app build && node --import tsx src/server/index.ts',
        gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      },
    ];

    expect(pnpmWebServersMissingGracefulShutdown(fakeWebServers)).toEqual([
      'pnpm --dir ../worker start',
      'pnpm --dir ../api exec node --import tsx src/index.ts',
    ]);
  });
});
