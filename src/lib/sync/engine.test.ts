// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import type { SqlClient } from '../db/SqlClient';
import { createVaultKeys, fromB64, openRow, rowId, sealRow, toB64, type RowPayload, type VaultKeys } from './crypto';
import { OLDEST_EPOCH, SYNC_EPOCH } from './schemaVersion';
import { encodePk } from './tables';
import { createFetchTransport, type SyncTransport } from './transport';
import { TEST_VAULTS, closeTestVaults, type TestVaultKind } from './testVaults';
import { MAX_PUSH_BYTES, SchemaMismatchError, createSyncEngine, type SyncEngine } from './engine';
import { SYNCED_COLUMNS_KEY } from './absorb';
import { createSyncVault } from './vault';
import { createTrashRepo } from '../db/TrashRepo';
import { MAX_BODY_BYTES } from './protocol';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const DOC = JSON.stringify({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello 世界, é (e + ́) 🙂' }] }],
});

interface Device {
  db: SqlClient;
  engine: SyncEngine;
}

/** Two devices on one fresh vault of `kind`, each pushing and pulling through `wrap(transport)`. */
const setupOn = (kind: TestVaultKind) => async (wrap: (t: SyncTransport) => SyncTransport = (t) => t) => {
  const { keys, keyring } = await createVaultKeys('correct horse battery staple', CHEAP_KDF);
  const transport = await kind.open();
  await transport.putVault(keyring); // the server takes pushes for a vault only (P2-R24)
  const device = async (deviceId: string): Promise<Device> => {
    const db = createTestClient();
    await runMigrations(db);
    return { db, engine: createSyncEngine({ db, transport: wrap(transport), keys, deviceId, blobs: true }) };
  };
  return { keys, transport, a: await device('mac'), b: await device('phone') };
};

async function createObject(db: SqlClient, id: string, title: string, doc?: string): Promise<void> {
  await db.execute(
    "INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES (?, 'builtin-type-page', ?, 't0', 't0')",
    [id, title],
  );
  if (doc) await db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES (?, ?, 't0')", [id, doc]);
}

async function addAttachment(db: SqlClient, id: string, data: string): Promise<void> {
  await db.execute(
    "INSERT INTO attachments(id, name, mime, size, data, created_at) VALUES (?, ?, 'image/png', ?, ?, 't0')",
    [id, `${id}.png`, data.length, data],
  );
}

const objectRows = (db: SqlClient, id: string) => db.select('SELECT * FROM objects WHERE id = ?', [id]);
const docRows = (db: SqlClient, id: string) => db.select('SELECT * FROM object_docs WHERE object_id = ?', [id]);
const rowIdOf = (keys: VaultKeys, tbl: string, ...pk: unknown[]) => rowId(keys, tbl, encodePk(pk));
/** Tables where the single-key row `id` is marked dirty / known to be behind the server. */
const dirtyFor = async (db: SqlClient, id: string) =>
  (await db.select<{ tbl: string }>('SELECT tbl FROM sync_dirty WHERE pk = ? ORDER BY tbl', [encodePk([id])])).map(
    (r) => r.tbl,
  );
const aheadFor = async (db: SqlClient, id: string) =>
  (
    await db.select<{ tbl: string }>('SELECT tbl FROM sync_rows WHERE pk = ? AND ahead IS NOT NULL ORDER BY tbl', [
      encodePk([id]),
    ])
  ).map((r) => r.tbl);
