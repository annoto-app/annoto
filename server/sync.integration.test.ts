// @vitest-environment node
// Two devices syncing through the real server: vault creation and join, derived data, no plaintext on the server,
// and a push cut halfway.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createAnnotoServer } from './serve.ts';
import { createTestClient } from '../src/lib/db/testClient';
import { runMigrations } from '../src/lib/db/migrations';
import { createRepos } from '../src/lib/db/index';
import type { SqlClient } from '../src/lib/db/SqlClient';
import { WrongSecretError, type VaultKeys } from '../src/lib/sync/crypto';
import { createSyncEngine, type PushLimits } from '../src/lib/sync/engine';
import { rebuildDerived } from '../src/lib/sync/derived';
import { SYNCED_TABLES } from '../src/lib/sync/tables';
import { createFetchTransport, type SyncTransport } from '../src/lib/sync/transport';
import { createSyncVault, joinSyncVault } from '../src/lib/sync/vault';

const PASSWORD = 'correct horse battery staple';
const AUTH = `Basic ${Buffer.from(`me:${PASSWORD}`).toString('base64')}`;
const PASSPHRASE = 'the vault passphrase, é🙂';
const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;

let dir: string;
let vaultPath: string;
let server: Server;
let base: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'annoto-sync-'));
  vaultPath = join(dir, 'vault.db');
  server = await createAnnotoServer({ vaultPath, password: PASSWORD, dist: dir });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise((r) => server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

const transport = () => createFetchTransport(base, AUTH);
/** The engine the way the app runs it: derived data rebuilt after every pull. */
const engineFor = (db: SqlClient, keys: VaultKeys, deviceId: string, t: SyncTransport = transport(), pushLimits?: Partial<PushLimits>) =>
  createSyncEngine({ db, transport: t, keys, deviceId, blobs: true, pushLimits, onApplied: (c) => rebuildDerived(createRepos(db), c, db) });

/** The Mac: a seeded database from before sync existed, so nothing in it is marked dirty. */
async function macDatabase(): Promise<SqlClient> {
  const db = createTestClient();
  await runMigrations(db);
  await db.execute('DELETE FROM sync_dirty');
  return db;
}

/** A joining device (spec §9.4): the schema, the unlock; the caller pulls before running the seeding migrations. */
async function joiningDevice(deviceId: string) {
  const db = createTestClient();
  await runMigrations(db, { schemaOnly: true });
  const keys = await joinSyncVault(transport(), PASSPHRASE);
  return { db, keys, engine: engineFor(db, keys, deviceId) };
}

async function addNote(db: SqlClient, id: string, title: string, text: string): Promise<void> {
  await db.execute(
    "INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES (?, 'builtin-type-page', ?, 't0', 't0')",
    [id, title],
  );
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
  await db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES (?, ?, 't0')", [id, JSON.stringify(doc)]);
}

const all = (db: SqlClient, sql: string) => db.select<Record<string, unknown>>(sql);

describe('sync through the real server', () => {
  it('a new device joins without duplicate builtins', async () => {
    const mac = await macDatabase();
    await addNote(mac, 'o1', 'Hello from the mac', 'zanzibar trip');
    const { keys } = await createSyncVault(mac, transport(), PASSPHRASE, CHEAP_KDF);
    await engineFor(mac, keys, 'mac').cycle();

    const phone = await joiningDevice('phone');
    await phone.engine.pull();
    await runMigrations(phone.db);

    const builtins = 'SELECT id, name FROM object_types WHERE is_builtin = 1 ORDER BY id';
    expect(await all(phone.db, builtins)).toEqual(await all(mac, builtins));
    expect(await all(phone.db, "SELECT id FROM object_types WHERE name = 'Page'")).toEqual([{ id: 'builtin-type-page' }]);
    expect(await all(phone.db, 'SELECT id FROM collection_defs ORDER BY id')).toEqual(await all(mac, 'SELECT id FROM collection_defs ORDER BY id'));
    expect((await createRepos(phone.db).search.search('zanzibar')).map((h) => h.objectId)).toEqual(['o1']);
    // Joining wrote nothing of its own: the seeding migrations found the vault's rows.
    expect((await phone.engine.push()).pushed).toBe(0);
  });

  it('a note edited on one device, then on the other, reaches both', async () => {
    const mac = await macDatabase();
    await addNote(mac, 'o1', 'Today', 'first');
    const { keys } = await createSyncVault(mac, transport(), PASSPHRASE, CHEAP_KDF);
    const macEngine = engineFor(mac, keys, 'mac');
    await macEngine.cycle();
    const phone = await joiningDevice('phone');
    await phone.engine.pull();
    await runMigrations(phone.db);
    const edit = (db: SqlClient, text: string) =>
      db.execute("UPDATE object_docs SET doc = ?, updated_at = ? WHERE object_id = 'o1'", [
        JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }),
        text,
      ]);
    const docOn = async (db: SqlClient) => String((await all(db, "SELECT doc FROM object_docs WHERE object_id = 'o1'"))[0].doc);

    await edit(mac, 'from the mac');
    await macEngine.cycle();
    await phone.engine.cycle();
    expect(await docOn(phone.db)).toContain('from the mac');

    await edit(phone.db, 'from the phone');
    await phone.engine.cycle();
    await macEngine.cycle();
    expect(await docOn(mac)).toContain('from the phone');
  });

  it('a wrong passphrase cannot join', async () => {
    await createSyncVault(await macDatabase(), transport(), PASSPHRASE, CHEAP_KDF);

    await expect(joinSyncVault(transport(), 'not the vault passphrase')).rejects.toBeInstanceOf(WrongSecretError);
    await expect(joinSyncVault(transport(), PASSPHRASE.toUpperCase())).rejects.toBeInstanceOf(WrongSecretError);
  });

  it('the server never sees plaintext', async () => {
    const MARKERS = ['MARKER-TITLE-7c1', 'MARKER-DOC-9f2', 'MARKER-TAG-3e8', 'MARKER-ATT-5d4'];
    const bodies: string[] = [];
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (init?.body !== undefined && init.body !== null) bodies.push(String(init.body));
      return realFetch(input, init);
    });

    // Title and doc go mac → phone; the tag and the attachment go phone → mac.
    const mac = await macDatabase();
    await addNote(mac, 'o1', 'MARKER-TITLE-7c1', 'secret words MARKER-DOC-9f2');
    const { keys } = await createSyncVault(mac, transport(), PASSPHRASE, CHEAP_KDF);
    const macEngine = engineFor(mac, keys, 'mac');
    await macEngine.cycle();
    const phone = await joiningDevice('phone');
    await phone.engine.pull();
    await runMigrations(phone.db);
    await phone.db.execute("INSERT INTO tags(id, name, created_at) VALUES ('t1', 'MARKER-TAG-3e8', 't1')");
    await phone.db.execute("INSERT INTO object_tags(object_id, tag_id) VALUES ('o1', 't1')");
    await phone.db.execute(
      "INSERT INTO attachments(id, name, mime, size, data, created_at) VALUES ('a1', 'MARKER-ATT-5d4', 'image/png', 5, 'aGVsbG8=', 't1')",
    );
    await phone.engine.cycle();
    await macEngine.cycle();

    // Everything arrived, both ways.
    expect(await all(phone.db, "SELECT title FROM objects WHERE id = 'o1'")).toEqual([{ title: 'MARKER-TITLE-7c1' }]);
    expect(String((await all(phone.db, "SELECT doc FROM object_docs WHERE object_id = 'o1'"))[0].doc)).toContain('MARKER-DOC-9f2');
    expect(await all(mac, 'SELECT t.name FROM object_tags ot JOIN tags t ON t.id = ot.tag_id')).toEqual([{ name: 'MARKER-TAG-3e8' }]);
    expect(await all(mac, 'SELECT name FROM attachments')).toEqual([{ name: 'MARKER-ATT-5d4' }]);

    // …and none of it in plaintext on the server, on disk or on the wire.
    expect(bodies.some((b) => b.includes('"changes"'))).toBe(true);
    const vault = new DatabaseSync(vaultPath, { readOnly: true });
    expect((vault.prepare('SELECT count(*) AS n FROM entries').get() as { n: number }).n).toBeGreaterThan(0);
    vault.close();
    const files = [vaultPath, `${vaultPath}-wal`].filter((f) => existsSync(f)).map((f) => readFileSync(f).toString('latin1'));
    expect(files.length).toBeGreaterThan(0);
    for (const marker of MARKERS) {
      expect(files.filter((f) => f.includes(marker)), marker).toEqual([]);
      expect(bodies.filter((b) => b.includes(marker)), marker).toEqual([]);
    }
  });

  it('a push cut halfway converges on retry', async () => {
    const mac = await macDatabase();
    // Requests of 64 KB instead of the app's 8 MB: 40 notes of ~4.5 KB need several, as a big vault's first push does.
    const small = { batchBytes: 64 * 1024 };
    const notes = 40;
    const filler = 'lorem ipsum dolor '.repeat(250);
    for (let i = 0; i < notes; i++) await addNote(mac, `o${String(i).padStart(3, '0')}`, `Note ${i}`, `${i} ${filler}`);
    const t = transport();
    const { keys } = await createSyncVault(mac, t, PASSPHRASE, CHEAP_KDF);
    let pushes = 0;
    // The second request reaches the server, its answer never comes back.
    const cut: SyncTransport = {
      ...t,
      push: async (device, changes) => {
        const result = await t.push(device, changes);
        if (++pushes === 2) throw new Error('connection lost');
        return result;
      },
    };

    await expect(engineFor(mac, keys, 'mac', cut, small).cycle()).rejects.toThrow('connection lost');
    const retry = await engineFor(mac, keys, 'mac', t, small).cycle();
    const phone = await joiningDevice('phone');
    await phone.engine.cycle();

    expect(pushes).toBe(2);
    // The rows whose answer was lost came back stale, and merged with themselves: no copy, nothing left out.
    expect(retry.push.merged).toBeGreaterThan(0);
    expect(retry.push).toMatchObject({ rejected: [], conflicts: 0 });
    expect(await all(mac, 'SELECT * FROM sync_dirty')).toEqual([]);
    const objects = 'SELECT * FROM objects ORDER BY id';
    const docs = 'SELECT * FROM object_docs ORDER BY object_id';
    expect(await all(phone.db, objects)).toHaveLength(notes);
    expect(await all(phone.db, objects)).toEqual(await all(mac, objects));
    expect(await all(phone.db, docs)).toEqual(await all(mac, docs));
    let synced = 0;
    for (const s of SYNCED_TABLES) synced += Number((await all(mac, `SELECT count(*) AS n FROM ${s.name}`))[0].n);
    const vault = new DatabaseSync(vaultPath, { readOnly: true });
    expect(vault.prepare('SELECT count(*) AS n FROM entries').get()).toEqual({ n: synced });
    vault.close();
  });
});
