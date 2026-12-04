import { randomBytes } from 'node:crypto';
import postgres from 'postgres';

// Test files run in separate processes. Giving each one a private clone of the prepared run
// database lets files run concurrently even though they truncate tables, change triggers, take
// advisory locks and seed singleton rows. `scripts/test-db.mjs` drops the clones with the run.
const cloneMarker = 'KOSMO_TEST_FILE_DATABASE';
const runDatabasePattern = /^kosmo_test_[a-z0-9_]+$/;
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const maxIdentifierBytes = 63;

const cloneRunDatabase = async (): Promise<void> => {
  const template = process.env.PGDATABASE;
  const host = process.env.PGHOST;
  const databaseUrl = process.env.DATABASE_URL;

  if (
    !template ||
    !runDatabasePattern.test(template) ||
    !host ||
    !loopbackHosts.has(host) ||
    !databaseUrl
  ) {
    throw new Error(
      'Per-file test databases require a loopback run database prepared by `node scripts/test-db.mjs run`.',
    );
  }

  const clone = `${template}_file_${randomBytes(4).toString('hex')}`;
  if (Buffer.byteLength(clone) > maxIdentifierBytes) {
    throw new Error(`Per-file test database name is too long: ${clone}`);
  }

  const admin = postgres({ database: 'postgres', max: 1, prepare: false });
  try {
    await admin`CREATE DATABASE ${admin(clone)} TEMPLATE ${admin(template)}`;
  } finally {
    await admin.end();
  }

  const cloneUrl = new URL(databaseUrl);
  cloneUrl.pathname = `/${clone}`;
  process.env.DATABASE_URL = cloneUrl.toString();
  process.env.PGDATABASE = clone;
  process.env[cloneMarker] = clone;
};

// Processes spawned by a test inherit both variables and must keep using the parent's clone.
if (process.env.NODE_TEST_CONTEXT && !process.env[cloneMarker]) {
  await cloneRunDatabase();
}
