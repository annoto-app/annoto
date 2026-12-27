// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import type { SqlClient } from '../db/SqlClient';
import { EPOCH_BASELINE, checkSchemaAdditive } from './schemaVersion';
import { SYNCED_TABLES } from './tables';

/** Columns added to synced tables since the start of the epoch. An additive change (spec §8) lists its columns here;
 *  any other change raises SYNC_EPOCH and starts a new baseline. */
const ADDED_SINCE_BASELINE: Record<string, string[]> = {
  objects: ['favorite_position'],
  feed_items: ['snoozed_until'],
  feed_sync: ['account'],
};

const TAGS_WITHOUT_COLOR = `CREATE TABLE tags (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, created_at TEXT NOT NULL)`;

async function migrated(opts: { schemaOnly?: boolean } = {}): Promise<SqlClient> {
  const db = createTestClient();
  await runMigrations(db, opts);
  return db;
}

async function syncedColumns(db: SqlClient): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const t of SYNCED_TABLES) {
    const cols = await db.select<{ name: string }>('SELECT name FROM pragma_table_info(?) ORDER BY name', [t.name]);
    out[t.name] = cols.map((c) => c.name);
  }
  return out;
}

describe('schema versions', () => {
  it('the current schema is additive over the epoch baseline', async () => {
    const db = await migrated();

    expect(await checkSchemaAdditive(db)).toEqual([]);
    // Any change to a synced table fails here until it is listed above, or the epoch is raised.
    const expected = Object.fromEntries(
      Object.entries(EPOCH_BASELINE).map(([t, cols]) => [t, [...cols, ...(ADDED_SINCE_BASELINE[t] ?? [])].sort()]),
    );
    expect(await syncedColumns(db)).toEqual(expected);
  });

  it('a dropped baseline column is reported', async () => {
    const db = await migrated({ schemaOnly: true });
    await db.execute('DROP TABLE tags');
    await db.execute(TAGS_WITHOUT_COLOR);

    expect(await checkSchemaAdditive(db)).toEqual([expect.stringContaining('tags.color')]);
  });

  it('a missing synced table is reported', async () => {
    const db = await migrated({ schemaOnly: true });
    await db.execute('DROP TABLE meeting_left_out');

    expect(await checkSchemaAdditive(db)).toEqual([expect.stringContaining('meeting_left_out')]);
  });

  it('a new NOT NULL column without a default is reported', async () => {
    const withDefault = await migrated({ schemaOnly: true });
    await withDefault.execute("ALTER TABLE tags ADD COLUMN z TEXT NOT NULL DEFAULT ''");
    expect(await checkSchemaAdditive(withDefault)).toEqual([]);

    const without = await migrated({ schemaOnly: true });
    await without.execute('DROP TABLE tags');
    await without.execute(`CREATE TABLE tags (
      id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, created_at TEXT NOT NULL, color TEXT,
      z TEXT NOT NULL)`);
    expect(await checkSchemaAdditive(without)).toEqual([expect.stringContaining('tags.z')]);
  });
});
