import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkSourceMapFiles, sourceMapErrors } from './check-sentry-source-maps.mjs';

const mappedSources = [
  '/apps/app/src/app/_layout.tsx',
  '/packages/core/enums.ts',
  '/node_modules/.pnpm/react@19.0.0/node_modules/react/index.js',
  '\0polyfill:external-require',
];

test('accepts flat and indexed maps with workspace-root-relative sources', () => {
  const map = { sources: mappedSources, sourcesContent: mappedSources.map(() => '') };
  assert.deepEqual(sourceMapErrors(map), []);
  assert.deepEqual(sourceMapErrors({ sections: [{ offset: { line: 0, column: 0 }, map }] }), []);
});

test('rejects sources that keep the build machine path', () => {
  const errors = sourceMapErrors({
    sections: [
      {
        map: {
          sources: ['/apps/app/index.ts', '/home/runner/work/kosmo/kosmo/apps/app/index.ts'],
          sourcesContent: ['', ''],
        },
      },
    ],
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /home\/runner\/work\/kosmo\/kosmo\/apps\/app\/index\.ts/);
});

test('accepts only the known synthetic virtual sources', () => {
  const accepted = ['__prelude__', '__debugid__', '__sentryReleaseConstants__'];
  assert.deepEqual(
    sourceMapErrors({ sources: accepted, sourcesContent: accepted.map(() => '') }),
    [],
  );
  const rejected = ['/Users/dev/kosmo/apps/app/index.ts', '__unknown__'];
  const errors = sourceMapErrors({ sources: rejected, sourcesContent: ['', ''] });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Users\/dev\/kosmo/);
  assert.match(errors[0], /__unknown__/);
});

test('reports non-string sources instead of throwing', () => {
  const errors = sourceMapErrors({ sources: [null, 123], sourcesContent: ['', ''] });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /null, 123/);
});

test('rejects maps without sourcesContent', () => {
  assert.deepEqual(sourceMapErrors({ sources: ['/apps/app/index.ts'] }), [
    'missing sourcesContent',
  ]);
  assert.deepEqual(sourceMapErrors({ sections: [] }), ['missing sourcesContent']);
});

test('prefixes each error with the map file', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmo-source-maps-'));
  try {
    const file = path.join(directory, 'index.js.map');
    fs.writeFileSync(
      file,
      JSON.stringify({ sources: ['apps/app/index.ts'], sourcesContent: [''] }),
    );
    const errors = await checkSourceMapFiles([file]);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].startsWith(`${file}: sources outside`));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
