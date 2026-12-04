import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = process.env.REPO_INVARIANTS_ROOT
  ? path.resolve(process.env.REPO_INVARIANTS_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATION_PATH = /^drizzle\/(?:.+\/)?migration\.sql$/;
const AGENT_CO_AUTHOR_VALUE = /claude|codex|copilot|anthropic|openai|cursor/i;
const CO_AUTHORED_BY_LINE = /^\s*Co-authored-by:\s*(.*\S)\s*$/i;
// The trailing [A-Z0-9_]* only extends the reported name to the whole identifier; detection is unchanged.
const EXPO_PUBLIC_SECRET_NAME =
  /EXPO_PUBLIC_[A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PRIVATE)[A-Z0-9_]*/g;
// Root or apps/app config files that Expo reads and that may carry EXPO_PUBLIC_* values.
const EXPO_CONFIG_PATH = /^(?:apps\/app\/)?(?:\.env[^/]*|eas\.json|app\.config\.[^/]+)$/;
const COMMAND_USAGE = [
  'Usage:',
  '  check-repo-invariants.mjs pnpm-version',
  '  check-repo-invariants.mjs migrations --base <ref>',
  '  check-repo-invariants.mjs agent-trailers --base <ref>',
  '  check-repo-invariants.mjs expo-public-secrets',
].join('\n');

export function parsePackageManagerVersion(packageJsonText) {
  const packageManager = JSON.parse(packageJsonText).packageManager;
  const match = /^pnpm@(\d+\.\d+\.\d+)(?:\+.*)?$/.exec(packageManager ?? '');
  return match ? match[1] : null;
}

export function parseMiseToolVersion(miseText) {
  const match = /^\s*"?pnpm"?\s*=\s*"([^"]+)"/m.exec(miseText);
  return match ? match[1] : null;
}

export function parseDockerfilePnpmVersion(dockerfileText) {
  const match = /^\s*(?:ARG|ENV)\s+PNPM_VERSION(?:=|\s+)(\S+)/m.exec(dockerfileText);
  return match ? match[1] : null;
}

// versions: { [sourceLabel]: version | null }. Returns an error message, or null when all sources agree.
export function findPnpmVersionMismatch(versions) {
  const entries = Object.entries(versions);
  const missing = entries.filter(([, version]) => !version).map(([source]) => source);
  if (missing.length) {
    return `pnpm version not found in: ${missing.join(', ')}`;
  }
  const distinct = new Set(entries.map(([, version]) => version));
  if (distinct.size > 1) {
    const lines = entries.map(([source, version]) => `  ${source}: ${version}`);
    return `pnpm versions differ:\n${lines.join('\n')}`;
  }
  return null;
}

// Input is `git diff -z --name-status --find-renames` output. Only existing migrations
// that are modified, deleted, renamed (old path) or type-changed are violations.
export function findMigrationViolations(nameStatusZ) {
  const tokens = nameStatusZ.split('\0').filter(Boolean);
  const violations = [];
  let index = 0;
  while (index < tokens.length) {
    const status = tokens[index];
    const kind = status[0];
    if (kind === 'R' || kind === 'C') {
      const [oldPath, newPath] = [tokens[index + 1], tokens[index + 2]];
      if (kind === 'R' && MIGRATION_PATH.test(oldPath)) {
        violations.push(`${status} ${oldPath} -> ${newPath}`);
      }
      index += 3;
      continue;
    }
    const filePath = tokens[index + 1];
    if (kind !== 'A' && MIGRATION_PATH.test(filePath)) {
      violations.push(`${status} ${filePath}`);
    }
    index += 2;
  }
  return violations;
}

// Input is git log output produced with format '%x1e%H%x1f%B' (one record per commit).
export function findAgentTrailerViolations(logText) {
  const violations = [];
  for (const record of logText.split('\x1e')) {
    const separator = record.indexOf('\x1f');
    if (separator === -1) {
      continue;
    }
    const commit = record.slice(0, separator).trim();
    const body = record.slice(separator + 1);
    for (const line of body.split(/\r?\n/)) {
      const match = CO_AUTHORED_BY_LINE.exec(line);
      if (match && AGENT_CO_AUTHOR_VALUE.test(match[1])) {
        violations.push(`${commit.slice(0, 12)} ${match[1]}`);
      }
    }
  }
  return violations;
}

