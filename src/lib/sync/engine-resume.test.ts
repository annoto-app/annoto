// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import type { SqlClient } from '../db/SqlClient';
import { createVaultKeys, rowId, sealRow, toB64, type RowPayload, type VaultKeys } from './crypto';
import { SYNC_EPOCH } from './schemaVersion';
import { encodePk } from './tables';
import type { PullPage } from './protocol';
import type { SyncTransport } from './transport';
import { TEST_VAULTS, closeTestVaults, type TestVaultKind } from './testVaults';
import { SchemaMismatchError, createSyncEngine, type AppliedChange, type SyncEngine } from './engine';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const DOC = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello 🙂' }] }] });
const EDITED = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'b' }] }] });

/** What a device's transport saw of its pulls: the `since` of every call, and every page it got back. */
interface PullLog { sinces: number[]; pages: PullPage[] }

interface Device {
  db: SqlClient;
  engine: SyncEngine;
  log: PullLog;
  /** Every onApplied call, with the cursor stored when it came. */
  applied: { changes: AppliedChange[]; cursor: string | null }[];
  /** The pull call (from 1, over the device's life) that throws, as a dropped connection would; settable. */
  cut: { atCall?: number };
}

interface DeviceOptions {
  pullLimit?: number;
  /** The transport's nth pull call (from 1) throws, as a dropped connection would. */
  failPull?: number;
  /** Wraps the database the engine writes through. */
  wrapDb?: (db: SqlClient) => SqlClient;
  /** Called as the transport's nth pull call (from 1) goes out. */
  onPull?: (call: number) => void;
}

