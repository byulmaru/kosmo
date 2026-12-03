import { db } from '@kosmo/core/db';
import { sql } from 'drizzle-orm';

export const reserveIdActivity = async (): Promise<string> => {
  const [row] = await db.execute<{ id: string }>(sql`select uuidv7() as id`);
  if (!row) {
    throw new Error('Identity allocation failed');
  }
  return row.id;
};
