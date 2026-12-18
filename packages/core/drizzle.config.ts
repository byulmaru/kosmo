import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from 'drizzle-kit';

const configDir = dirname(fileURLToPath(import.meta.url));

const schemaPath = (...segments: string[]) => join(configDir, ...segments).replaceAll('\\', '/');

const config = {
  dialect: 'postgresql',
  schema: [schemaPath('db/tables.ts'), schemaPath('db/enums.ts')],
  out: join(configDir, '../../drizzle'),
  migrations: {
    schema: 'drizzle',
    table: '__drizzle_migrations',
  },
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
} satisfies Config;

export default config;
