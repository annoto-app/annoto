// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos, type Repos } from '../db/index';
import type { SqlClient } from '../db/SqlClient';
import { createVaultKeys, rowId } from './crypto';
import { createMemoryTransport } from './memoryTransport';
import { createSyncEngine, type SyncEngine } from './engine';
import { DERIVED_PENDING_KEY, rebuildAllDerived, rebuildDerived } from './derived';
import { encodePk } from './tables';
import type { SyncTransport } from './transport';
import { TEST_VAULTS, closeTestVaults, type TestVaultKind } from './testVaults';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const BOOK_TYPE = JSON.stringify([{ id: 'p-about', name: 'About', kind: 'object' }]);

const docLinkingTo = (targetId: string, word: string) =>
  JSON.stringify({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: `A ${word} note about ` }, { type: 'wikilink', attrs: { targetId, label: 'Rome' } }] },
    ],
  });

async function insertObject(db: SqlClient, id: string, title: string, typeId = 'builtin-type-page', properties: string | null = null) {
  await db.execute(
    'INSERT INTO objects(id, type_id, title, properties, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, typeId, title, properties, 't0', 't0'],
  );
}

/** a writes; b pulls with rebuildDerived wired the way the app wires it. */
async function setup() {
  const { keys, keyring } = await createVaultKeys('correct horse battery staple', CHEAP_KDF);
  const transport = createMemoryTransport();
  await transport.putVault(keyring); // the server takes pushes for a vault only (P2-R24)
  const device = async (deviceId: string) => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const engine = createSyncEngine({
      db, transport, keys, deviceId, blobs: true, onApplied: (changes) => rebuildDerived(repos, changes, db),
    });
    return { db, repos, engine };
  };
  return { a: await device('mac'), b: await device('phone') };
}

const POISON_DOC = JSON.stringify({ type: 'doc', content: [{ type: 'text', text: 5 }] }); // docPlainText would throw on it; reads as missing since docShape.ts

async function insertPoison(db: SqlClient, id = 'poison') {
  await insertObject(db, id, 'Poison');
  await db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES (?, ?, 't0')", [id, POISON_DOC]);
}