// Public Expo env names are inlined into the client bundle, so secret-like names must not use the prefix.
export function selectExpoPublicSecretCandidates(trackedPaths) {
  return trackedPaths.filter(
    (filePath) => filePath.startsWith('apps/app/') || EXPO_CONFIG_PATH.test(filePath),
  );
}

// files: [{ path, content }]. Returns `path: NAME` entries, or an empty array when clean.
export function findExpoPublicSecretNames(files) {
  const findings = [];
  for (const { path: filePath, content } of files) {
    const names = new Set([...content.matchAll(EXPO_PUBLIC_SECRET_NAME)].map((match) => match[0]));
    for (const name of names) {
      findings.push(`${filePath}: ${name}`);
    }
  }
  return findings;
}

export function parseArguments(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    if (rest[index] === '--base') {
      options.base = rest[index + 1];
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${rest[index]}`);
    }
  }
  return { command, base: options.base };
}

function git(args) {
  try {
    return execFileSync('git', args, {
      cwd: REPOSITORY_ROOT,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const detail = error.stderr?.toString().trim() || error.message;
    throw new Error(`git ${args.join(' ')} failed: ${detail}`);
  }
}

function requireBase(base) {
  if (!base) {
    throw new Error('--base <ref> is required.');
  }
  return base;
}

function checkPnpmVersion() {
  const read = (file) => readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8');
  const versions = {
    'package.json packageManager': parsePackageManagerVersion(read('package.json')),
    'mise.toml pnpm': parseMiseToolVersion(read('mise.toml')),
    'Dockerfile PNPM_VERSION': parseDockerfilePnpmVersion(read('Dockerfile')),
  };
  const mismatch = findPnpmVersionMismatch(versions);
  if (mismatch) {
    throw new Error(mismatch);
  }
  console.log(`pnpm version check passed: ${versions['package.json packageManager']}`);
}

function checkMigrations(base) {
  const mergeBase = git(['merge-base', requireBase(base), 'HEAD']).trim();
  const nameStatus = git(['diff', '-z', '--name-status', '--find-renames', mergeBase, 'HEAD']);
  const violations = findMigrationViolations(nameStatus);
  if (violations.length) {
    throw new Error(
      `Existing drizzle migrations must not be modified, deleted or renamed (base ${mergeBase.slice(0, 12)}):\n${violations.join('\n')}`,
    );
  }
  console.log('Migration immutability check passed.');
}

function checkAgentTrailers(base) {
  const logText = git(['log', '--format=%x1e%H%x1f%B', `${requireBase(base)}..HEAD`]);
  const violations = findAgentTrailerViolations(logText);
  if (violations.length) {
    throw new Error(
      `Agent Co-authored-by trailers are not allowed (AGENTS.md):\n${violations.join('\n')}`,
    );
  }
  console.log('Agent co-author trailer check passed.');
}

function checkExpoPublicSecrets() {
  const trackedPaths = git(['ls-files', '-z']).split('\0').filter(Boolean);
  const files = selectExpoPublicSecretCandidates(trackedPaths).map((filePath) => ({
    path: filePath,
    content: readFileSync(path.join(REPOSITORY_ROOT, filePath), 'utf8'),
  }));
  const findings = findExpoPublicSecretNames(files);
  if (findings.length) {
    throw new Error(
      `EXPO_PUBLIC_* names must not carry secrets; secrets belong on the server (validation memory):\n${findings.join('\n')}`,
    );
  }
  console.log(`Expo public secret name check passed (${files.length} files).`);
}

function main() {
  const { command, base } = parseArguments(process.argv.slice(2));
  switch (command) {
    case 'pnpm-version':
      return checkPnpmVersion();
    case 'migrations':
      return checkMigrations(base);
    case 'agent-trailers':
      return checkAgentTrailers(base);
    case 'expo-public-secrets':
      return checkExpoPublicSecrets();
    default:
      throw new Error(`Unknown or missing command.\n${COMMAND_USAGE}`);
  }
}

function isEntryPoint() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  try {
    main();
  } catch (error) {
    console.error(`Repo invariant check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
