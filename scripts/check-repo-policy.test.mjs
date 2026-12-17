import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  checkDockerBuildHasNoSentryCalls,
  checkForbiddenTokens,
  checkProductionReleaseTrigger,
  checkSentryReleaseCommitLink,
  checkSentryReleaseValues,
  checkSentryTokenBoundary,
  checkServerWorkdir,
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

test('accepts only full commit SHA expressions as the Sentry release', () => {
  const workflow = (release) =>
    fixture({
      '.github/workflows/build.yml': `name: Build
on: push
env:
  SENTRY_RELEASE: \${{ github.sha }}
jobs:
  image:
    runs-on: ubuntu-latest
    env:
      EXPO_PUBLIC_SENTRY_RELEASE: \${{ inputs.source_sha }}
    steps:
      - uses: docker/build-push-action@v7
        with:
          build-args: |
            SENTRY_ORG=byulmaru
            SENTRY_RELEASE=${release}
`,
    });
  assert.deepEqual(checkSentryReleaseValues(workflow('${{ env.SENTRY_RELEASE }}')), []);

  const errors = checkSentryReleaseValues(workflow('${{ github.ref_name }}'));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /SENTRY_RELEASE must be one of/);
  assert.match(errors[0], /jobs\.image\.steps\[0\]\.with\.build-args/);
});

test('requires a workflow that sets SENTRY_RELEASE to trigger the commit linker', () => {
  const files = (linked) => ({
    '.github/workflows/sentry-release-commits.yml': `name: Sentry Release Commits
on:
  workflow_run:
    workflows: [${linked}]
    types: [completed]
jobs: {}
`,
    '.github/workflows/build.yml': `name: Build
on: push
jobs:
  image:
    runs-on: ubuntu-latest
    env:
      SENTRY_RELEASE: \${{ github.sha }}
    steps:
      - run: echo build
`,
    '.github/workflows/export.yml': `name: Export
on:
  workflow_call:
jobs:
  export:
    runs-on: ubuntu-latest
    steps:
      - env:
          SENTRY_RELEASE: \${{ inputs.source_sha }}
        run: echo export
`,
    '.github/workflows/e2e.yml': `name: E2E
on: pull_request
env:
  EXPO_PUBLIC_SENTRY_RELEASE: \${{ github.sha }}
jobs: {}
`,
  });
  assert.deepEqual(checkSentryReleaseCommitLink(fixture(files('Build'))), []);

  const errors = checkSentryReleaseCommitLink(fixture(files('Other')));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^\.github\/workflows\/build\.yml: workflow "Build" sets SENTRY_RELEASE/);
});

test('rejects Sentry calls in the Docker Build workflow that deploys gate on', () => {
  const dockerBuild = (step) =>
    fixture({
      '.github/workflows/docker-build.yml': `name: Docker Build
on: push
jobs:
  docker_build:
    runs-on: ubuntu-latest
    steps:
${step}
`,
    });
  assert.deepEqual(
    checkDockerBuildHasNoSentryCalls(dockerBuild('      - uses: docker/build-push-action@v7')),
    [],
  );
  assert.equal(
    checkDockerBuildHasNoSentryCalls(
      dockerBuild('      - run: npx --yes @sentry/cli@3.6.0 releases set-commits "$SHA" --auto'),
    ).length,
    1,
  );
  assert.equal(
    checkDockerBuildHasNoSentryCalls(dockerBuild('      - uses: getsentry/action-release@v3'))
      .length,
    1,
  );
});

test('keeps the server image WORKDIR at /app', () => {
  assert.deepEqual(checkServerWorkdir(fixture({ Dockerfile: 'FROM node:22\nWORKDIR /app\n' })), []);

  const moved = checkServerWorkdir(
    fixture({ Dockerfile: 'FROM node:22\nWORKDIR /app\nFROM node:22\nWORKDIR /srv\n' }),
  );
  assert.equal(moved.length, 1);
  assert.match(moved[0], /^Dockerfile:4: WORKDIR \/srv/);

  assert.equal(checkServerWorkdir(fixture({ Dockerfile: 'FROM node:22\n' })).length, 1);
});
