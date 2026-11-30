import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';

describe('collection_defs migration', () => {
  it('creates the collection_defs table with the expected columns', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const cols = await db.select<{ name: string }>('PRAGMA table_info(collection_defs)');
    const names = cols.map((c) => c.name).sort();
    expect(names).toEqual(['color', 'created_at', 'filter', 'icon', 'id', 'name', 'owner_type_id', 'source', 'views'].sort());
  });
  it('is idempotent (runMigrations twice does not throw)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await expect(runMigrations(db)).resolves.not.toThrow();
  });
});
