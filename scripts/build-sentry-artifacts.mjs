import { spawnSync } from 'node:child_process';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const workspaceRoot = process.cwd();
const sentryCli = path.join(workspaceRoot, 'node_modules/.bin/sentry-cli');

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, {
    cwd: workspaceRoot,
    env: process.env,
    stdio: 'inherit',
    ...options,
  });

  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} failed with exit code ${result.status ?? 'unknown'}`,
    );
  }
};

run('pnpm', ['--filter', '@kosmo/app', 'run', 'export:web', '--source-maps', 'external']);

const artifactPath = 'apps/app/dist';

run(sentryCli, ['sourcemaps', 'inject', artifactPath, '--quiet']);

const walkFiles = async (directory) => {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
};

const mapFiles = (await walkFiles(artifactPath)).filter((file) => file.endsWith('.map'));
if (mapFiles.length === 0) {
  throw new Error(`No source maps were generated under ${artifactPath}`);
}

const hasSourcesContent = (sourceMap) => {
  // Since Expo SDK 58 the web export writes indexed maps (`sections`), which keep
  // sourcesContent inside each section instead of at the top level.
  if (Array.isArray(sourceMap.sections)) {
    return (
      sourceMap.sections.length > 0 &&
      sourceMap.sections.every(
        (section) =>
          Array.isArray(section.map?.sourcesContent) && section.map.sourcesContent.length > 0,
      )
    );
  }
  return Array.isArray(sourceMap.sourcesContent) && sourceMap.sourcesContent.length > 0;
};

for (const mapFile of mapFiles) {
  const sourceMap = JSON.parse(await readFile(mapFile, 'utf8'));
  if (!hasSourcesContent(sourceMap)) {
    throw new Error(`Source map is missing sourcesContent: ${mapFile}`);
  }
}

const authToken = process.env.SENTRY_AUTH_TOKEN;
const organization = process.env.SENTRY_ORG;
const project = process.env.SENTRY_PROJECT;
const release = process.env.SENTRY_RELEASE;
const uploadRequired = process.env.SENTRY_UPLOAD_REQUIRED === '1';
const missingUploadConfiguration = [
  !authToken && 'SENTRY_AUTH_TOKEN',
  !organization && 'SENTRY_ORG',
  !project && 'SENTRY_PROJECT',
  !release && 'SENTRY_RELEASE',
].filter(Boolean);

if (missingUploadConfiguration.length > 0 && uploadRequired) {
  throw new Error(
    `Missing required Sentry upload configuration: ${missingUploadConfiguration.join(', ')}`,
  );
}

if (missingUploadConfiguration.length === 0) {
  const uploadEnvironment = { ...process.env, SENTRY_AUTH_TOKEN: authToken };
  // Sentry 서버의 일시 장애(예: HTTP 499)로 이미지 빌드가 막히지 않도록 업로드 실패만 경고로 남긴다.
  try {
    run(
      sentryCli,
      [
        'sourcemaps',
        'upload',
        artifactPath,
        '--org',
        organization,
        '--project',
        project,
        '--release',
        release,
        '--strict',
        '--validate',
        '--wait',
        '--quiet',
      ],
      { env: uploadEnvironment },
    );
  } catch (error) {
    console.log(
      `::warning title=Sentry source map upload failed::${error.message}. 스택트레이스가 minified 상태로 보일 수 있습니다. 빌드는 계속 진행합니다.`,
    );
  }
} else {
  console.log('Sentry upload skipped; generated source maps were validated locally.');
}

const files = await walkFiles(artifactPath);
await Promise.all(files.filter((file) => file.endsWith('.map')).map((file) => rm(file)));
await Promise.all(
  files
    .filter((file) => /\.(?:c|m)?js$/.test(file))
    .map(async (file) => {
      const source = await readFile(file, 'utf8');
      const withoutMapReference = source.replace(/^\/\/# sourceMappingURL=.*$/gm, '');
      await writeFile(file, withoutMapReference);
    }),
);
