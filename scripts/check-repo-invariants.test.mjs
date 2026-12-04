import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  findAgentTrailerViolations,
  findMigrationViolations,
  findPnpmVersionMismatch,
  parseArguments,
  parseDockerfilePnpmVersion,
  parseMiseToolVersion,
  parsePackageManagerVersion,
} from './check-repo-invariants.mjs';

const SHA =
  'sha512.f6988a32046b9a3f78d7d7ee0747926bbe905ff9dff73bf19abb87bd7d1906a2ac90d93f73be32b5f9e14c2899569bcb0c9c5ec8a19e083f5d71bbab6dd9e0b8';

function logRecord(hash, body) {
  return `\x1e${hash}\x1f${body}`;
}

describe('pnpm version parsing', () => {
  it('reads the version from packageManager and ignores the integrity suffix', () => {
    assert.equal(
      parsePackageManagerVersion(JSON.stringify({ packageManager: `pnpm@11.28.8+${SHA}` })),
      '11.28.8',
    );
  });

  it('returns null for a missing or non-pnpm packageManager', () => {
    assert.equal(parsePackageManagerVersion('{}'), null);
    assert.equal(
      parsePackageManagerVersion(JSON.stringify({ packageManager: 'yarn@4.0.0' })),
      null,
    );
  });

  it('reads the pnpm entry from the mise [tools] table and ignores other tools', () => {
    const mise = [
      '[tools]',
      '"aqua:temporalio/cli" = "1.8.2"',
      'node = "26.13.1"',
      'pnpm = "11.28.8"',
      '',
    ].join('\n');
    assert.equal(parseMiseToolVersion(mise), '11.28.8');
    assert.equal(parseMiseToolVersion('[tools]\nnode = "26.13.1"\n'), null);
  });

  it('reads ARG or ENV PNPM_VERSION from the Dockerfile', () => {
    assert.equal(
      parseDockerfilePnpmVersion('ARG NODE_VERSION=26.13.1\nARG PNPM_VERSION=11.28.8\n'),
      '11.28.8',
    );
    assert.equal(parseDockerfilePnpmVersion('ENV PNPM_VERSION 11.28.8\n'), '11.28.8');
    assert.equal(parseDockerfilePnpmVersion('FROM node\n'), null);
  });
});

describe('findPnpmVersionMismatch', () => {
  it('passes when every source agrees', () => {
    assert.equal(
      findPnpmVersionMismatch({
        'package.json packageManager': '11.28.8',
        'mise.toml pnpm': '11.28.8',
        Dockerfile: '11.28.8',
      }),
      null,
    );
  });

  it('reports disagreeing sources', () => {
    const message = findPnpmVersionMismatch({
      'package.json packageManager': '11.28.8',
      'mise.toml pnpm': '11.28.7',
    });
    assert.match(message, /pnpm versions differ/);
    assert.match(message, /mise\.toml pnpm: 11\.28\.7/);
  });

  it('reports sources where the version could not be found', () => {
    assert.equal(
      findPnpmVersionMismatch({ 'package.json packageManager': '11.28.8', Dockerfile: null }),
      'pnpm version not found in: Dockerfile',
    );
  });
});

describe('findMigrationViolations', () => {
  it('allows adding new migrations', () => {
    const output = 'A\0drizzle/20260901000000_new/migration.sql\0M\0drizzle/meta/_journal.json\0';
    assert.deepEqual(findMigrationViolations(output), []);
  });

  it('flags modified, deleted and type-changed existing migrations', () => {
    const output = [
      'M',
      'drizzle/20260101000000_a/migration.sql',
      'D',
      'drizzle/20260101000001_b/migration.sql',
      'T',
      'drizzle/20260101000002_c/migration.sql',
      '',
    ].join('\0');
    assert.deepEqual(findMigrationViolations(output), [
      'M drizzle/20260101000000_a/migration.sql',
      'D drizzle/20260101000001_b/migration.sql',
      'T drizzle/20260101000002_c/migration.sql',
    ]);
  });

  it('flags a rename away from an existing migration path but not a rename of other files', () => {
    const output =
      'R086\0drizzle/x/migration.sql\0drizzle/y/migration.sql\0R100\0docs/a.md\0docs/b.md\0';
    assert.deepEqual(findMigrationViolations(output), [
      'R086 drizzle/x/migration.sql -> drizzle/y/migration.sql',
    ]);
  });

  it('ignores copies, which leave the source untouched', () => {
    const output = 'C075\0drizzle/x/migration.sql\0drizzle/z/migration.sql\0';
    assert.deepEqual(findMigrationViolations(output), []);
  });

  it('ignores files under drizzle that are not migration.sql', () => {
    const output = 'M\0drizzle/meta/_journal.json\0M\0drizzle/20260101000000_a/snapshot.json\0';
    assert.deepEqual(findMigrationViolations(output), []);
  });
});

describe('parseArguments', () => {
  it('parses the subcommand and --base', () => {
    assert.deepEqual(parseArguments(['migrations', '--base', 'origin/main']), {
      command: 'migrations',
      base: 'origin/main',
    });
    assert.deepEqual(parseArguments(['pnpm-version']), {
      command: 'pnpm-version',
      base: undefined,
    });
  });

  it('rejects unknown arguments', () => {
    assert.throws(() => parseArguments(['agent-trailers', '--bogus']), /Unknown argument/);
  });
});

describe('findAgentTrailerViolations', () => {
  it('flags agent co-author trailers regardless of case and value format', () => {
    const log = [
      logRecord(
        '0123456789abcdef0123',
        'feat: x\n\nCo-authored-by: Claude <noreply@anthropic.com>\n',
      ),
      logRecord('fedcba9876543210fedc', 'fix: y\n\nco-authored-by: Codex Bot <x@example.com>\n'),
      logRecord(
        'aaaaaaaaaaaaaaaaaaaa',
        'chore: z\n\nCo-authored-by: GitHub Copilot <c@example.com>\n',
      ),
    ].join('');
    assert.deepEqual(findAgentTrailerViolations(log), [
      '0123456789ab Claude <noreply@anthropic.com>',
      'fedcba987654 Codex Bot <x@example.com>',
      'aaaaaaaaaaaa GitHub Copilot <c@example.com>',
    ]);
  });

  it('allows human co-authors and commits without trailers', () => {
    const log = [
      logRecord('0123456789abcdef0123', 'feat: x\n\nCo-authored-by: Jane Doe <jane@example.com>\n'),
      logRecord('fedcba9876543210fedc', 'fix: y\n'),
    ].join('');
    assert.deepEqual(findAgentTrailerViolations(log), []);
  });

  it('handles CRLF line endings in commit bodies', () => {
    const log = logRecord(
      '0123456789abcdef0123',
      'feat: x\r\n\r\nCo-authored-by: Cursor <a@example.com>\r\n',
    );
    assert.deepEqual(findAgentTrailerViolations(log), ['0123456789ab Cursor <a@example.com>']);
  });
});