const cursorOf = async (db: SqlClient): Promise<string | null> =>
  (await db.select<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'last_pulled_rev'"))[0]?.value ?? null;
const unappliedIds = async (db: SqlClient): Promise<unknown> =>
  JSON.parse((await db.select<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'unapplied'"))[0]?.value ?? '[]');

/** A fresh vault of `kind`, and a way to add devices to it. */
async function vaultOn(kind: TestVaultKind) {
  const { keys, keyring } = await createVaultKeys('correct horse battery staple', CHEAP_KDF);
  const transport = await kind.open();
  await transport.putVault(keyring); // the server takes pushes for a vault only (P2-R24)
  async function device(deviceId: string, { pullLimit, failPull, wrapDb = (db) => db, onPull }: DeviceOptions = {}): Promise<Device> {
    const db = createTestClient();
    await runMigrations(db);
    const log: PullLog = { sinces: [], pages: [] };
    const applied: Device['applied'] = [];
    const cut = { atCall: failPull };
    const logged: SyncTransport = {
      ...transport,
      pull: async (since, limit, blobs) => {
        log.sinces.push(since);
        onPull?.(log.sinces.length);
        if (log.sinces.length === cut.atCall) throw new Error('Network connection lost');
        const page = await transport.pull(since, limit, blobs);
        log.pages.push(page);
        return page;
      },
    };
    const onApplied = async (changes: AppliedChange[]) => {
      applied.push({ changes, cursor: await cursorOf(db) });
    };
    const engine = createSyncEngine({ db: wrapDb(db), transport: logged, keys, deviceId, blobs: true, onApplied, pullLimit });
    return { db, engine, log, applied, cut };
  }
  return { keys, transport, device };
}

async function createObject(db: SqlClient, id: string, title: string, doc: string): Promise<void> {
  await db.execute(
    "INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES (?, 'builtin-type-page', ?, 't0', 't0')",
    [id, title],
  );
  await db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES (?, ?, 't0')", [id, doc]);
}

const addCheckin = (db: SqlClient, day: string) =>
  db.execute("INSERT INTO habit_checkins(day, habit_id, created_at) VALUES (?, 'h1', 't0')", [day]);
const checkins = (db: SqlClient) => db.select('SELECT * FROM habit_checkins ORDER BY day');
const checkinDays = async (db: SqlClient) =>
  (await db.select<{ day: string }>('SELECT day FROM habit_checkins ORDER BY day')).map((r) => r.day);
const objectRows = (db: SqlClient, id: string) => db.select('SELECT * FROM objects WHERE id = ?', [id]);
const docRows = (db: SqlClient, id: string) => db.select('SELECT * FROM object_docs WHERE object_id = ?', [id]);
const rowIdOf = (keys: VaultKeys, tbl: string, ...pk: unknown[]) => rowId(keys, tbl, encodePk(pk));
/** The index of the page that carried `id`; -1 when none did. */
const pageOf = (log: PullLog, id: string) => log.pages.findIndex((p) => p.changes.some((c) => c.rowId === id));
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

/** Pushes `payload` as a device on another app version would, under the rowId of its table and key. */
async function pushAs(keys: VaultKeys, transport: SyncTransport, device: string, payload: RowPayload): Promise<void> {
  const id = await rowId(keys, payload.tbl, payload.pk);
  const baseRev = (await transport.row(id))?.rev ?? 0;
  await transport.push(device, [{ rowId: id, baseRev, ciphertext: toB64(await sealRow(keys, id, payload)), blob: false }]);
}
const pushCheckinAs = (keys: VaultKeys, transport: SyncTransport, day: string, epoch = SYNC_EPOCH) =>
  pushAs(keys, transport, 'mac', {
    tbl: 'habit_checkins',
    pk: encodePk([day, 'h1']),
    op: 'upsert',
    row: { day, habit_id: 'h1', created_at: 't0' },
    epoch,
  });

// Every test runs on the in-memory transport and on the real server over HTTP (spec §15).
describe.each(TEST_VAULTS)('sync engine: resumable pulls ($name)', (kind) => {
  afterEach(closeTestVaults);

  it('a pull cut after page 2 of 5 resumes at page 3', async () => {
    const { transport, device } = await vaultOn(kind);
    const a = await device('mac');
    for (let i = 0; i < 20; i++) await addCheckin(a.db, `2026-11-${String(i + 1).padStart(2, '0')}`);
    await a.engine.push();
    const b = await device('phone', { pullLimit: Math.ceil(transport.entries().length / 5), failPull: 3 });

    await expect(b.engine.pull()).rejects.toThrow('Network connection lost');
    expect(b.log.pages).toHaveLength(2);
    expect(await cursorOf(b.db)).toBe(String(b.log.pages[1].lastRev));

    await b.engine.pull();

    expect(b.log.sinces.slice(3)).toEqual([b.log.pages[1].lastRev, b.log.pages[2].lastRev, b.log.pages[3].lastRev]);
    expect(b.log.pages).toHaveLength(5);
    expect(b.log.pages[4].more).toBe(false);
    expect(await checkins(b.db)).toHaveLength(20);
    expect(await checkins(b.db)).toEqual(await checkins(a.db));
    expect(await unappliedIds(b.db)).toEqual([]);
  });

  it('a stop during page 2 of 5 ends the pull once that page is in; the next pull goes on from its cursor (I3)', async () => {
    const { transport, device } = await vaultOn(kind);
    const a = await device('mac');
    for (let i = 0; i < 20; i++) await addCheckin(a.db, `2026-11-${String(i + 1).padStart(2, '0')}`);
    await a.engine.push();
    const stop = new AbortController();
    const b = await device('phone', {
      pullLimit: Math.ceil(transport.entries().length / 5),
      onPull: (call) => {
        if (call === 2) stop.abort(new Error('Sync was stopped')); // a Lock, while page 2 is on its way
      },
    });

    await expect(b.engine.pull({ signal: stop.signal })).rejects.toThrow('Sync was stopped');
    // Page 2 was applied, told and checkpointed; page 3 was never asked for.
    expect(b.log.sinces).toHaveLength(2);
    expect(await cursorOf(b.db)).toBe(String(b.log.pages[1].lastRev));
    expect(b.applied.map((c) => c.cursor)).toEqual([String(b.log.pages[0].lastRev), String(b.log.pages[1].lastRev)]);

    await b.engine.pull();

    expect(b.log.sinces[2]).toBe(b.log.pages[1].lastRev);
    expect(await checkins(b.db)).toEqual(await checkins(a.db));
  });

  it('a stop before a push batch goes sends nothing; the next push sends it all (I3)', async () => {
    const { transport, device } = await vaultOn(kind);
    const a = await device('mac');
    await addCheckin(a.db, '2026-11-01');
    const stop = new AbortController();
    stop.abort(new Error('Sync was stopped'));

    await expect(a.engine.cycle({ signal: stop.signal })).rejects.toThrow('Sync was stopped');
    expect(transport.entries()).toEqual([]);

    expect((await a.engine.push()).rejected).toEqual([]);
    expect(await a.db.select('SELECT * FROM sync_dirty')).toEqual([]);
    expect(transport.entries().length).toBeGreaterThan(0);
  });

  it('a child that arrives a page before its parent is applied once the parent arrives', async () => {
    const { keys, device } = await vaultOn(kind);
    const a = await device('mac');
    await createObject(a.db, 'o1', 'Old title', DOC);
    await a.engine.push();
    await a.db.execute("UPDATE objects SET title = 'New title' WHERE id = 'o1'");
    await a.engine.push(); // the object's entry is now newer than its doc's
    const b = await device('phone', { pullLimit: 1 });

    const report = await b.engine.pull();

    const docPage = pageOf(b.log, await rowIdOf(keys, 'object_docs', 'o1'));
    const objectPage = pageOf(b.log, await rowIdOf(keys, 'objects', 'o1'));
    expect(docPage).toBeGreaterThanOrEqual(0);
    expect(docPage).toBeLessThan(objectPage);
    expect(await objectRows(b.db, 'o1')).toMatchObject([{ title: 'New title' }]);
    expect(await docRows(b.db, 'o1')).toEqual(await docRows(a.db, 'o1'));
    expect(report.unapplied).toEqual([]);
    expect(await unappliedIds(b.db)).toEqual([]);
    // It applied with its parent's page, not only at the end of the pull.
    const withParent = b.applied.find((c) => c.changes.some((x) => x.tbl === 'objects' && x.pk[0] === 'o1'));
    expect(withParent?.changes).toContainEqual({ tbl: 'object_docs', pk: ['o1'] });
  });

  it("onApplied sees every page's changes", async () => {
    const { device } = await vaultOn(kind);
    const a = await device('mac');
    for (const id of ['o1', 'o2', 'o3']) await createObject(a.db, id, `Note ${id}`, DOC);
    for (const day of ['2026-11-01', '2026-11-02']) await addCheckin(a.db, day);
    await a.engine.push();
    const b = await device('phone', { pullLimit: 3 });

    const report = await b.engine.pull();

    const all = b.applied.flatMap((c) => c.changes);
    expect(b.applied.length).toBeGreaterThan(1);
    expect(all).toHaveLength(report.applied);
    expect(new Set(all.map((c) => `${c.tbl} ${encodePk(c.pk)}`)).size).toBe(all.length);
    expect(all).toEqual(
      expect.arrayContaining([
        ...['o1', 'o2', 'o3'].flatMap((id) => [{ tbl: 'objects', pk: [id] }, { tbl: 'object_docs', pk: [id] }]),
        { tbl: 'habit_checkins', pk: ['2026-11-01', 'h1'] },
        { tbl: 'habit_checkins', pk: ['2026-11-02', 'h1'] },
      ]),
    );
    // Each call comes once its page is checkpointed.
    const lastRevs = b.log.pages.map((p) => String(p.lastRev));
    for (const c of b.applied) expect(lastRevs).toContain(c.cursor);
    expect(new Set(b.applied.map((c) => c.cursor)).size).toBe(b.applied.length);
  });

  it('an entry from a higher epoch on page 3 keeps pages 1 and 2 applied and the cursor after page 2', async () => {
    const { keys, transport, device } = await vaultOn(kind);
    for (const day of ['d0', 'd1', 'd2', 'd3', 'd4']) await pushCheckinAs(keys, transport, day);
    await pushAs(keys, transport, 'newer-app', {
      tbl: 'tags',
      pk: encodePk(['t9']),
      op: 'upsert',
      row: { id: 't9', name: 'Future', created_at: 't0', color: null },
      epoch: SYNC_EPOCH + 1,
    });
    await pushCheckinAs(keys, transport, 'd5');
    const b = await device('phone', { pullLimit: 2 }); // pages: d0 d1 | d2 d3 | d4 t9 | d5

    await expect(b.engine.pull()).rejects.toBeInstanceOf(SchemaMismatchError);

    expect(b.log.pages).toHaveLength(3);
    expect(await checkinDays(b.db)).toEqual(['d0', 'd1', 'd2', 'd3']);
    expect(await b.db.select("SELECT * FROM tags WHERE id = 't9'")).toEqual([]);
    expect(await cursorOf(b.db)).toBe(String(b.log.pages[1].lastRev));
    // Every later pull stops on the same page until this device updates.
    await expect(b.engine.pull()).rejects.toBeInstanceOf(SchemaMismatchError);
    expect(b.log.sinces[3]).toBe(b.log.pages[1].lastRev);
    expect(await cursorOf(b.db)).toBe(String(b.log.pages[1].lastRev));
  });

  it("a pull cut between a page's rows and its cursor is redone safely", async () => {
    const { keys, transport, device } = await vaultOn(kind);
    const a = await device('mac');
    const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'];
    for (const day of days) await addCheckin(a.db, day);
    await a.engine.push();
    let cursorWrites = 0;
    const b = await device('phone', {
      pullLimit: Math.ceil(transport.entries().length / 3),
      // The app quits right after page 2 applied, before its cursor is stored.
      wrapDb: (db) => ({
        select: (sql, params) => db.select(sql, params),
        execute: async (sql, params) => {
          if (sql.startsWith('INSERT INTO sync_meta') && params?.[0] === 'last_pulled_rev' && ++cursorWrites === 2) {
            throw new Error('App quit');
          }
          return db.execute(sql, params);
        },
      }),
    });

    await expect(b.engine.pull()).rejects.toThrow('App quit');
    expect(await cursorOf(b.db)).toBe(String(b.log.pages[0].lastRev));

    const report = await b.engine.pull();

    expect(b.log.sinces[2]).toBe(b.log.pages[0].lastRev);
    expect(report.unapplied).toEqual([]);
    expect(await checkins(b.db)).toEqual(await checkins(a.db));
    expect(await cursorOf(b.db)).toBe(String((await transport.rev()).rev));
    expect(await unappliedIds(b.db)).toEqual([]);
    // Nothing echoes back (b's push only merges its own seeded builtins).
    await b.engine.push();
    const ids = await Promise.all(days.map((day) => rowIdOf(keys, 'habit_checkins', day, 'h1')));
    expect(transport.entries().filter((e) => ids.includes(e.rowId)).map((e) => e.device)).toEqual(days.map(() => 'mac'));
    expect(await b.db.select("SELECT * FROM sync_dirty WHERE tbl = 'habit_checkins'")).toEqual([]);
  });

  it("a cascaded tombstone held when a pull was cut applies with its parent's delete in the resumed pull", async () => {
    const { keys, device } = await vaultOn(kind);
    const a = await device('mac');
    const b = await device('phone', { pullLimit: 1 });
    await createObject(a.db, 'o1', 'Doomed', DOC);
    await a.engine.cycle();
    await b.engine.cycle();
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await a.engine.push();
    b.cut.atCall = b.log.sinces.length + 2; // the doc's tombstone comes, then the connection drops
    await expect(b.engine.pull()).rejects.toThrow('Network connection lost');
    expect(await unappliedIds(b.db)).toEqual([await rowIdOf(keys, 'object_docs', 'o1')]); // held for its note

    await b.engine.pull();

    expect(await objectRows(b.db, 'o1')).toEqual([]);
    expect(await docRows(b.db, 'o1')).toEqual([]);
    expect(await unappliedIds(b.db)).toEqual([]);
    // As when both tombstones come in one pull: the doc's applies first, so nothing goes stale.
    expect(await b.engine.push()).toMatchObject({ pushed: 0, merged: 0, rejected: [] });
  });

  it("a row a cut pull left waiting for its parent applies with the parent's page in the resumed pull", async () => {
    const { keys, transport, device } = await vaultOn(kind);
    const a = await device('mac');
    await createObject(a.db, 'o1', 'Old title', DOC);
    await a.engine.push();
    await a.db.execute("UPDATE objects SET title = 'New title' WHERE id = 'o1'");
    await a.engine.push(); // the object's entry is the newest: the last page
    const b = await device('phone', { pullLimit: 1, failPull: transport.entries().length });
    await expect(b.engine.pull()).rejects.toThrow('Network connection lost');
    expect(await unappliedIds(b.db)).toEqual([await rowIdOf(keys, 'object_docs', 'o1')]);

    await b.engine.pull();

    const withParent = b.applied.find((c) => c.changes.some((x) => x.tbl === 'objects' && x.pk[0] === 'o1'));
    expect(withParent?.changes).toContainEqual({ tbl: 'object_docs', pk: ['o1'] });
    expect(await docRows(b.db, 'o1')).toEqual(await docRows(a.db, 'o1'));
    expect(await unappliedIds(b.db)).toEqual([]);
  });

  it('a note delete split across pages removes the note and its doc', async () => {
    const { keys, device } = await vaultOn(kind);
    const a = await device('mac');
    const b = await device('phone', { pullLimit: 1 });
    await createObject(a.db, 'o1', 'Doomed', DOC);
    await a.engine.cycle();
    await b.engine.cycle();
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await a.engine.push();
    b.log.pages.length = 0;

    const report = await b.engine.pull();

    expect(pageOf(b.log, await rowIdOf(keys, 'object_docs', 'o1'))).toBeLessThan(pageOf(b.log, await rowIdOf(keys, 'objects', 'o1')));
    expect(await objectRows(b.db, 'o1')).toEqual([]);
    expect(await docRows(b.db, 'o1')).toEqual([]);
    expect(report.unapplied).toEqual([]);
    expect(await unappliedIds(b.db)).toEqual([]);
    // Nothing echoes back: the marks the deletes left hold no change.
    expect((await b.engine.push()).pushed).toBe(0);
    expect(await dirtyFor(b.db, 'o1')).toEqual([]);
  });

  it('a note delete split across pages keeps a doc edited here, and the note', async () => {
    const { keys, device } = await vaultOn(kind);
    const a = await device('mac');
    const b = await device('phone', { pullLimit: 1 });
    await createObject(a.db, 'o1', 'Shared', DOC);
    await a.engine.cycle();
    await b.engine.cycle();
    await b.db.execute("UPDATE object_docs SET doc = ? WHERE object_id = 'o1'", [EDITED]);
    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await a.engine.push();
    b.log.pages.length = 0;

    await b.engine.pull();

    // The same outcome as when both tombstones come in one page (R12).
    expect(pageOf(b.log, await rowIdOf(keys, 'object_docs', 'o1'))).toBeLessThan(pageOf(b.log, await rowIdOf(keys, 'objects', 'o1')));
    expect(await objectRows(b.db, 'o1')).toHaveLength(1);
    expect(await docRows(b.db, 'o1')).toMatchObject([{ doc: EDITED }]);
    expect(await dirtyFor(b.db, 'o1')).toEqual(['object_docs', 'objects']);
    expect(await aheadFor(b.db, 'o1')).toEqual(['object_docs', 'objects']);
    expect(await unappliedIds(b.db)).toEqual([]);

    expect((await b.engine.push()).rejected).toEqual([]);
    await a.engine.pull();
    expect(await objectRows(a.db, 'o1')).toEqual(await objectRows(b.db, 'o1'));
    expect(await docRows(a.db, 'o1')).toMatchObject([{ doc: EDITED }]);
  });
});
