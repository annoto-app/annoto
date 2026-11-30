// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import type { SqlClient } from '../db/SqlClient';
import { createVaultKeys, rowId, unlockWithRecovery, WrongSecretError } from './crypto';
import { createMemoryTransport } from './memoryTransport';
import { createSyncEngine } from './engine';
import { SYNCED_TABLES } from './tables';
import { changeVaultPassphrase, createSyncVault, joinSyncVault, markAllDirty, NoVaultError, PassphraseChangedElsewhereError } from './vault';
import { createRepos } from '../db/index';
import { DERIVED_PENDING_KEY, rebuildDerived } from './derived';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const PASSPHRASE = 'a long vault passphrase';

const dirtyMarks = (db: SqlClient) => db.select<{ tbl: string; pk: string }>('SELECT tbl, pk FROM sync_dirty ORDER BY tbl, pk');

async function syncedRowCount(db: SqlClient): Promise<number> {
  let n = 0;
  for (const t of SYNCED_TABLES) n += (await db.select<{ n: number }>(`SELECT count(*) AS n FROM ${t.name}`))[0].n;
  return n;
}

/** A database from before sync: rows, and no dirty mark for any of them. */
async function databaseFromBeforeSync(): Promise<SqlClient> {
  const db = createTestClient();
  await runMigrations(db);
  await db.execute("INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES ('o1', 'builtin-type-page', 'One', 't0', 't0')");
  await db.execute('DELETE FROM sync_dirty');
  return db;
}

describe('sync vault', () => {
  it('markAllDirty marks every synced row with the pk text the triggers write', async () => {
    const db = createTestClient();
    await runMigrations(db, { schemaOnly: true });
    await db.execute("INSERT INTO object_types(id, name, is_builtin, created_at, updated_at) VALUES ('t-世界', 'Ünïcode \"type\"', 0, 't0', 't0')");
    await db.execute("INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES ('o-é🙂', 't-世界', 'x', 't0', 't0')");
    await db.execute("INSERT INTO habit_checkins(day, habit_id, created_at) VALUES ('2026-11-07', 'h \"1\"', 't0')");
    await db.execute("INSERT INTO attendee_memory(key, person_id, is_person) VALUES ('ä@x.it', 'p1', 1)");
    await db.execute("INSERT INTO meeting_left_out(note_id, key) VALUES ('o-é🙂', 'k\\1')");
    const byTriggers = await dirtyMarks(db);
    expect(byTriggers).toHaveLength(5);

    await db.execute('DELETE FROM sync_dirty');
    await markAllDirty(db);
    await markAllDirty(db); // idempotent

    expect(await dirtyMarks(db)).toEqual(byTriggers);
  });

  it('a new vault takes every row of a database from before sync, and joins with the same keys', async () => {
    const db = await databaseFromBeforeSync();
    const transport = createMemoryTransport();

    const { keys, recoveryKey } = await createSyncVault(db, transport, PASSPHRASE, CHEAP_KDF);
    await createSyncEngine({ db, transport, keys, deviceId: 'mac', blobs: true }).push();

    expect(transport.entries()).toHaveLength(await syncedRowCount(db));
    const keyring = (await transport.getVault())!;
    const sameKeys = async (other: typeof keys) =>
      expect(await rowId(other, 'objects', '["o1"]')).toBe(await rowId(keys, 'objects', '["o1"]'));
    await sameKeys(await joinSyncVault(transport, PASSPHRASE));
    await sameKeys(await unlockWithRecovery(keyring, recoveryKey));
  });

  it('a new vault forgets what the database agreed with an earlier vault', async () => {
    const db = await databaseFromBeforeSync();
    const earlier = createMemoryTransport();
    const { keys: oldKeys } = await createSyncVault(db, earlier, PASSPHRASE, CHEAP_KDF);
    const old = createSyncEngine({ db, transport: earlier, keys: oldKeys, deviceId: 'mac', blobs: true });
    for (const title of ['Two', 'Three', 'Four']) {
      await db.execute("UPDATE objects SET title = ? WHERE id = 'o1'", [title]);
      await old.cycle();
    }
    const [{ value: oldCursor }] = await db.select<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'last_pulled_rev'");
    const transport = createMemoryTransport();

    const { keys } = await createSyncVault(db, transport, PASSPHRASE, CHEAP_KDF);
    const mac = createSyncEngine({ db, transport, keys, deviceId: 'mac', blobs: true });
    await mac.push();
    // Every row goes to the new vault, though the earlier one has them all at the same hash.
    expect(transport.entries()).toHaveLength(await syncedRowCount(db));
    // A row another device adds now gets a revision below the cursor the earlier vault left here.
    const phone = createTestClient();
    await runMigrations(phone, { schemaOnly: true });
    const phoneEngine = createSyncEngine({ db: phone, transport, keys, deviceId: 'phone', blobs: true });
    await phoneEngine.pull();
    await phone.execute("INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES ('p1', 'builtin-type-page', 'From the phone', 't1', 't1')");
    await phoneEngine.push();
    expect((await transport.rev()).rev).toBeLessThan(Number(oldCursor));

    await mac.pull();

    expect(await db.select("SELECT title FROM objects WHERE id = 'p1'")).toEqual([{ title: 'From the phone' }]);
  });

  it('a new vault keeps the sources still waiting for a link target, which the new vault can bring', async () => {
    const pending = async (d: SqlClient): Promise<unknown> =>
      JSON.parse((await d.select<{ value: string }>('SELECT value FROM sync_meta WHERE key = ?', [DERIVED_PENDING_KEY]))[0]?.value ?? '{}');
    const db = await databaseFromBeforeSync();
    const link = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId: 'o2', label: 'Two' } }] }] };
    await db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES ('o1', ?, 't0')", [JSON.stringify(link)]);
    const repos = createRepos(db);
    await rebuildDerived(repos, [{ tbl: 'object_docs', pk: ['o1'] }], db); // o2 is not here
    expect(await pending(db)).toEqual({ o1: ['o2'] });
    const transport = createMemoryTransport();

    // What links are missing here describes this database, not the vault it agreed with.
    const { keys } = await createSyncVault(db, transport, PASSPHRASE, CHEAP_KDF);
    expect(await pending(db)).toEqual({ o1: ['o2'] });

    // A device that has o2 pushes it to the new vault; the Mac's next pull links o1 to it.
    const onApplied = (c: Parameters<typeof rebuildDerived>[1]) => rebuildDerived(repos, c, db);
    const mac = createSyncEngine({ db, transport, keys, deviceId: 'mac', blobs: true, onApplied });
    await mac.push();
    const phone = createTestClient();
    await runMigrations(phone, { schemaOnly: true });
    const phoneEngine = createSyncEngine({ db: phone, transport, keys, deviceId: 'phone', blobs: true });
    await phoneEngine.pull();
    await phone.execute("INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES ('o2', 'builtin-type-page', 'Two', 't1', 't1')");
    await phoneEngine.push();

    await mac.pull();

    expect(await repos.links.allEdges()).toEqual([{ sourceObjectId: 'o1', targetObjectId: 'o2' }]);
    expect(await pending(db)).toEqual({});
  });

  it('a server that has a vault already refuses a second one, and the database is left alone', async () => {
    const db = await databaseFromBeforeSync();
    const transport = createMemoryTransport();
    await transport.putVault((await createVaultKeys(PASSPHRASE, CHEAP_KDF)).keyring);

    await expect(createSyncVault(db, transport, PASSPHRASE, CHEAP_KDF)).rejects.toThrow(/409/);

    expect(await dirtyMarks(db)).toEqual([]);
  });

  it('joining refuses a wrong passphrase, and a server without a vault', async () => {
    const transport = createMemoryTransport();
    await expect(joinSyncVault(transport, PASSPHRASE)).rejects.toBeInstanceOf(NoVaultError);
    await createSyncVault(await databaseFromBeforeSync(), transport, PASSPHRASE, CHEAP_KDF);

    await expect(joinSyncVault(transport, 'not the vault passphrase')).rejects.toBeInstanceOf(WrongSecretError);
  });
});

