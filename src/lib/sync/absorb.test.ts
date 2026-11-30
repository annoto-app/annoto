// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import type { SqlClient } from '../db/SqlClient';
import { SYNCED_COLUMNS_KEY, absorbCarriedColumns } from './absorb';
import { canonicalJson, rowHash, type Row } from './canonical';
import { encodePk } from './tables';

const PK = encodePk(['t1']);
const tag = async (db: SqlClient) => (await db.select<Row>("SELECT * FROM tags WHERE id = 't1'"))[0];
const snapshot = async (db: SqlClient) =>
  (await db.select<{ value: string }>('SELECT value FROM sync_meta WHERE key = ?', [SYNCED_COLUMNS_KEY]))[0]?.value;
/** Everything the absorb step may touch. */
const state = async (db: SqlClient) => ({
  tags: await db.select('SELECT * FROM tags ORDER BY id'),
  syncRows: await db.select('SELECT * FROM sync_rows ORDER BY tbl, pk'),
  dirty: await db.select('SELECT * FROM sync_dirty ORDER BY tbl, pk'),
  meta: await db.select('SELECT * FROM sync_meta ORDER BY key'),
});

/** An older device's database: tag t1 agreed at rev 1 with a newer version's column z = 'keep' carried in its base.
 *  Then the update's migration adds z (default 'x'). Returns the column snapshot from before the update. */
async function carryingThenUpdated(): Promise<{ db: SqlClient; old: string | undefined }> {
  const db = createTestClient();
  await runMigrations(db);
  await db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
  const row = await tag(db);
  await db.execute('INSERT INTO sync_rows(tbl, pk, rev, hash, base) VALUES (?, ?, 1, ?, ?)', [
    'tags',
    PK,
    await rowHash(row),
    canonicalJson({ ...row, z: 'keep' }),
  ]);
  await db.execute('DELETE FROM sync_dirty');
  const old = await snapshot(db);
  await db.execute("ALTER TABLE tags ADD COLUMN z TEXT DEFAULT 'x'");
  return { db, old };
}

describe('absorbing carried columns', () => {
  it('a column an update adds takes the value the row carried, agreed and clean', async () => {
    const { db } = await carryingThenUpdated();

    await absorbCarriedColumns(db);

    const row = await tag(db);
    expect(row).toMatchObject({ name: 'Home', z: 'keep' });
    expect(await db.select('SELECT hash FROM sync_rows WHERE tbl = ? AND pk = ?', ['tags', PK])).toEqual([
      { hash: await rowHash(row) },
    ]);
    expect(await db.select('SELECT * FROM sync_dirty')).toEqual([]);
    expect(JSON.parse((await snapshot(db))!).tags).toEqual(['id', 'name', 'created_at', 'color', 'z']);
  });

  it('a row that cannot be absorbed is skipped and reported; the others are absorbed, and the next start tries again', async () => {
    const { db, old } = await carryingThenUpdated();
    await db.execute('INSERT INTO sync_rows(tbl, pk, rev, hash, base) VALUES (?, ?, 1, ?, ?)', ['tags', 'not json', 'h', canonicalJson({ z: 'lost' })]);
    const warned: string[] = [];

    await expect(absorbCarriedColumns(db, (m) => warned.push(m))).resolves.toBeUndefined();

    expect(await tag(db)).toMatchObject({ z: 'keep' });
    expect(warned).toHaveLength(1);
    expect(warned[0]).not.toContain('lost'); // never row content
    expect(await snapshot(db)).toBe(old); // not saved: the next start runs the step again
  });

  it('runs again without changing anything, also when cut short before saving its snapshot', async () => {
    const { db, old } = await carryingThenUpdated();
    await absorbCarriedColumns(db);
    const once = await state(db);

    await absorbCarriedColumns(db);
    expect(await state(db)).toEqual(once);

    // A run cut short after its writes, before it saved the snapshot, is redone from the old one.
    await db.execute('UPDATE sync_meta SET value = ? WHERE key = ?', [old, SYNCED_COLUMNS_KEY]);
    await absorbCarriedColumns(db);
    expect(await state(db)).toEqual(once);
  });

  it('the first run only saves the snapshot', async () => {
    const { db } = await carryingThenUpdated();
    await db.execute('DELETE FROM sync_meta WHERE key = ?', [SYNCED_COLUMNS_KEY]);
    const before = await state(db);

    await absorbCarriedColumns(db);

    const after = await state(db);
    expect({ ...after, meta: before.meta }).toEqual(before);
    expect((await tag(db)).z).toBe('x');
    expect(JSON.parse((await snapshot(db))!).tags).toEqual(['id', 'name', 'created_at', 'color', 'z']);
  });
});

describe('the schema-only migrations of a joining device (ruling P2-R9)', () => {
  it('save the column snapshot when it is absent, so an update before the first full run still absorbs', async () => {
    const db = createTestClient();
    await runMigrations(db, { schemaOnly: true });
    expect(JSON.parse((await snapshot(db))!).tags).toEqual(['id', 'name', 'created_at', 'color']);

    // The first pull lands a tag whose agreed version carries a newer version's column z.
    await db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    const row = await tag(db);
    await db.execute('INSERT INTO sync_rows(tbl, pk, rev, hash, base) VALUES (?, ?, 1, ?, ?)', [
      'tags',
      PK,
      await rowHash(row),
      canonicalJson({ ...row, z: 'keep' }),
    ]);
    await db.execute('DELETE FROM sync_dirty');

    // The app is updated before its first full run, and the update adds z.
    await db.execute("ALTER TABLE tags ADD COLUMN z TEXT DEFAULT 'x'");
    await runMigrations(db);

    expect((await tag(db)).z).toBe('keep');
    expect(await db.select("SELECT * FROM sync_dirty WHERE tbl = 'tags'")).toEqual([]);
  });

  it('leave an existing snapshot alone; the full run absorbs from it', async () => {
    const { db, old } = await carryingThenUpdated();

    await runMigrations(db, { schemaOnly: true });
    expect(await snapshot(db)).toBe(old);
    expect((await tag(db)).z).toBe('x');

    await runMigrations(db);
    expect((await tag(db)).z).toBe('keep');
  });
});
