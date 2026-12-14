import { readFileSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const host = '127.0.0.1';
const portOffset = Number(process.env.KOSMO_TEST_PORT_OFFSET ?? 0);
const webPort = 4173 + portOffset;
const apiPort = 3001 + portOffset;
const oidcPort = 4300 + portOffset;
const temporalPort = 4401 + portOffset;
const temporalHealthPort = 4402 + portOffset;
const workerPort = 4403 + portOffset;

if (!Number.isInteger(portOffset) || portOffset < 0 || portOffset > 60_000) {
  throw new Error('KOSMO_TEST_PORT_OFFSET must be an integer from 0 to 60000.');
}

const defaultDatabaseUrl = 'postgres://kosmo:kosmo@localhost:54329/kosmo_test';
const databaseUrl =
  process.env.DATABASE_URL ??
  readEnvFileValue(new URL('../../.env.test', import.meta.url), 'DATABASE_URL') ??
  defaultDatabaseUrl;
const apiOrigin = `http://${host}:${apiPort}`;
const webOrigin = `http://${host}:${webPort}`;
const oidcOrigin = `http://${host}:${oidcPort}`;
const oidcClientId = process.env.PUBLIC_OIDC_CLIENT_ID ?? 'kosmo-e2e-client';
const oidcClientSecret = process.env.OIDC_CLIENT_SECRET ?? 'kosmo-e2e-secret';
const browserChannel = process.env.PLAYWRIGHT_BROWSER_CHANNEL;
const browserUserAgent =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

process.env.DATABASE_URL = databaseUrl;
process.env.INTERNAL_API_ORIGIN = apiOrigin;
process.env.PUBLIC_OIDC_CLIENT_ID = oidcClientId;
process.env.PUBLIC_OIDC_ISSUER = oidcOrigin;
process.env.PUBLIC_ORIGIN = webOrigin;
process.env.TEMPORAL_ADDRESS = `${host}:${temporalPort}`;
process.env.TEMPORAL_NAMESPACE = 'test';

function readEnvFileValue(path: URL, key: string) {
  try {
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();

      if (!trimmed || trimmed.startsWith('#')) {
        continue;
      }

      const separator = trimmed.indexOf('=');

      if (separator === -1 || trimmed.slice(0, separator) !== key) {
        continue;
      }

      return trimmed.slice(separator + 1);
    }
  } catch {
    return undefined;
  }

  return undefined;
}

export default defineConfig({
  globalSetup: './e2e/global-setup.ts',
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  // E2E specs reset a shared Postgres database, so files must not run in parallel.
  workers: 1,
  use: {
    baseURL: webOrigin,
    ...(browserChannel ? { channel: browserChannel } : {}),
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    // E2E의 한국어 단언이 러너의 기본 locale(en-US)에 흔들리지 않게 고정한다.
    locale: 'ko-KR',
    userAgent: browserUserAgent,
  },
  webServer: [
    {
      command: 'node e2e/oidc-mock.mjs',
      env: {
        OIDC_CLIENT_SECRET: oidcClientSecret,
        OIDC_MOCK_PORT: String(oidcPort),
        PUBLIC_OIDC_CLIENT_ID: oidcClientId,
        PUBLIC_OIDC_ISSUER: oidcOrigin,
      },
      reuseExistingServer: false,
      timeout: 30_000,
      url: `${oidcOrigin}/health`,
    },
    {
      command: 'pnpm --dir ../worker exec node --import tsx src/temporal-test-server.ts',
      // Let pnpm forward shutdown to its child process before Playwright force-kills it.
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      env: {
        HOST: host,
        PORT: String(temporalHealthPort),
        TEMPORAL_NAMESPACE: 'test',
        TEMPORAL_PORT: String(temporalPort),
      },
      reuseExistingServer: false,
      timeout: 120_000,
      url: `http://${host}:${temporalHealthPort}/health`,
    },
    {
      command: 'pnpm --dir ../worker start',
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      env: {
        DATABASE_URL: databaseUrl,
        FEDIFY_QUEUE_DATABASE_URL: databaseUrl,
        HOST: host,
        NODE_ENV: 'production',
        PORT: String(workerPort),
        PUBLIC_ORIGIN: webOrigin,
        TEMPORAL_ADDRESS: `${host}:${temporalPort}`,
        TEMPORAL_NAMESPACE: 'test',
      },
      reuseExistingServer: false,
      timeout: 60_000,
      url: `http://${host}:${workerPort}/ready`,
    },
    {
      command:
        'pnpm --dir ../api db:bootstrap-local-instance && pnpm --dir ../api exec node --import tsx src/index.ts',
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      env: {
        DATABASE_URL: databaseUrl,
        NODE_ENV: 'production',
        PORT: String(apiPort),
        OIDC_CLIENT_SECRET: oidcClientSecret,
        PUBLIC_OIDC_CLIENT_ID: oidcClientId,
        PUBLIC_OIDC_ISSUER: oidcOrigin,
        PUBLIC_ORIGIN: webOrigin,
        TEMPORAL_ADDRESS: `${host}:${temporalPort}`,
        TEMPORAL_NAMESPACE: 'test',
      },
      reuseExistingServer: false,
      timeout: 60_000,
      url: `${apiOrigin}/health`,
    },
    {
      command: 'pnpm --dir ../app build && node --import tsx src/server/index.ts',
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
      env: {
        DATABASE_URL: databaseUrl,
        ENVIRONMENT: 'dev',
        EXPO_PUBLIC_SENTRY_RELEASE: 'kosmo-e2e',
        EXPO_WEB_ROOT: '../app/dist',
        OIDC_CLIENT_SECRET: oidcClientSecret,
        PORT: String(webPort),
        INTERNAL_API_ORIGIN: apiOrigin,
        PUBLIC_ORIGIN: webOrigin,
        PUBLIC_OIDC_CLIENT_ID: oidcClientId,
        PUBLIC_OIDC_ISSUER: oidcOrigin,
        TEMPORAL_ADDRESS: `${host}:${temporalPort}`,
        TEMPORAL_NAMESPACE: 'test',
      },
      reuseExistingServer: false,
      timeout: 120_000,
      url: `${webOrigin}/health`,
    },
  ],
});