describe('changing the passphrase', () => {
  it('the new passphrase opens the vault, the old one stops working, and the keys stay the same', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const transport = createMemoryTransport();
    const { keys } = await createSyncVault(db, transport, PASSPHRASE, CHEAP_KDF);
    const next = 'another long passphrase';

    await expect(changeVaultPassphrase(transport, 'not the passphrase', next)).rejects.toBeInstanceOf(WrongSecretError);
    await changeVaultPassphrase(transport, PASSPHRASE, next);

    await expect(joinSyncVault(transport, PASSPHRASE)).rejects.toBeInstanceOf(WrongSecretError);
    const reopened = await joinSyncVault(transport, next);
    expect(await rowId(reopened, 'objects', '["a"]')).toBe(await rowId(keys, 'objects', '["a"]'));
  });

  it('a change made on another device in between is refused, not overwritten', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const transport = createMemoryTransport();
    await createSyncVault(db, transport, PASSPHRASE, CHEAP_KDF);
    const raced = { ...transport, getVault: transport.getVault };
    const before = await transport.getVault();
    await changeVaultPassphrase(transport, PASSPHRASE, 'changed on the phone first');
    raced.getVault = async () => before; // this device read the keyring before the phone's change
    await expect(changeVaultPassphrase(raced, PASSPHRASE, 'changed on the mac')).rejects.toBeInstanceOf(PassphraseChangedElsewhereError);
    await expect(joinSyncVault(transport, 'changed on the phone first')).resolves.toBeDefined();
  });
});