const byteLength = (s: string) => new TextEncoder().encode(s).length;
const tagRows = (db: SqlClient, id: string) => db.select('SELECT * FROM tags WHERE id = ?', [id]);
const unappliedIds = async (db: SqlClient): Promise<unknown> =>
  JSON.parse((await db.select<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'unapplied'"))[0]?.value ?? '[]');

/** Pushes `payload` as a device on another app version would, under the rowId of its table and key. */
async function pushAs(keys: VaultKeys, transport: SyncTransport, device: string, payload: RowPayload) {
  const id = await rowId(keys, payload.tbl, payload.pk);
  const baseRev = (await transport.row(id))?.rev ?? 0;
  await transport.push(device, [{ rowId: id, baseRev, ciphertext: toB64(await sealRow(keys, id, payload)), blob: false }]);
  return id;
}
const pushTagAs = (keys: VaultKeys, transport: SyncTransport, device: string, epoch: number, row: Record<string, unknown>) =>
  pushAs(keys, transport, device, { tbl: 'tags', pk: encodePk([row.id]), op: 'upsert', row, epoch });

const zOf = async (d: Device) => (await d.db.select<{ z: unknown }>("SELECT z FROM tags WHERE id = 't1'")).map((r) => r.z);

/** Cycles every device until all agree, then checks nothing echoes back: every push sends nothing. */
async function converge(...devices: Device[]): Promise<void> {
  for (let i = 0; i < 3; i++) for (const d of devices) await d.engine.cycle();
  for (const d of devices) expect((await d.engine.push()).pushed).toBe(0);
}

/** A device on a newer app version, whose tags have a column `z TEXT DEFAULT 'x'`; its engine runs on `wrap(db)`. */
async function newerDevice(
  keys: VaultKeys,
  transport: SyncTransport,
  deviceId: string,
  wrap: (db: SqlClient) => SqlClient = (db) => db,
): Promise<Device> {
  const db = createTestClient();
  await runMigrations(db);
  await db.execute("ALTER TABLE tags ADD COLUMN z TEXT DEFAULT 'x'");
  return { db, engine: createSyncEngine({ db: wrap(db), transport, keys, deviceId, blobs: true }) };
}

// Every test runs on the in-memory transport and on the real server over HTTP (spec §15).
describe.each(TEST_VAULTS)('sync engine ($name)', (kind) => {
  const setup = setupOn(kind);
  afterEach(closeTestVaults);

  it('a note made on one side appears on the other', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Hello é🙂', DOC);

    await a.engine.cycle();
    await b.engine.cycle();

    expect(await objectRows(b.db, 'o1')).toHaveLength(1);
    expect(await objectRows(b.db, 'o1')).toEqual(await objectRows(a.db, 'o1'));
    expect(await docRows(b.db, 'o1')).toHaveLength(1);
    expect(await docRows(b.db, 'o1')).toEqual(await docRows(a.db, 'o1'));
  });

  it('pulled rows never echo back', async () => {
    const { transport, a, b } = await setup();
    // Both databases seed the same builtins with their own timestamps: let b's merge of them reach a first.
    await a.engine.cycle();
    await b.engine.cycle();
    await a.engine.cycle();
    await createObject(a.db, 'o1', 'Hello é🙂', DOC);
    await a.engine.cycle();
    await b.engine.cycle();
    const before = transport.entries();

    expect((await b.engine.push()).pushed).toBe(0);
    expect((await a.engine.cycle()).pull.applied).toBe(0);
    expect((await a.engine.push()).pushed).toBe(0);
    expect(transport.entries()).toEqual(before);
    expect(await b.db.select("SELECT * FROM sync_dirty WHERE tbl IN ('objects', 'object_docs')")).toEqual([]);
  });

  it('a second pull applies over the marks the first pull left', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'One', DOC);
    await a.engine.push();
    await b.engine.pull();

    await a.db.execute("UPDATE objects SET title = 'Two' WHERE id = 'o1'");
    await a.engine.push();
    await b.engine.pull();

    expect(await objectRows(b.db, 'o1')).toMatchObject([{ title: 'Two' }]);
  });

  it('an edit made while a push is in flight is pushed next time', async () => {
    let edit: (() => Promise<void>) | null = null;
    const { a, b } = await setup((t) => ({
      ...t,
      push: async (device, changes) => {
        const result = await t.push(device, changes);
        await edit?.();
        edit = null;
        return result;
      },
    }));
    await createObject(a.db, 'o1', 'Sent', DOC);
    edit = () => a.db.execute("UPDATE objects SET title = 'Typed meanwhile' WHERE id = 'o1'");

    await a.engine.push();
    expect((await a.engine.push()).pushed).toBe(1);
    await b.engine.pull();

    expect(await objectRows(b.db, 'o1')).toMatchObject([{ title: 'Typed meanwhile' }]);
  });

  it('rows apply parents first whatever order the server holds them in', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Old title', DOC);
    await a.engine.push();
    await a.db.execute("UPDATE objects SET title = 'New title' WHERE id = 'o1'");
    await a.engine.push(); // the object's entry is now newer than its doc's

    const report = await b.engine.pull();

    expect(report.unapplied).toEqual([]);
    expect(await docRows(b.db, 'o1')).toHaveLength(1);
  });

  it('a failing write stops the pull without moving the cursor', async () => {
    const { keys, transport, a } = await setup();
    const db = createTestClient();
    await runMigrations(db);
    let failing = true;
    const flaky: SqlClient = {
      select: (sql, params) => db.select(sql, params),
      execute: async (sql, params) => {
        if (failing && sql.includes('INSERT INTO "objects"')) throw new Error('database is locked');
        return db.execute(sql, params);
      },
    };
    const engine = createSyncEngine({ db: flaky, transport, keys, deviceId: 'web', blobs: true });
    await createObject(a.db, 'o1', 'Hi', DOC);
    await a.engine.push();

    await expect(engine.pull()).rejects.toThrow('database is locked');
    expect(await db.select("SELECT * FROM sync_meta WHERE key = 'last_pulled_rev'")).toEqual([]);

    failing = false;
    expect((await engine.pull()).unapplied).toEqual([]);
    expect(await objectRows(db, 'o1')).toHaveLength(1);
  });

  it('a delete reaches the other side, with its doc', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Doomed', DOC);
    await a.engine.cycle();
    await b.engine.cycle();
    expect(await docRows(b.db, 'o1')).toHaveLength(1);

    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await a.engine.cycle();
    await b.engine.cycle();

    expect(await objectRows(b.db, 'o1')).toEqual([]);
    expect(await docRows(b.db, 'o1')).toEqual([]);
    expect((await b.engine.push()).pushed).toBe(0);
    expect(await b.db.select("SELECT * FROM sync_dirty WHERE tbl IN ('objects', 'object_docs')")).toEqual([]);
  });

  it('an object restored from the Trash after its delete synced comes back on the other side, with its doc and image', async () => {
    const { a, b } = await setup();
    const trash = createTrashRepo(a.db);
    await addAttachment(a.db, 'img1', 'AAEC');
    await createObject(a.db, 'o1', 'Harbor', JSON.stringify({ type: 'doc', content: [{ type: 'image', attrs: { attachmentId: 'img1' } }] }));
    await a.engine.cycle();
    await b.engine.cycle();

    await trash.moveToTrash('o1', ['img1']);
    await a.db.execute("DELETE FROM attachments WHERE id = 'img1'");
    await a.engine.cycle();
    await b.engine.cycle();
    expect(await objectRows(b.db, 'o1')).toEqual([]);

    expect(await trash.restore('o1', 'builtin-type-page')).toBe('restored');
    await converge(a, b);

    expect(await objectRows(b.db, 'o1')).toEqual(await objectRows(a.db, 'o1'));
    expect(await docRows(b.db, 'o1')).toEqual(await docRows(a.db, 'o1'));
    expect(await b.db.select("SELECT id, data FROM attachments WHERE id = 'img1'")).toEqual([{ id: 'img1', data: 'AAEC' }]);
  });

  it('composite-key rows sync', async () => {
    const { a, b } = await setup();
    const habit = 'h "1" é🙂\n';
    const checkin = (db: SqlClient) =>
      db.select('SELECT * FROM habit_checkins WHERE day = ? AND habit_id = ?', ['2026-11-07', habit]);
    await a.db.execute("INSERT INTO habit_checkins(day, habit_id, created_at) VALUES ('2026-11-07', ?, 't0')", [habit]);

    await a.engine.cycle();
    await b.engine.cycle();
    expect(await checkin(b.db)).toHaveLength(1);
    expect(await checkin(b.db)).toEqual(await checkin(a.db));
    expect((await b.engine.push()).pushed).toBe(0);

    await a.db.execute("DELETE FROM habit_checkins WHERE day = '2026-11-07' AND habit_id = ?", [habit]);
    await a.engine.cycle();
    await b.engine.cycle();
    expect(await checkin(b.db)).toEqual([]);
  });

  it('rows made only of key columns sync', async () => {
    const { a, b } = await setup();
    const tagged = (db: SqlClient) => db.select("SELECT * FROM object_tags WHERE object_id = 'o1'");
    await createObject(a.db, 'o1', 'Tagged', DOC);
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await a.db.execute("INSERT INTO object_tags(object_id, tag_id) VALUES ('o1', 't1')");

    await a.engine.cycle();
    await b.engine.cycle();
    expect(await tagged(b.db)).toEqual([{ object_id: 'o1', tag_id: 't1' }]);
    expect((await b.engine.push()).pushed).toBe(0);

    await a.db.execute("DELETE FROM object_tags WHERE object_id = 'o1'");
    await a.engine.cycle();
    await b.engine.cycle();
    expect(await tagged(b.db)).toEqual([]);
  });

  it('a damaged entry is skipped, the rest applies', async () => {
    const { keys, transport, a, b } = await setup();
    await createObject(a.db, 'o1', 'Fine', DOC);
    await createObject(a.db, 'o2', 'Broken');
    await a.engine.push();
    const damagedId = await rowIdOf(keys, 'objects', 'o2');
    transport.corrupt(damagedId);

    const report = await b.engine.pull();

    expect(report.damaged).toEqual([damagedId]);
    expect(await objectRows(b.db, 'o1')).toHaveLength(1);
    expect(await docRows(b.db, 'o1')).toHaveLength(1);
    expect(await objectRows(b.db, 'o2')).toEqual([]);
    expect(report.lastRev).toBe((await transport.rev()).rev);
    expect(await b.engine.pull()).toEqual({ applied: 0, damaged: [], unapplied: [], outdated: [], lastRev: report.lastRev });
  });

  it('an entry from a higher epoch stops the pull', async () => {
    const { keys, transport, a, b } = await setup();
    await createObject(a.db, 'o1', 'Same page', DOC);
    await a.engine.push();
    await pushTagAs(keys, transport, 'newer-app', SYNC_EPOCH + 1, { id: 't9', name: 'Future', created_at: 't0', color: null });

    await expect(b.engine.pull()).rejects.toBeInstanceOf(SchemaMismatchError);

    expect(await objectRows(b.db, 'o1')).toEqual([]);
    expect(await tagRows(b.db, 't9')).toEqual([]);
    expect(await b.db.select("SELECT * FROM sync_meta WHERE key = 'last_pulled_rev'")).toEqual([]);
  });

  it('an entry from a higher epoch stops the pull whatever its shape', async () => {
    const shapes: Omit<RowPayload, 'epoch'>[] = [
      { tbl: 'labels', pk: encodePk(['l1']), op: 'upsert', row: { id: 'l1', name: 'Renamed table' } },
      { tbl: 'tags', pk: encodePk(['t9', 'x']), op: 'upsert', row: { id: 't9', kind: 'x', name: 'Reshaped key' } },
    ];
    for (const shape of shapes) {
      const { keys, transport, a, b } = await setup();
      await createObject(a.db, 'o1', 'Same page', DOC);
      await a.engine.push();
      await pushAs(keys, transport, 'newer-app', { ...shape, epoch: SYNC_EPOCH + 1 });

      await expect(b.engine.pull()).rejects.toBeInstanceOf(SchemaMismatchError);

      expect(await objectRows(b.db, 'o1')).toEqual([]);
      expect(await b.db.select("SELECT * FROM sync_meta WHERE key = 'last_pulled_rev'")).toEqual([]);
    }
  });

  it('every entry this version writes is from an epoch Annoto 0.2.x refuses (it reads epoch 1 only)', async () => {
    const { keys, transport, a } = await setup();
    await createObject(a.db, 'o1', 'Table inside', DOC);
    await a.engine.push();

    const entry = (await transport.row(await rowIdOf(keys, 'object_docs', 'o1')))!;
    const payload = await openRow(keys, entry.rowId, fromB64(entry.ciphertext!));
    expect(payload?.epoch).toBeGreaterThan(1);
  });

  it("an older version's entries still apply here", async () => {
    const { keys, transport, b } = await setup();
    await pushTagAs(keys, transport, 'v0.2-app', OLDEST_EPOCH, { id: 't9', name: 'From 0.2', created_at: 't0', color: null });

    const report = await b.engine.pull();

    expect(report.outdated).toEqual([]);
    expect(await tagRows(b.db, 't9')).toEqual([expect.objectContaining({ name: 'From 0.2' })]);
  });

  it('a device behind a newer epoch never writes its edit over the newer note: sync stops, the server keeps it', async () => {
    const { keys, transport, a, b } = await setup();
    await createObject(a.db, 'o1', 'Plan', DOC);
    await a.engine.push();
    await b.engine.pull();
    const id = await rowIdOf(keys, 'object_docs', 'o1');
    const newer = JSON.stringify({ type: 'doc', content: [{ type: 'futureTable', content: [{ type: 'text', text: 'Q1' }] }] });
    await pushAs(keys, transport, 'newer-app', {
      tbl: 'object_docs', pk: encodePk(['o1']), op: 'upsert', row: { object_id: 'o1', doc: newer, updated_at: 't1' }, epoch: SYNC_EPOCH + 1,
    });
    const before = await transport.row(id);
    // What an older editor saves after opening a note it cannot read: the note emptied.
    await b.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't2' WHERE object_id = 'o1'", [JSON.stringify({ type: 'doc', content: [] })]);

    await expect(b.engine.cycle()).rejects.toBeInstanceOf(SchemaMismatchError);

    expect(await transport.row(id)).toEqual(before);
    expect(await dirtyFor(b.db, 'o1')).toContain('object_docs');
  });

  it('an entry for a table this device does not know is held, never damaged', async () => {
    const { keys, transport, a, b } = await setup();
    await createObject(a.db, 'o1', 'Fine', DOC);
    await a.engine.push();
    const row = { id: 'f1', name: 'From a newer app' };
    const id = await pushAs(keys, transport, 'newer-app', { tbl: 'future_table', pk: encodePk(['f1']), op: 'upsert', row, epoch: SYNC_EPOCH });

    const report = await b.engine.pull();

    expect(report.damaged).toEqual([]);
    expect(report.lastRev).toBe((await transport.rev()).rev);
    expect(await objectRows(b.db, 'o1')).toHaveLength(1);
    expect(await unappliedIds(b.db)).toEqual([id]);
    // Kept on the list, so it applies once an update of this device knows the table.
    expect((await b.engine.pull()).damaged).toEqual([]);
    expect(await unappliedIds(b.db)).toEqual([id]);
  });

  it('a pull that applied everything stamps pulled_all_at; one that left an entry waiting does not', async () => {
    const { keys, transport, a, b } = await setup();
    const pulledAll = async () => (await b.db.select<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'pulled_all_at'"))[0]?.value ?? null;
    await createObject(a.db, 'o1', 'Fine', DOC);
    await a.engine.push();
    await b.engine.pull();
    expect(await pulledAll()).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    await b.db.execute("DELETE FROM sync_meta WHERE key = 'pulled_all_at'");
    await pushAs(keys, transport, 'newer-app', { tbl: 'future_table', pk: encodePk(['f1']), op: 'upsert', row: { id: 'f1' }, epoch: SYNC_EPOCH });
    await b.engine.pull();
    expect(await pulledAll()).toBeNull(); // the attachment sweep waits: what is held may use an attachment
  });

  it('a held entry is not fetched again by later pulls of the same build, only after an update (M5)', async () => {
    const { keys, transport, b } = await setup();
    const id = await pushAs(keys, transport, 'newer-app', { tbl: 'future_table', pk: encodePk(['f1']), op: 'upsert', row: { id: 'f1' }, epoch: SYNC_EPOCH });
    await b.engine.pull();
    const fetched: string[] = [];
    const counting: SyncTransport = { ...transport, row: (rowId, signal) => (fetched.push(rowId), transport.row(rowId, signal)) };
    const engine = (heldSignature?: string) => createSyncEngine({ db: b.db, transport: counting, keys, deviceId: 'phone', blobs: true, heldSignature });

    expect((await engine().pull()).damaged).toEqual([]);
    expect(fetched).toEqual([]);
    expect(await unappliedIds(b.db)).toEqual([id]);

    await engine('a newer build').pull();
    expect(fetched).toEqual([id]);
    expect(await unappliedIds(b.db)).toEqual([id]);
  });

  it('a cascaded delete whose parent table this device does not know is held', async () => {
    const { keys, transport, a, b } = await setup();
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await a.engine.cycle();
    await b.engine.cycle();
    const cascadeOf = { tbl: 'future_table', pk: encodePk(['f1']) };
    const id = await pushAs(keys, transport, 'newer-app', { tbl: 'tags', pk: encodePk(['t1']), op: 'delete', row: null, epoch: SYNC_EPOCH, cascadeOf });

    const report = await b.engine.pull();

    expect(report.damaged).toEqual([]);
    expect(await tagRows(b.db, 't1')).toHaveLength(1);
    expect(await unappliedIds(b.db)).toEqual([id]);
  });

  it('an entry from before the oldest epoch read here is held and its device reported', async () => {
    const { keys, transport, a, b } = await setup();
    await createObject(a.db, 'o1', 'Fine', DOC);
    await a.engine.push();
    const oldId = await pushTagAs(keys, transport, 'older-app', OLDEST_EPOCH - 1, { id: 't9', name: 'Past', created_at: 't0' });

    const report = await b.engine.pull();

    expect(report.outdated).toEqual(['older-app']);
    expect(await objectRows(b.db, 'o1')).toHaveLength(1);
    expect(await tagRows(b.db, 't9')).toEqual([]);
    expect(await unappliedIds(b.db)).toEqual([oldId]);
    // Held, not dropped, and still reported, until that device sends the row from this epoch.
    expect((await b.engine.pull()).outdated).toEqual(['older-app']);
    expect(await tagRows(b.db, 't9')).toEqual([]);
    expect(await unappliedIds(b.db)).toEqual([oldId]);
  });

  it('an edit to a column the entry lacks, saved while it applies, still goes out', async () => {
    const { keys, transport, a } = await setup();
    let typing = false;
    const b = await newerDevice(keys, transport, 'phone', (raw) => ({
      select: (sql, params) => raw.select(sql, params),
      execute: async (sql, params) => {
        await raw.execute(sql, params);
        // The app saves z right after the pulled write lands, before the engine reads the row back.
        if (typing && sql.startsWith('INSERT INTO "tags"')) {
          typing = false;
          await raw.execute("UPDATE tags SET z = 'typed' WHERE id = 't1'");
        }
      },
    }));
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await a.engine.cycle();
    await b.engine.cycle();
    await a.db.execute("UPDATE tags SET name = 'Work' WHERE id = 't1'");
    await a.engine.cycle();

    typing = true;
    await b.engine.pull();
    expect(typing).toBe(false);

    expect(await tagRows(b.db, 't1')).toMatchObject([{ name: 'Work', z: 'typed' }]);
    expect(await aheadFor(b.db, 't1')).toEqual(['tags']);
    expect((await b.engine.push()).rejected).toEqual([]);
    const c = await newerDevice(keys, transport, 'tablet');
    await c.engine.pull();
    expect(await tagRows(c.db, 't1')).toMatchObject([{ name: 'Work', z: 'typed' }]);
  });

  it('a push gone stale on an entry from before the oldest epoch read here is rejected, not merged', async () => {
    const { keys, transport, a, b } = await setup();
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await a.engine.cycle();
    await b.engine.cycle();
    const id = await pushTagAs(keys, transport, 'older-app', OLDEST_EPOCH - 1, { id: 't1', name: 'Past', created_at: 't0' });
    await b.db.execute("UPDATE tags SET name = 'Mine' WHERE id = 't1'");

    expect((await b.engine.push()).rejected).toEqual([id]);

    expect(await tagRows(b.db, 't1')).toMatchObject([{ name: 'Mine' }]);
    expect(await dirtyFor(b.db, 't1')).toEqual(['tags']);
  });

  it('a device with an extra column syncs with one without it', async () => {
    const { a, b } = await setup();
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await a.engine.cycle();
    await b.engine.cycle();
    await b.db.execute("ALTER TABLE tags ADD COLUMN z TEXT DEFAULT 'x'");
    await b.db.execute("UPDATE tags SET z = 'keep' WHERE id = 't1'");

    await a.db.execute("UPDATE tags SET name = 'Work' WHERE id = 't1'");
    await a.engine.cycle();
    await b.engine.cycle(); // b's edit goes stale on the rename and merges with it

    expect(await tagRows(b.db, 't1')).toMatchObject([{ name: 'Work', z: 'keep' }]);
    expect(await tagRows(a.db, 't1')).toMatchObject([{ name: 'Work' }]);

    // An edit made on a, pulled by b with nothing of its own to merge: a carried z along, so z stays, and nothing
    // echoes back on either side.
    await a.engine.cycle();
    await a.db.execute("UPDATE tags SET color = 'red' WHERE id = 't1'");
    await a.engine.cycle();
    await b.engine.cycle();

    expect(await tagRows(b.db, 't1')).toMatchObject([{ name: 'Work', color: 'red', z: 'keep' }]);
    expect((await b.engine.push()).pushed).toBe(0);
    await a.engine.cycle();
    expect((await a.engine.push()).pushed).toBe(0);
    expect(await tagRows(a.db, 't1')).toEqual([{ id: 't1', name: 'Work', created_at: 't0', color: 'red' }]);
  });

  it('a newer column survives an older device editing the row, whichever device pulls first', async () => {
    for (const freshFirst of [false, true]) {
      const { keys, transport, a } = await setup();
      const b = await newerDevice(keys, transport, 'phone');
      await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
      await converge(a, b);
      await b.db.execute("UPDATE tags SET z = 'keep' WHERE id = 't1'");
      await b.engine.push();
      await a.engine.cycle();
      await a.db.execute("UPDATE tags SET color = 'red' WHERE id = 't1'");
      await a.engine.push();

      // A device installed fresh on the newer version pulls before b sees a's edit, or after.
      const c = await newerDevice(keys, transport, 'tablet');
      for (const d of freshFirst ? [c, b] : [b, c]) await d.engine.pull();
      expect(await tagRows(c.db, 't1')).toMatchObject([{ name: 'Home', color: 'red', z: 'keep' }]);
      await c.db.execute("UPDATE tags SET name = 'Work' WHERE id = 't1'");
      await converge(a, b, c);

      for (const d of [b, c]) expect(await tagRows(d.db, 't1')).toMatchObject([{ name: 'Work', color: 'red', z: 'keep' }]);
      expect(await tagRows(a.db, 't1')).toEqual([{ id: 't1', name: 'Work', created_at: 't0', color: 'red' }]);
    }
  });

  it('an older edit pulled together with the newer change it carries keeps that change, on every device', async () => {
    const { keys, transport, a } = await setup();
    const b = await newerDevice(keys, transport, 'phone');
    const c = await newerDevice(keys, transport, 'tablet');
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await converge(a, b, c);
    await b.db.execute("UPDATE tags SET z = 'keep' WHERE id = 't1'");
    await b.engine.push();
    await a.engine.pull();
    await a.db.execute("UPDATE tags SET color = 'red' WHERE id = 't1'");
    await a.engine.push();

    await c.engine.pull(); // offline until now: b's change and a's newer edit arrive in one pull

    expect(await zOf(c)).toEqual(['keep']);
    expect((await c.engine.push()).pushed).toBe(0);
    await converge(a, b, c);
    const fresh = await newerDevice(keys, transport, 'fresh');
    await fresh.engine.pull();
    for (const d of [b, c, fresh]) expect(await zOf(d)).toEqual(['keep']);
  });

  it('a fresh newer device gets a newer column an older device carried', async () => {
    const { keys, transport, a } = await setup();
    const b = await newerDevice(keys, transport, 'phone');
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await converge(a, b);
    await b.db.execute("UPDATE tags SET z = 'keep' WHERE id = 't1'");
    await b.engine.push();
    await a.engine.pull();
    await a.db.execute("UPDATE tags SET color = 'red' WHERE id = 't1'");
    await a.engine.push();

    const c = await newerDevice(keys, transport, 'tablet');
    await c.engine.pull(); // before b has seen a's edit

    expect(await zOf(c)).toEqual(['keep']);
    await converge(a, b, c);
    const fresh = await newerDevice(keys, transport, 'fresh');
    await fresh.engine.pull();
    for (const d of [b, c, fresh]) expect(await zOf(d)).toEqual(['keep']);
  });

  it('an entry without a newer column leaves the value an older device carries, pulled or merged', async () => {
    const { keys, transport, a } = await setup();
    const b = await newerDevice(keys, transport, 'phone');
    const freshTag = async (deviceId: string) => {
      const d = await newerDevice(keys, transport, deviceId);
      await d.engine.pull();
      return tagRows(d.db, 't1');
    };
    // A writer that knows no z and carries none.
    const other = (name: string, color: string | null) => ({ id: 't1', name, created_at: 't0', color });
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await converge(a, b);
    await b.db.execute("UPDATE tags SET z = 'keep' WHERE id = 't1'");
    await b.engine.push();
    await a.engine.pull(); // a carries z = 'keep'

    // Pulled: the entry lacks z, so z is unchanged by it, and a still carries 'keep'.
    await pushTagAs(keys, transport, 'other', SYNC_EPOCH, other('Other', null));
    await a.engine.pull();
    await a.db.execute("UPDATE tags SET color = 'red' WHERE id = 't1'");
    await a.engine.push();
    expect(await freshTag('fresh-1')).toMatchObject([{ name: 'Other', color: 'red', z: 'keep' }]);

    // Merged: a's push goes stale on an entry lacking z; the merge leaves z unchanged, so a still carries 'keep'.
    await pushTagAs(keys, transport, 'other', SYNC_EPOCH, other('Third', 'red'));
    await a.db.execute("UPDATE tags SET color = 'blue' WHERE id = 't1'");
    expect(await a.engine.push()).toMatchObject({ merged: 1, rejected: [] });
    expect(await freshTag('fresh-2')).toMatchObject([{ name: 'Third', color: 'blue', z: 'keep' }]);
  });

  it('an older device updated to a version with the carried column keeps its value, pushed or merged', async () => {
    for (const stale of [false, true]) {
      const { keys, transport, a } = await setup();
      const b = await newerDevice(keys, transport, 'phone');
      await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
      await converge(a, b);
      await b.db.execute("UPDATE tags SET z = 'keep' WHERE id = 't1'");
      await b.engine.push();
      await a.engine.pull(); // a carries z = 'keep'

      // a is updated: the new version's migration adds z, and runMigrations ends by absorbing what a carried.
      await a.db.execute("ALTER TABLE tags ADD COLUMN z TEXT DEFAULT 'x'");
      await runMigrations(a.db);
      expect(await zOf(a)).toEqual(['keep']);
      if (stale) {
        await b.db.execute("UPDATE tags SET name = 'Work' WHERE id = 't1'");
        await b.engine.push();
      }
      await a.db.execute("UPDATE tags SET color = 'red' WHERE id = 't1'");
      expect(await a.engine.push()).toMatchObject({ pushed: 1, merged: stale ? 1 : 0, rejected: [] });

      await converge(a, b);
      const fresh = await newerDevice(keys, transport, 'fresh');
      await fresh.engine.pull();
      const name = stale ? 'Work' : 'Home';
      for (const d of [a, b, fresh]) expect(await tagRows(d.db, 't1')).toMatchObject([{ name, color: 'red', z: 'keep' }]);
    }
  });

  it('creating a vault keeps the column snapshot, so an update still absorbs what the device carried', async () => {
    const snapshot = async (db: SqlClient) =>
      (await db.select<{ value: string }>('SELECT value FROM sync_meta WHERE key = ?', [SYNCED_COLUMNS_KEY]))[0]?.value;
    const transport = await kind.open();
    const db = createTestClient();
    await runMigrations(db);
    await db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    const before = await snapshot(db);
    expect(before).toBeDefined();

    // The snapshot describes this database's schema, not what it agreed with a vault, so a new vault keeps it.
    const { keys } = await createSyncVault(db, transport, 'correct horse battery staple', CHEAP_KDF);
    expect(await snapshot(db)).toBe(before);

    const a: Device = { db, engine: createSyncEngine({ db, transport, keys, deviceId: 'mac', blobs: true }) };
    const b = await newerDevice(keys, transport, 'phone');
    await converge(a, b);
    await b.db.execute("UPDATE tags SET z = 'keep' WHERE id = 't1'");
    await b.engine.push();
    await a.engine.pull(); // a carries z = 'keep'

    // a never booted between creating the vault and the update (the app stays open; the updater relaunches it).
    await a.db.execute("ALTER TABLE tags ADD COLUMN z TEXT DEFAULT 'x'");
    await runMigrations(a.db);
    expect(await zOf(a)).toEqual(['keep']);
    await a.db.execute("UPDATE tags SET color = 'red' WHERE id = 't1'");
    expect(await a.engine.push()).toMatchObject({ pushed: 1, rejected: [] });

    await converge(a, b);
    const fresh = await newerDevice(keys, transport, 'fresh');
    await fresh.engine.pull();
    for (const d of [a, b, fresh]) expect(await tagRows(d.db, 't1')).toMatchObject([{ color: 'red', z: 'keep' }]);
  });

  it('a row edited before the update takes the carried value and still sends its edit', async () => {
    const { keys, transport, a } = await setup();
    const b = await newerDevice(keys, transport, 'phone');
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await converge(a, b);
    await b.db.execute("UPDATE tags SET z = 'keep' WHERE id = 't1'");
    await b.engine.push();
    await a.engine.pull();
    await a.db.execute("UPDATE tags SET color = 'red' WHERE id = 't1'"); // not sent before the update

    await a.db.execute("ALTER TABLE tags ADD COLUMN z TEXT DEFAULT 'x'");
    await runMigrations(a.db);

    expect(await tagRows(a.db, 't1')).toMatchObject([{ color: 'red', z: 'keep' }]);
    expect(await dirtyFor(a.db, 't1')).toEqual(['tags']);
    expect(await a.engine.push()).toMatchObject({ pushed: 1, rejected: [] });
    await converge(a, b);
    const fresh = await newerDevice(keys, transport, 'fresh');
    await fresh.engine.pull();
    for (const d of [b, fresh]) expect(await tagRows(d.db, 't1')).toMatchObject([{ color: 'red', z: 'keep' }]);
  });

  it('an older device unlinking and relinking a tag leaves a newer column as P2-R7 accepts', async () => {
    const { keys, transport, a } = await setup();
    const b = await newerDevice(keys, transport, 'phone');
    const withW = async (d: Device) => d.db.execute("ALTER TABLE object_tags ADD COLUMN w TEXT DEFAULT 'x'");
    const w = async (d: Device) => (await d.db.select<{ w: unknown }>("SELECT w FROM object_tags WHERE object_id = 'o1'")).map((r) => r.w);
    await withW(b);
    await createObject(a.db, 'o1', 'Tagged', DOC);
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await a.db.execute("INSERT INTO object_tags(object_id, tag_id) VALUES ('o1', 't1')");
    await converge(a, b);
    await b.db.execute("UPDATE object_tags SET w = 'keep' WHERE object_id = 'o1'");
    await b.engine.push();
    await a.engine.pull(); // a carries w = 'keep'
    // a unlinks and relinks; b does not pull in between. The unlink ends the row a carried w for, so the relink
    // goes out without w.
    await a.db.execute("DELETE FROM object_tags WHERE object_id = 'o1'");
    await a.engine.push();
    await a.db.execute("INSERT INTO object_tags(object_id, tag_id) VALUES ('o1', 't1')");
    await a.engine.push();

    await converge(a, b);

    // Accepted as is (ruling P2-R7, concern 3): b never saw the unlink and keeps its w, as an absent column leaves a
    // row's value unchanged, while a device that pulls the relinked row fresh takes the default. Nothing echoes.
    const fresh = await newerDevice(keys, transport, 'fresh');
    await withW(fresh);
    await converge(a, b, fresh);
    expect(await w(b)).toEqual(['keep']);
    expect(await w(fresh)).toEqual(['x']);
  });

  it('an older device merging over a newer column changed meanwhile ends with the newer value', async () => {
    const { keys, transport, a } = await setup();
    const b = await newerDevice(keys, transport, 'phone');
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    await converge(a, b);
    await b.db.execute("UPDATE tags SET z = 'keep' WHERE id = 't1'");
    await b.engine.push();
    await a.engine.pull(); // a carries z = 'keep'
    await b.db.execute("UPDATE tags SET z = 'new' WHERE id = 't1'");
    await b.engine.push();
    await a.db.execute("UPDATE tags SET color = 'red' WHERE id = 't1'");

    expect(await a.engine.push()).toMatchObject({ merged: 1, rejected: [] });

    await converge(a, b);
    const fresh = await newerDevice(keys, transport, 'fresh');
    await fresh.engine.pull();
    for (const d of [b, fresh]) expect(await tagRows(d.db, 't1')).toMatchObject([{ color: 'red', z: 'new' }]);
  });

  it('a local unpushed edit is not overwritten by a pull', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Start', DOC);
    await a.engine.cycle();
    await b.engine.cycle();

    await b.db.execute("UPDATE objects SET title = 'B' WHERE id = 'o1'");
    await a.db.execute("UPDATE objects SET title = 'A' WHERE id = 'o1'");
    await a.engine.push();
    await b.engine.pull();

    expect(await objectRows(b.db, 'o1')).toMatchObject([{ title: 'B' }]);
  });

  it('a pulled delete keeps an object whose doc was edited here', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Shared', DOC);
    await a.engine.cycle();
    await b.engine.cycle();
    const edited = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'b' }] }] });
    await b.db.execute("UPDATE object_docs SET doc = ? WHERE object_id = 'o1'", [edited]);
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await a.engine.push();

    await b.engine.pull();

    expect(await objectRows(b.db, 'o1')).toHaveLength(1);
    expect(await docRows(b.db, 'o1')).toMatchObject([{ doc: edited }]);
    expect(await dirtyFor(b.db, 'o1')).toEqual(['object_docs', 'objects']);
    expect(await aheadFor(b.db, 'o1')).toEqual(['object_docs', 'objects']);

    // The push goes stale on both tombstones and takes the object and its doc back (update wins, Task 8).
    expect((await b.engine.push()).rejected).toEqual([]);
    expect(await dirtyFor(b.db, 'o1')).toEqual([]);
    expect(await aheadFor(b.db, 'o1')).toEqual([]);
    await a.engine.pull();
    expect(await objectRows(a.db, 'o1')).toEqual(await objectRows(b.db, 'o1'));
    expect(await docRows(a.db, 'o1')).toMatchObject([{ doc: edited }]);
  });

  it('a pulled delete of an object edited here keeps its doc too', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'Shared', DOC);
    await a.engine.cycle();
    await b.engine.cycle();
    await b.db.execute("UPDATE objects SET title = 'Edited on b' WHERE id = 'o1'");
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await a.engine.push();

    await b.engine.pull();

    expect(await objectRows(b.db, 'o1')).toMatchObject([{ title: 'Edited on b' }]);
    expect(await docRows(b.db, 'o1')).toMatchObject([{ doc: DOC }]);
    expect(await dirtyFor(b.db, 'o1')).toEqual(['object_docs', 'objects']);
    expect(await aheadFor(b.db, 'o1')).toEqual(['object_docs', 'objects']);

    expect((await b.engine.push()).rejected).toEqual([]);
    await a.engine.pull();
    expect(await objectRows(a.db, 'o1')).toMatchObject([{ title: 'Edited on b' }]);
    expect(await docRows(a.db, 'o1')).toMatchObject([{ doc: DOC }]);
  });

  it('a doc saved while a pulled note delete applies is kept, on both devices', async () => {
    const { keys, transport, a } = await setup();
    const raw = createTestClient();
    await runMigrations(raw);
    const edited = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'typed' }] }] });
    let typing = false;
    const db: SqlClient = {
      select: (sql, params) => raw.select(sql, params),
      execute: async (sql, params) => {
        // The editor saves the open doc (ObjectDocRepo.save) just before the pull deletes its note.
        if (typing && sql.startsWith('DELETE FROM "objects"')) {
          typing = false;
          await raw.execute(
            `INSERT INTO object_docs (object_id, doc, updated_at) VALUES ('o1', ?, 't1')
             ON CONFLICT(object_id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at
             WHERE object_docs.doc IS NOT excluded.doc`,
            [edited],
          );
        }
        return raw.execute(sql, params);
      },
    };
    const b: Device = { db, engine: createSyncEngine({ db, transport, keys, deviceId: 'phone', blobs: true }) };
    await createObject(a.db, 'o1', 'Shared', DOC);
    await a.engine.cycle();
    await b.engine.cycle();
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await a.engine.cycle();

    typing = true;
    await b.engine.cycle();
    expect(typing).toBe(false);
    for (let i = 0; i < 2; i++) for (const d of [b, a]) await d.engine.cycle();

    for (const d of [a, b]) {
      expect(await objectRows(d.db, 'o1')).toMatchObject([{ title: 'Shared' }]);
      expect(await docRows(d.db, 'o1')).toMatchObject([{ doc: edited }]);
    }
    expect(await dirtyFor(b.db, 'o1')).toEqual([]);
  });

  it('a pulled note delete still applies over the marks an earlier pull left on what it cascades to', async () => {
    const { keys, transport, a, b } = await setup();
    const db = createTestClient();
    await runMigrations(db);
    const c: Device = { db, engine: createSyncEngine({ db, transport, keys, deviceId: 'tablet', blobs: true }) };
    const tagged = (d: Device) => d.db.select("SELECT * FROM object_tags WHERE object_id = 'o1'");
    await createObject(a.db, 'o1', 'Doomed', DOC);
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Home', 't0')");
    for (const d of [a, b, c]) await d.engine.cycle();
    await c.db.execute("INSERT INTO object_tags(object_id, tag_id) VALUES ('o1', 't1')");
    await c.engine.push();
    await b.engine.pull(); // the tag link arrives, and stays marked dirty until b pushes
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'"); // a never saw the link: no tombstone for it
    await a.engine.push();

    await b.engine.pull();

    expect(await objectRows(b.db, 'o1')).toEqual([]);
    expect(await docRows(b.db, 'o1')).toEqual([]);
    expect(await tagged(b)).toEqual([]);
    expect(await aheadFor(b.db, 'o1')).toEqual([]);
    // Nothing brings the note back: b's push leaves it alone, and a stays without it.
    await b.engine.push();
    expect(await dirtyFor(b.db, 'o1')).toEqual([]);
    await a.engine.pull();
    expect(await objectRows(a.db, 'o1')).toEqual([]);
    expect(await docRows(a.db, 'o1')).toEqual([]);
  });

  it('a remote change skipped for a local edit is not stranded when the edit is undone', async () => {
    const { a, b } = await setup();
    await createObject(a.db, 'o1', 'T', DOC);
    await a.engine.cycle();
    await b.engine.cycle();
    await b.db.execute("UPDATE objects SET title = 'B' WHERE id = 'o1'");
    await a.db.execute("UPDATE objects SET title = 'A' WHERE id = 'o1'");
    await a.engine.push();
    await b.engine.pull();
    await b.db.execute("UPDATE objects SET title = 'T' WHERE id = 'o1'");

    const report = await b.engine.push();

    // Sent with its old base, it went stale; the merge takes a's title, the only side that changed.
    expect(report).toMatchObject({ merged: 1, rejected: [] });
    expect(await objectRows(b.db, 'o1')).toMatchObject([{ title: 'A' }]);
    expect(await dirtyFor(b.db, 'o1')).toEqual([]);
  });

  it('a tag deleted and re-created with the same name arrives', async () => {
    const { a, b } = await setup();
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'Work', 't0')");
    await a.engine.cycle();
    await b.engine.cycle();
    await a.db.execute("DELETE FROM tags WHERE id = 't1'");
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t2', 'Work', 't1')");
    await a.engine.push();

    const report = await b.engine.pull();

    expect(report.unapplied).toEqual([]);
    expect(await b.db.select('SELECT id, name FROM tags')).toEqual([{ id: 't2', name: 'Work' }]);
  });

  it('a tag name taken locally is reported, not fatal', async () => {
    const { keys, a, b } = await setup();
    await a.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('tag-a', 'Work', 't0')");
    await b.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('tag-b', 'Work', 't0')");
    await createObject(a.db, 'o1', 'Other row', DOC);
    await a.engine.cycle();

    const report = await b.engine.pull();

    expect(report.unapplied).toEqual([await rowIdOf(keys, 'tags', 'tag-a')]);
    expect(await objectRows(b.db, 'o1')).toHaveLength(1);
    expect(await docRows(b.db, 'o1')).toHaveLength(1);
    expect(await b.db.select("SELECT * FROM sync_rows WHERE tbl = 'tags'")).toEqual([]);
  });

  it('a big first push goes out in several batches', async () => {
    const bodies: number[] = [];
    const { transport, a } = await setup((t) => ({
      ...t,
      push: (device, changes) => {
        bodies.push(byteLength(JSON.stringify({ device, changes })));
        return t.push(device, changes);
      },
    }));
    const data = 'x'.repeat(3 * 1024 * 1024);
    for (const id of ['at1', 'at2', 'at3']) await addAttachment(a.db, id, data);

    const report = await a.engine.push();

    expect(bodies.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...bodies)).toBeLessThanOrEqual(MAX_PUSH_BYTES);
    expect(report.rejected).toEqual([]);
    expect(transport.entries().filter((e) => e.blob)).toHaveLength(3);
  }, 30_000);

  it('an attachment over the batch cap goes out in a request of its own', async () => {
    const requests: { rowIds: string[]; bytes: number }[] = [];
    const { keys, transport, a } = await setup((t) => ({
      ...t,
      push: (device, changes) => {
        requests.push({ rowIds: changes.map((c) => c.rowId), bytes: byteLength(JSON.stringify({ device, changes })) });
        return t.push(device, changes);
      },
    }));
    await addAttachment(a.db, 'big', 'x'.repeat(MAX_PUSH_BYTES));
    const bigId = await rowIdOf(keys, 'attachments', 'big');

    const report = await a.engine.push();

    const carrying = requests.filter((r) => r.rowIds.includes(bigId));
    expect(carrying).toHaveLength(1);
    expect(carrying[0].rowIds).toEqual([bigId]);
    expect(carrying[0].bytes).toBeGreaterThan(MAX_PUSH_BYTES);
    expect(report.rejected).toEqual([]);
    expect(transport.entries().map((e) => e.rowId)).toContain(bigId);
    expect(await a.db.select("SELECT * FROM sync_dirty WHERE tbl = 'attachments'")).toEqual([]);
  }, 30_000);

  it('a long poll waiting on the vault answers when another device pushes', async () => {
    if (kind.name !== 'real server') return; // the in-memory transport answers at once, as a server without long polls
    const { transport, a } = await setup();
    const { rev } = await transport.rev();
    const waiting = transport.watch(rev);
    await createObject(a.db, 'o-live', 'Live', DOC);
    await a.engine.push();
    expect((await waiting).rev).toBeGreaterThan(rev);
  });

  it("an attachment's delete reaches a device that pulls without blob bodies (M4)", async () => {
    const { keys, transport, a } = await setup();
    await addAttachment(a.db, 'pic', 'AAAA');
    await a.engine.push();
    await a.db.execute("DELETE FROM attachments WHERE id = 'pic'");
    await a.engine.push();

    const id = await rowIdOf(keys, 'attachments', 'pic');
    const page = await transport.pull(0, 100, false);
    const forPic = page.changes.filter((c) => c.rowId === id);
    expect(forPic.at(-1)).toMatchObject({ blob: false });
    expect(forPic.at(-1)?.ciphertext).not.toBeNull();
  });

  it('an attachment over the server body cap is reported and stays dirty', async () => {
    const { keys, transport, a } = await setup();
    await addAttachment(a.db, 'huge', 'x'.repeat((MAX_BODY_BYTES * 3) / 4 + 1024));
    const hugeId = await rowIdOf(keys, 'attachments', 'huge');

    const report = await a.engine.push();

    expect(report.rejected).toEqual([hugeId]);
    expect(transport.entries().map((e) => e.rowId)).not.toContain(hugeId);
    expect(await a.db.select("SELECT * FROM sync_dirty WHERE tbl = 'attachments'")).toHaveLength(1);
  }, 60_000);

  it('many small rows go out in batches the server accepts and come back in pages', async () => {
    const batches: number[] = [];
    const { a, b } = await setup((t) => ({
      ...t,
      push: (device, changes) => {
        batches.push(changes.length);
        return t.push(device, changes);
      },
    }));
    const days = 5001;
    for (let i = 0; i < days; i++) {
      await a.db.execute("INSERT INTO habit_checkins(day, habit_id, created_at) VALUES (?, 'h1', 't0')", [`d${i}`]);
    }

    await a.engine.push();
    const report = await b.engine.pull();

    expect(batches.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...batches)).toBeLessThanOrEqual(5000);
    expect(await b.db.select('SELECT count(*) AS n FROM habit_checkins')).toEqual([{ n: days }]);
    expect(report.unapplied).toEqual([]);
  }, 30_000);

  it('reports applied rows to onApplied after the cursor moves', async () => {
    const { keys, transport, a } = await setup();
    const db = createTestClient();
    await runMigrations(db);
    const seen: { changes: unknown[]; cursor: unknown[] }[] = [];
    const engine = createSyncEngine({
      db, transport, keys, deviceId: 'web', blobs: true,
      onApplied: async (changes) => {
        seen.push({ changes, cursor: await db.select("SELECT value FROM sync_meta WHERE key = 'last_pulled_rev'") });
      },
    });
    await createObject(a.db, 'o1', 'Hi', DOC);
    await a.engine.push();

    await engine.pull();

    expect(seen).toHaveLength(1);
    expect(seen[0].changes).toEqual(
      expect.arrayContaining([
        { tbl: 'objects', pk: ['o1'] },
        { tbl: 'object_docs', pk: ['o1'] },
      ]),
    );
    expect(seen[0].cursor).toEqual([{ value: String((await transport.rev()).rev) }]);
  });
});