describe('rebuildDerived', () => {
  it('a pulled rename reindexes the objects that link to it, under the new title', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    await insertObject(db, 'rome', 'Rome');
    await insertObject(db, 'trip', 'Trip');
    await db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES ('trip', ?, 't0')", [docLinkingTo('rome', 'travel')]);
    await rebuildDerived(repos, [{ tbl: 'objects', pk: ['rome'] }, { tbl: 'objects', pk: ['trip'] }], db);

    await db.execute("UPDATE objects SET title = 'Roma Città' WHERE id = 'rome'");
    await rebuildDerived(repos, [{ tbl: 'objects', pk: ['rome'] }], db);

    expect((await repos.search.search('Città')).map((h) => h.objectId).sort()).toEqual(['rome', 'trip']);
  });

  it('an object whose rebuild throws is skipped: the others are indexed and the call resolves (N1)', async () => {
    const { b } = await setup();
    await insertObject(b.db, 'poison', 'Poison');
    await insertObject(b.db, 'good', 'Good zanzibar');
    // A malformed doc now reads as missing (docShape.ts); a walker bug is what throws here.
    const objectDocs = { ...b.repos.objectDocs, get: async (id: string) => (id === 'poison' ? Promise.reject(new Error('walker bug')) : b.repos.objectDocs.get(id)) };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(rebuildDerived({ ...b.repos, objectDocs }, [{ tbl: 'objects', pk: ['poison'] }, { tbl: 'objects', pk: ['good'] }], b.db)).resolves.toBeUndefined();
    expect((await b.repos.search.search('zanzibar')).map((r) => r.title)).toEqual(['Good zanzibar']);
    expect(warn.mock.calls.flat().join(' ')).toContain('poison');
    expect(JSON.parse((await b.db.select<{ value: string }>('SELECT value FROM sync_meta WHERE key = ?', [DERIVED_PENDING_KEY]))[0]?.value ?? '{}')).not.toHaveProperty('poison');
    warn.mockRestore();
  });

  it('a pull with a poison object in the leftover derived_todo still requests and applies new rows (N1)', async () => {
    const { a, b } = await setup();
    await insertPoison(b.db);
    await b.db.execute("INSERT INTO sync_meta(key, value) VALUES ('derived_todo', ?)", [JSON.stringify([{ tbl: 'object_docs', pk: ['poison'] }])]);
    await insertObject(a.db, 'fresh', 'Fresh quokka');
    await a.engine.push();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await b.engine.pull();
    expect((await b.db.select('SELECT id FROM objects WHERE id = ?', ['fresh'])).length).toBe(1);
    expect((await b.repos.search.search('quokka')).map((r) => r.title)).toEqual(['Fresh quokka']);
    expect((await b.db.select<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'derived_todo'"))[0].value).toBe('[]');
    warn.mockRestore();
  });

  it('a pulled note is searchable and its links exist', async () => {
    const { a, b } = await setup();
    await a.db.execute(
      "INSERT INTO object_types(id, name, is_builtin, properties, created_at, updated_at) VALUES ('type-book', 'Book', 0, ?, 't0', 't0')",
      [BOOK_TYPE],
    );
    await insertObject(a.db, 'o2', 'Rome');
    await insertObject(a.db, 'o1', 'Travel plans', 'type-book', JSON.stringify({ 'p-about': ['o2'] }));
    await a.db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES ('o1', ?, 't0')", [docLinkingTo('o2', 'zanzibar')]);
    await a.engine.push();

    await b.engine.pull();

    expect((await b.repos.search.search('zanzibar')).map((h) => h.objectId)).toEqual(['o1']);
    expect((await b.repos.search.search('travel')).map((h) => h.objectId)).toEqual(['o1']);
    expect(await b.repos.links.allEdges()).toEqual([{ sourceObjectId: 'o1', targetObjectId: 'o2' }]);
    expect(await b.repos.relations.findIncoming('o2')).toEqual([
      { sourceObjectId: 'o1', sourceObjectTitle: 'Travel plans', sourcePropertyId: 'p-about' },
    ]);
  });

  it('rebuildAllDerived indexes every object and drops the entries of objects gone (I2)', async () => {
    const { b } = await setup();
    await insertObject(b.db, 'o1', 'Zanzibar');
    await insertObject(b.db, 'o2', 'Kilimanjaro');
    await b.repos.search.indexObject({ objectId: 'gone', title: 'Atlantis', body: '' });

    await rebuildAllDerived(b.repos, b.db);

    expect((await b.repos.search.search('zanzibar')).map((h) => h.objectId)).toEqual(['o1']);
    expect((await b.repos.search.search('kilimanjaro')).map((h) => h.objectId)).toEqual(['o2']);
    expect(await b.repos.search.search('atlantis')).toEqual([]);
  });

  it('a doc edited elsewhere is indexed again, its links with it', async () => {
    const { a, b } = await setup();
    await insertObject(a.db, 'o2', 'Rome');
    await insertObject(a.db, 'o1', 'Travel plans');
    await a.db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES ('o1', ?, 't0')", [JSON.stringify({ type: 'doc', content: [] })]);
    await a.engine.push();
    await b.engine.pull();

    await a.db.execute("UPDATE object_docs SET doc = ?, updated_at = 't1' WHERE object_id = 'o1'", [docLinkingTo('o2', 'kilimanjaro')]);
    await a.engine.push();
    await b.engine.pull();

    expect((await b.repos.search.search('kilimanjaro')).map((h) => h.objectId)).toEqual(['o1']);
    expect(await b.repos.links.allEdges()).toEqual([{ sourceObjectId: 'o1', targetObjectId: 'o2' }]);
  });

  it('a note deleted elsewhere leaves the search index', async () => {
    const { a, b } = await setup();
    await insertObject(a.db, 'o1', 'Zanzibar');
    await a.engine.push();
    await b.engine.pull();
    expect(await b.repos.search.search('zanzibar')).toHaveLength(1);

    await a.db.execute("DELETE FROM objects WHERE id = 'o1'");
    await a.engine.push();
    await b.engine.pull();

    expect(await b.repos.search.search('zanzibar')).toEqual([]);
  });

  it('a relation to an object missing here is skipped, the rest is rebuilt', async () => {
    const { b } = await setup();
    await b.db.execute(
      "INSERT INTO object_types(id, name, is_builtin, properties, created_at, updated_at) VALUES ('type-book', 'Book', 0, ?, 't0', 't0')",
      [BOOK_TYPE],
    );
    await insertObject(b.db, 'o2', 'Rome');
    await insertObject(b.db, 'o1', 'Travel plans', 'type-book', JSON.stringify({ 'p-about': ['gone', 'o2'] }));

    await rebuildDerived(b.repos, [{ tbl: 'objects', pk: ['o1'] }]);

    expect((await b.repos.relations.findIncoming('o2')).map((r) => r.sourceObjectId)).toEqual(['o1']);
    expect((await b.repos.search.search('travel')).map((h) => h.objectId)).toEqual(['o1']);
  });
});

interface Device {
  db: SqlClient;
  repos: Repos;
  engine: SyncEngine;
  /** The rowIds of every page its pulls got, in order. */
  pages: string[][];
}

interface DeviceOptions {
  pullLimit?: number;
  /** The nth pull call (from 1) throws, as a dropped connection would. */
  failPull?: number;
  /** The nth onApplied call (from 1) throws before rebuilding, as a tab closed right after a page applied would. */
  failApplied?: number;
  /** The first engine write whose SQL matches throws, as a tab closed halfway through a page would. */
  failWrite?: RegExp;
}

/** A fresh vault of `kind`, and its devices, wired like the app (derived data rebuilt after every page). */
const setupOn = (kind: TestVaultKind) => async () => {
  const { keys, keyring } = await createVaultKeys('correct horse battery staple', CHEAP_KDF);
  const transport = await kind.open();
  await transport.putVault(keyring); // the server takes pushes for a vault only (P2-R24)
  const device = async (deviceId: string, { pullLimit, failPull, failApplied, failWrite }: DeviceOptions = {}): Promise<Device> => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pages: string[][] = [];
    let calls = 0;
    const logged: SyncTransport = {
      ...transport,
      pull: async (since, limit, blobs) => {
        if (++calls === failPull) throw new Error('Network connection lost');
        const page = await transport.pull(since, limit, blobs);
        pages.push(page.changes.map((c) => c.rowId));
        return page;
      },
    };
    let told = 0;
    const onApplied = async (changes: Parameters<typeof rebuildDerived>[1]) => {
      if (++told === failApplied) throw new Error('Tab closed');
      await rebuildDerived(repos, changes, db);
    };
    let cut = failWrite;
    const engineDb: SqlClient = {
      ...db,
      execute: async (sql, params) => {
        if (cut?.test(sql)) {
          cut = undefined;
          throw new Error('Tab closed');
        }
        return db.execute(sql, params);
      },
    };
    const engine = createSyncEngine({ db: engineDb, transport: logged, keys, deviceId, blobs: true, pullLimit, onApplied });
    return { db, repos, engine, pages };
  };
  return { keys, transport, device };
};

