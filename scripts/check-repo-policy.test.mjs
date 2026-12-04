import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  checkForbiddenTokens,
  checkProductionReleaseTrigger,
  checkSentryTokenBoundary,
} from './check-repo-policy.mjs';

const fixtureRoots = [];

after(() => {
  for (const root of fixtureRoots) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmo-check-docs-'));
  fixtureRoots.push(root);
  for (const [relative, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    fs.writeFileSync(path.join(root, relative), content);
  }
  return root;
}

test('production release accepts only a workflow_dispatch trigger', () => {
  const workflow = (on) => ({
    '.github/workflows/production-release.yml': `name: Release\n${on}\njobs: {}\n`,
  });
  assert.deepEqual(
    checkProductionReleaseTrigger(fixture(workflow('on:\n  workflow_dispatch:'))),
    [],
  );
  assert.deepEqual(checkProductionReleaseTrigger(fixture(workflow('on: workflow_dispatch'))), []);
  assert.equal(
    checkProductionReleaseTrigger(fixture(workflow('on:\n  workflow_dispatch:\n  push:'))).length,
    1,
  );
  assert.equal(checkProductionReleaseTrigger(fixture(workflow('on: [push]'))).length, 1);
});

test('rejects the fingerprint override outside Markdown and OpenSpec', () => {
  const token = ['EXPO', 'UPDATES', 'FINGERPRINT', 'OVERRIDE'].join('_');
  const root = fixture({
    'docs/expo.md': `Do not use ${token}.\n`,
    'openspec/changes/x/design.md': `${token}\n`,
    'openspec/changes/x/notes.txt': `${token}\n`,
    '.github/workflows/ota.yml': 'env:\n  CHANNEL: production\n',
  });
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  assert.deepEqual(checkForbiddenTokens(root), []);

  fs.writeFileSync(path.join(root, '.github/workflows/ota.yml'), `env:\n  ${token}: '1'\n`);
  const errors = checkForbiddenTokens(root);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^\.github\/workflows\/ota\.yml:2:/);
});

test('rejects the Sentry token in top-level or job env', () => {
  const topLevel = fixture({
    '.github/workflows/ci.yml': `name: CI
on: push
env:
  SENTRY_AUTH_TOKEN: \${{ secrets.SENTRY_AUTH_TOKEN }}
jobs: {}
`,
  });
  const topErrors = checkSentryTokenBoundary(topLevel);
  assert.equal(topErrors.length, 1);
  assert.match(
    topErrors[0],
    /^\.github\/workflows\/ci\.yml: SENTRY_AUTH_TOKEN must be passed only to the uploader or build step/,
  );
  assert.match(topErrors[0], /top-level env/);

  const jobLevel = fixture({
    '.github/workflows/ci.yml': `name: CI
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    env:
      SENTRY_AUTH_TOKEN: \${{ secrets.SENTRY_AUTH_TOKEN }}
    steps:
      - run: echo build
`,
  });
  const jobErrors = checkSentryTokenBoundary(jobLevel);
  assert.equal(jobErrors.length, 1);
  assert.match(jobErrors[0], /jobs\.build\.env/);
});

test('allows the Sentry token in step env, reusable workflow secrets and job secrets', () => {
  const root = fixture({
    '.github/workflows/release.yml': `name: Release
on:
  workflow_call:
    secrets:
      SENTRY_AUTH_TOKEN:
        required: true
jobs:
  export:
    uses: ./.github/workflows/export.yml
    secrets:
      SENTRY_AUTH_TOKEN: \${{ secrets.SENTRY_AUTH_TOKEN }}
  upload:
    runs-on: ubuntu-latest
    steps:
      - name: Upload source maps
        env:
          SENTRY_AUTH_TOKEN: \${{ secrets.SENTRY_AUTH_TOKEN }}
        run: pnpm sentry
      - uses: docker/build-push-action@v7
        with:
          build-args: |
            SENTRY_ORG=byulmaru
          secret-envs: |
            sentry_auth_token=SENTRY_AUTH_TOKEN
`,
  });
  assert.deepEqual(checkSentryTokenBoundary(root), []);
});

test('rejects the Sentry token passed as a Docker build-arg', () => {
  const root = fixture({
    '.github/workflows/image.yml': `name: Image
on: push
jobs:
  image:
    runs-on: ubuntu-latest
    steps:
      - uses: docker/build-push-action@v7
        with:
          build-args: |
            SENTRY_AUTH_TOKEN=\${{ secrets.SENTRY_AUTH_TOKEN }}
`,
  });
  const errors = checkSentryTokenBoundary(root);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /build-args/);
});

test('rejects ARG and ENV that carry the Sentry token in any Dockerfile', () => {
  const root = fixture({
    'apps/api/Dockerfile.dev': 'FROM node:22\nARG SENTRY_AUTH_TOKEN\nENV SENTRY_AUTH_TOKEN=abc\n',
  });
  const errors = checkSentryTokenBoundary(root);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /^apps\/api\/Dockerfile\.dev:2: /);
  assert.match(errors[1], /^apps\/api\/Dockerfile\.dev:3: /);
});

test('joins continued Dockerfile lines before checking ARG', () => {
  const root = fixture({
    Dockerfile: 'FROM node:22\nARG \\\n  SENTRY_AUTH_TOKEN\n',
  });
  const errors = checkSentryTokenBoundary(root);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^Dockerfile:2: /);
});

test('allows the Sentry token only through a RUN secret mount', () => {
  const root = fixture({
    Dockerfile:
      'FROM node:22\nRUN --mount=type=secret,id=sentry_auth_token,env=SENTRY_AUTH_TOKEN,required=false \\\n  pnpm build:sentry-artifacts\n',
  });
  assert.deepEqual(checkSentryTokenBoundary(root), []);
});

test('returns no errors when the repository has no workflow directory', () => {
  const root = fixture({ 'README.md': '# Kosmo\n' });
  assert.deepEqual(checkSentryTokenBoundary(root), []);
});