describe('fetch transport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends JSON with the login and reads a missing row as null', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/api/row/')) return new Response('null', { status: 404 });
      return new Response(JSON.stringify({ results: [], lastRev: 7 }), { status: 200 });
    });
    const t = createFetchTransport('https://sync.example/', 'Basic abc');

    expect(await t.row('a/b+c')).toBeNull();
    expect(await t.push('mac', [{ rowId: 'r', baseRev: 0, ciphertext: 'AAAA', blob: false }])).toEqual({
      results: [],
      lastRev: 7,
    });

    expect(calls[0].url).toBe('https://sync.example/api/row/a%2Fb%2Bc');
    expect(calls[1].url).toBe('https://sync.example/api/push');
    expect(calls[1].init.method).toBe('POST');
    expect(new Headers(calls[1].init.headers).get('Authorization')).toBe('Basic abc');
    expect(new Headers(calls[1].init.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      device: 'mac',
      changes: [{ rowId: 'r', baseRev: 0, ciphertext: 'AAAA', blob: false }],
    });
  });

  it('reads a 204 (the server holds no such vault or row) as null, as it does a 404 (P2-R23)', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    const t = createFetchTransport('https://sync.example');
    expect(await t.getVault()).toBeNull();
    expect(await t.row('r1')).toBeNull();
  });

  it('asks for pages without blobs and throws on an error answer with its text', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      if (url.includes('/api/pull')) return new Response(JSON.stringify({ changes: [], lastRev: 3, more: false }));
      return new Response('Bad request', { status: 400 });
    });
    const t = createFetchTransport('https://sync.example');

    expect(await t.pull(3, 500, false)).toEqual({ changes: [], lastRev: 3, more: false });
    await expect(t.rev()).rejects.toThrow(/400.*Bad request/);

    expect(urls[0]).toBe('https://sync.example/api/pull?since=3&limit=500&blobs=0');
  });
});
