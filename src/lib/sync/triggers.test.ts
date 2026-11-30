// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import type { SqlClient } from '../db/SqlClient';
import { SYNCED_TABLES, encodePk, syncedTable } from './tables';
import { installSyncTriggers, schemaFingerprint } from './triggers';

async function setup(): Promise<SqlClient> {
  const db = createTestClient();
  await runMigrations(db);
  return db;
}

const dirty = (db: SqlClient) => db.select<{ tbl: string; pk: string }>('SELECT tbl, pk FROM sync_dirty');

describe('sync triggers', () => {
  it('marks a row dirty on insert, update and delete', async () => {
    const db = await setup();
    const expected = { tbl: 'objects', pk: encodePk(['o1']) };
    const [type] = await db.select<{ id: string }>('SELECT id FROM object_types LIMIT 1');
    await db.execute(
      "INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES ('o1', ?, 'A', 'now', 'now')",
      [type.id],
    );
    expect(await dirty(db)).toContainEqual(expected);

    await db.execute('DELETE FROM sync_dirty');
    await db.execute("UPDATE objects SET title = 'B' WHERE id = 'o1'");
    expect(await dirty(db)).toContainEqual(expected);

    await db.execute('DELETE FROM sync_dirty');
    await db.execute("DELETE FROM objects WHERE id = 'o1'");
    expect(await dirty(db)).toContainEqual(expected);
  });

  it('survives an upsert on an already-dirty row', async () => {
    const db = await setup();
    const [type] = await db.select<{ id: string }>('SELECT id FROM object_types LIMIT 1');
    await db.execute("INSERT INTO objects(id, type_id, created_at, updated_at) VALUES ('o1', ?, 'n', 'n')", [type.id]);
    const upsert = `INSERT INTO object_docs(object_id, doc, updated_at) VALUES ('o1', ?, 'n')
      ON CONFLICT(object_id) DO UPDATE SET doc = excluded.doc`;
    await db.execute(upsert, ['a']);
    await db.execute(upsert, ['b']);
    expect((await dirty(db)).filter((r) => r.tbl === 'object_docs')).toHaveLength(1);
  });

  it('encodes composite keys like json_array', async () => {
    const db = await setup();
    await db.execute("INSERT INTO habit_checkins(day, habit_id, created_at) VALUES ('2026-11-07', 'h1', 'now')");
    const rows = (await dirty(db)).filter((r) => r.tbl === 'habit_checkins');
    expect(rows).toEqual([{ tbl: 'habit_checkins', pk: '["2026-11-07","h1"]' }]);
    expect(encodePk(['2026-11-07', 'h1'])).toBe('["2026-11-07","h1"]');
  });

  it('install is idempotent', async () => {
    const db = await setup();
    const count = async () =>
      (
        await db.select<{ n: number }>(
          "SELECT count(*) AS n FROM sqlite_master WHERE type='trigger' AND name LIKE 'sync_%'",
        )
      )[0].n;
    const before = await count();
    await installSyncTriggers(db);
    await installSyncTriggers(db);
    expect(await count()).toBe(before);
    expect(before).toBe(SYNCED_TABLES.length * 3);
  });

  it('reinstalls through a pool whose other connection cached the old triggers', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'annoto-pool-'));
    const conns = [createTestClient(join(dir, 'a.db')), createTestClient(join(dir, 'a.db'))];
    let next = 0;
    // Like the desktop driver's sqlx pool: consecutive statements can run on different connections.
    const pool: SqlClient = {
      execute: (sql, params) => conns[next++ % 2].execute(sql, params),
      select: (sql, params) => conns[next++ % 2].select(sql, params),
    };
    await runMigrations(conns[0]);
    for (const c of conns) await c.select('SELECT 1 FROM sqlite_master'); // both cache a schema with the triggers
    await expect(installSyncTriggers(pool)).resolves.toBeUndefined();
    rmSync(dir, { recursive: true });
  });

  it('fingerprint is stable and sees new columns', async () => {
    const a = await setup();
    const b = await setup();
    expect(await schemaFingerprint(a)).toBe(await schemaFingerprint(b));
    await b.execute('ALTER TABLE tags ADD COLUMN z TEXT');
    expect(await schemaFingerprint(a)).not.toBe(await schemaFingerprint(b));
  });

  it('fingerprint ignores column order: a database whose object_types got properties by ALTER matches a fresh one', async () => {
    const fresh = await setup();
    // Before commit aef1027 object_types had no properties column; runMigrations appends it with ALTER TABLE.
    const old = createTestClient();
    await old.execute(`CREATE TABLE object_types (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT, color TEXT, is_builtin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    await runMigrations(old);
    const order = async (db: SqlClient) =>
      (await db.select<{ name: string }>("SELECT name FROM pragma_table_info('object_types') ORDER BY cid")).map((c) => c.name);
    expect(await order(old)).not.toEqual(await order(fresh));

    expect(await schemaFingerprint(old)).toBe(await schemaFingerprint(fresh));
  });

  it('syncedTable throws on an unknown table', () => {
    expect(() => syncedTable('nope')).toThrow();
  });
});