/** A Book `o1` about `target` (a relation), whose doc links to it; `target` itself is not made here. */
async function bookAbout(db: SqlClient, target: string): Promise<void> {
  await db.execute(
    "INSERT INTO object_types(id, name, is_builtin, properties, created_at, updated_at) VALUES ('type-book', 'Book', 0, ?, 't0', 't0')",
    [BOOK_TYPE],
  );
  await insertObject(db, 'o1', 'Travel plans', 'type-book', JSON.stringify({ 'p-about': [target] }));
  await db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES ('o1', ?, 't0')", [docLinkingTo(target, 'zanzibar')]);
}

/** The sources whose links and relations point at `id` here. */
const derivedTo = async (d: Device, id: string) => ({
  links: (await d.repos.links.allEdges()).filter((e) => e.targetObjectId === id).map((e) => e.sourceObjectId),
  relations: (await d.repos.relations.findIncoming(id)).map((r) => r.sourceObjectId),
});
const objectIds = async (db: SqlClient) => (await db.select<{ id: string }>('SELECT id FROM objects')).map((r) => r.id);
const searchFor = async (d: Device, word: string) => (await d.repos.search.search(word)).map((h) => h.objectId).sort();
const todoOf = async (db: SqlClient): Promise<unknown> =>
  JSON.parse((await db.select<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'derived_todo'"))[0]?.value ?? '[]');
const pendingOf = async (db: SqlClient): Promise<unknown> =>
  JSON.parse((await db.select<{ value: string }>('SELECT value FROM sync_meta WHERE key = ?', [DERIVED_PENDING_KEY]))[0]?.value ?? '{}');

// Every test runs on the in-memory transport and on the real server over HTTP (spec §15).
describe.each(TEST_VAULTS)('rebuildDerived: targets that arrive later ($name)', (kind) => {
  const setup = setupOn(kind);
  afterEach(closeTestVaults);

  /** a pushes the Book about `o2`, then `o2`, so o2's entry comes after the Book's and its doc's. */
  async function bookThenTarget(a: Device): Promise<void> {
    await insertObject(a.db, 'o2', 'Rome');
    await bookAbout(a.db, 'o2');
    await a.engine.push();
    await a.db.execute("UPDATE objects SET title = 'Rome, again' WHERE id = 'o2'");
    await a.engine.push();
  }

  it('a tab closed after a page applied, before its rebuild: the next pull rebuilds that page first (I2)', async () => {
    const { device } = await setup();
    const a = await device('mac');
    await insertObject(a.db, 'o2', 'Rome');
    await bookAbout(a.db, 'o2');
    await a.engine.push();
    const b = await device('phone', { failApplied: 1 });

    await expect(b.engine.pull()).rejects.toThrow('Tab closed');
    expect(await searchFor(b, 'zanzibar')).toEqual([]); // the page is in, its cursor saved, its rebuild never ran

    await b.engine.pull(); // nothing new on the server: only the leftover is rebuilt

    expect(await searchFor(b, 'zanzibar')).toEqual(['o1']);
    expect(await searchFor(b, 'rome')).toEqual(['o1', 'o2']); // o1's doc links to "Rome" by name
    expect(await derivedTo(b, 'o2')).toEqual({ links: ['o1'], relations: ['o1'] });
    expect(await todoOf(b.db)).toEqual([]);
  });

  it('a tab closed halfway through a page: the rows applied before the cut are rebuilt, though the redo skips them (I2)', async () => {
    const { device } = await setup();
    const a = await device('mac');
    await insertObject(a.db, 'o2', 'Rome');
    await bookAbout(a.db, 'o2');
    await a.engine.push();
    // The objects apply first (parents first), then the doc's write is cut: the cursor stays before the page.
    const b = await device('phone', { failWrite: /^\s*INSERT INTO "object_docs"/ });

    await expect(b.engine.pull()).rejects.toThrow('Tab closed');
    expect(await objectIds(b.db)).toEqual(expect.arrayContaining(['o1', 'o2']));

    await b.engine.pull(); // the page again: the objects are already here, so only the doc applies

    expect(await searchFor(b, 'rome')).toEqual(['o1', 'o2']); // o1's doc links to "Rome" by name
    expect(await searchFor(b, 'zanzibar')).toEqual(['o1']);
    expect(await derivedTo(b, 'o2')).toEqual({ links: ['o1'], relations: ['o1'] });
    expect(await todoOf(b.db)).toEqual([]);
  });

  it('a link and a relation whose target arrives in a later page both exist after the pull', async () => {
    const { keys, device } = await setup();
    const a = await device('mac');
    await bookThenTarget(a);
    const b = await device('phone', { pullLimit: 1 });

    await b.engine.pull();

    const pageOf = async (id: string) => b.pages.findIndex((p) => p.includes(id));
    const [book, target] = await Promise.all(['o1', 'o2'].map(async (id) => pageOf(await rowId(keys, 'objects', encodePk([id])))));
    expect(book).toBeGreaterThanOrEqual(0);
    expect(book).toBeLessThan(target);
    expect(await derivedTo(b, 'o2')).toEqual({ links: ['o1'], relations: ['o1'] });
    expect(await pendingOf(b.db)).toEqual({});
  });

  it('a target cut off from the first pull is linked by the next one', async () => {
    const { transport, device } = await setup();
    const a = await device('mac');
    await bookThenTarget(a);
    // One entry per page: the call for the last page, which carries o2, fails.
    const b = await device('phone', { pullLimit: 1, failPull: transport.entries().length });

    await expect(b.engine.pull()).rejects.toThrow('Network connection lost');
    expect(await derivedTo(b, 'o2')).toEqual({ links: [], relations: [] });
    expect(await pendingOf(b.db)).toEqual({ o1: ['o2'] });

    await b.engine.pull();

    expect(await derivedTo(b, 'o2')).toEqual({ links: ['o1'], relations: ['o1'] });
    expect(await pendingOf(b.db)).toEqual({});
  });

  it('a target not in the vault yet is linked by the pull that brings it', async () => {
    const { device } = await setup();
    const a = await device('mac');
    const b = await device('phone');
    await bookAbout(a.db, 'o2'); // o2 is made later
    await a.engine.push();
    await b.engine.pull();
    expect(await pendingOf(b.db)).toEqual({ o1: ['o2'] });

    await insertObject(a.db, 'o2', 'Rome');
    await a.engine.push();
    await b.engine.pull();

    expect(await derivedTo(b, 'o2')).toEqual({ links: ['o1'], relations: ['o1'] });
    expect(await pendingOf(b.db)).toEqual({});
  });

  it('a source stops waiting once its target turns out deleted', async () => {
    const { transport, device } = await setup();
    const a = await device('mac');
    await insertObject(a.db, 'o2', 'Rome');
    await bookAbout(a.db, 'o2');
    await a.engine.push();
    await a.db.execute("DELETE FROM objects WHERE id = 'o2'");
    await a.engine.push(); // o2's tombstone is the newest entry
    const b = await device('phone', { pullLimit: 1, failPull: transport.entries().length });
    await expect(b.engine.pull()).rejects.toThrow('Network connection lost');
    expect(await pendingOf(b.db)).toEqual({ o1: ['o2'] });

    await b.engine.pull();

    expect(await derivedTo(b, 'o2')).toEqual({ links: [], relations: [] });
    expect(await pendingOf(b.db)).toEqual({});
  });

  it('a target deleted here never makes its source wait', async () => {
    const { device } = await setup();
    const a = await device('mac');
    const b = await device('phone');
    await insertObject(a.db, 'o2', 'Rome');
    await a.engine.push();
    await b.engine.pull();
    await b.db.execute("DELETE FROM objects WHERE id = 'o2'"); // not pushed yet
    await bookAbout(a.db, 'o2');
    await a.engine.push();

    await b.engine.pull();

    expect(await objectIds(b.db)).not.toContain('o2');
    expect(await pendingOf(b.db)).toEqual({});
  });
});
