// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { DATA_FORMAT, NewerDataError } from '../db/dataFormat';
import { createRepos } from '../db/index';
import type { SqlClient } from '../db/SqlClient';
import {
  DatabaseBusyError,
  DatabaseTimeoutError,
  StorageUnavailableError,
  type WasmDatabase,
} from '../db/wasm/wasmClient';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { createFeedStore } from '../../stores/useFeedStore';
import { todayIso } from '../date/day';
import type { ProseMirrorJSON } from '../../types/domain';
import { createSyncEngine, SchemaMismatchError } from './engine';
import { createMemoryKeyStore, type StoredVault } from './keyStore';
import { createMemoryTransport, type MemoryTransport } from './memoryTransport';
import { countPending } from './pending';
import { SyncTimeoutError, type SyncTransport } from './transport';
import { createSyncVault } from './vault';
import { withWriteHook } from './writeHook';
import {
  JOINED_KEY,
  bootFailure,
  markLocking,
  startWeb,
  startWebSync,
  webStoreOptions,
  type WebBootDeps,
  type WebSyncEnv,
  type WebVault,
} from './webBoot';

const KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const PASSPHRASE = 'a long vault passphrase';

const paragraphDoc = (text: string): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

/** The Mac: a full database with a note and an image, the vault created from it, everything pushed. `legacyIds`: a
 *  database from before the fixed builtin ids, whose Page type keeps its old random id. */
async function macWithVault(transport: SyncTransport, { legacyIds = false } = {}) {
  const db = createTestClient();
  if (legacyIds) {
    await runMigrations(db, { schemaOnly: true });
    await db.execute(
      `INSERT INTO object_types (id, name, icon, color, is_builtin, created_at, updated_at)
       VALUES ('legacy-page', 'Page', 'file-text', 'slate', 1, 't', 't')`,
    );
  }
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const note = await repos.objects.create({ typeId: pageTypeId, title: 'Quarterly plan' });
  await repos.objectDocs.save(note.id, paragraphDoc('Goals for the team'));
  await db.execute("INSERT INTO attachments(id, name, mime, size, data, created_at) VALUES ('at1', 'p.png', 'image/png', 4, 'AAAA', 't0')");
  const { keys } = await createSyncVault(db, transport, PASSPHRASE, KDF);
  const engine = createSyncEngine({ db, transport, keys, deviceId: 'mac', blobs: true });
  await engine.cycle();
  return { db, repos, pageTypeId, engine };
}

/** A browser's storage: one OPFS database file that outlives a reload (a wipe replaces it), and a key store. */
function browser(transport: SyncTransport) {
  let file: SqlClient = createTestClient();
  const handles: WasmDatabase[] = [];
  const openDatabase = vi.fn(async (): Promise<WasmDatabase> => {
    const current = file;
    let closed = false;
    const open = () => {
      if (closed) throw new Error('The database is closed');
      return current;
    };
    const db: WasmDatabase = {
      execute: async (sql, params) => open().execute(sql, params),
      select: async <T,>(sql: string, params?: unknown[]) => open().select<T>(sql, params),
      wipe: vi.fn(async () => {
        file = createTestClient();
        closed = true;
      }),
      close: vi.fn(() => {
        closed = true;
      }),
    };
    handles.push(db);
    return db;
  });
  const keyStore = createMemoryKeyStore();
  const persist = vi.fn(async () => true);
  const deps: WebBootDeps = { openDatabase, keyStore, transport, persist, kdf: KDF };
  return { deps, keyStore, handles, openDatabase, persist, file: () => file };
}

const count = async (db: SqlClient, sql: string, params: unknown[] = []) => (await db.select<{ n: number }>(sql, params))[0].n;
const titles = async (db: SqlClient) => (await db.select<{ title: string }>('SELECT title FROM objects')).map((r) => r.title);
const joinedMark = async (db: SqlClient) =>
  (await db.select<{ value: string }>('SELECT value FROM sync_meta WHERE key = ?', [JOINED_KEY]))[0]?.value ?? null;
const tables = async (db: SqlClient) => count(db, "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'");

/** The joined device's database matches the Mac's: the note is there once, nothing of its own goes back. */
async function expectCleanJoin(vault: WebVault) {
  const { db } = vault;
  expect(await titles(db)).toContain('Quarterly plan');
  // The seeds ran after the pull and found the builtins it brought: none twice, none different from the vault's.
  expect(await count(db, "SELECT count(*) AS n FROM object_types WHERE name = 'Page' AND is_builtin = 1")).toBe(1);
  const engine = createSyncEngine({ db, transport: vault.transport, keys: vault.stored.keys, deviceId: vault.stored.deviceId, blobs: false });
  expect(await engine.push()).toEqual({ pushed: 0, merged: 0, conflicts: 0, rejected: [] });
  expect(await joinedMark(db)).toBe('1');
}

async function joined(transport: MemoryTransport) {
  const web = browser(transport);
  const start = await startWeb(web.deps);
  if (start.kind !== 'unlock') throw new Error('expected the unlock screen');
  const vault = await start.finish(await start.actions.join(PASSPHRASE), 'joined');
  return { web, vault };
}

describe('web boot', () => {
  it('opens the database, asks for persistent storage, and shows the unlock screen when no keys are stored', async () => {
    const web = browser(createMemoryTransport());
    const start = await startWeb(web.deps);
    expect(start.kind).toBe('unlock');
    expect(web.openDatabase).toHaveBeenCalledTimes(1);
    expect(web.persist).toHaveBeenCalledTimes(1);
    // Nothing is written before the person chooses to join or create.
    expect(await tables(web.file())).toBe(0);
  });

  it('a refused persistent-storage request does not stop the boot', async () => {
    const web = browser(createMemoryTransport());
    web.persist.mockRejectedValue(new Error('not allowed'));
    expect((await startWeb(web.deps)).kind).toBe('unlock');
  });

  it('join: schema-only migrations, the first pull, then the full migrations and the joined mark', async () => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const { vault } = await joined(transport);

    await expectCleanJoin(vault);
    // Derived data was rebuilt for the pulled objects.
    expect((await createRepos(vault.db).search.search('team')).map((r) => r.title)).toContain('Quarterly plan');
    // blobs: false (P2-R1): the image body stays on the server until it is opened.
    expect(await count(vault.db, 'SELECT count(*) AS n FROM attachments')).toBe(0);
    expect(await webStoreOptions(vault).fetchMissingAttachment?.('at1')).toMatchObject({ id: 'at1', data: 'AAAA' });
  });

  it('a first pull cut short resumes before the full migrations at the next start', async () => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const web = browser(transport);
    const offline: SyncTransport = {
      ...transport,
      pull: async () => {
        throw new TypeError('Failed to fetch');
      },
    };
    const start = await startWeb({ ...web.deps, transport: offline });
    if (start.kind !== 'unlock') throw new Error('expected the unlock screen');
    const stored = await start.actions.join(PASSPHRASE);
    const cut = await start.finish(stored, 'joined').catch((e: unknown) => e);
    expect(cut).toMatchObject({ message: 'Failed to fetch' });
    // The opening screen says what happened and offers to try again (I6).
    expect(bootFailure(cut)).toEqual({
      title: "Couldn't reach your server",
      detail: "What arrived is kept; try again when you're online.",
      retry: 'Try again',
    });
    expect(await joinedMark(web.file())).toBeNull();
    expect(await web.keyStore.load()).toEqual(stored);

    // Try again while still offline: the join resumed at boot fails the same way, with the same way on.
    const stillOffline = await startWeb({ ...web.deps, transport: offline }).catch((e: unknown) => e);
    expect(bootFailure(stillOffline)).toMatchObject({ retry: 'Try again' });

    // The reload: keys, no joined mark → the pull goes on before any seed runs.
    const again = await startWeb(web.deps);
    if (again.kind !== 'ready') throw new Error('expected a ready start');
    expect(again.vault.stored).toEqual(stored);
    await expectCleanJoin(again.vault);
  });

  it('the join rebuilds every note\'s search entry and relations once, whatever a cut first pull left out (I2)', async () => {
    const transport = createMemoryTransport();
    const mac = await macWithVault(transport);
    const note = (await mac.db.select<{ id: string }>("SELECT id FROM objects WHERE title = 'Quarterly plan'"))[0].id;
    await mac.db.execute(
      `INSERT INTO object_types(id, name, is_builtin, properties, created_at, updated_at)
       VALUES ('type-book', 'Book', 0, '[{"id":"p-about","name":"About","kind":"object"}]', 't0', 't0')`,
    );
    await mac.db.execute(
      "INSERT INTO objects(id, type_id, title, properties, created_at, updated_at) VALUES ('book', 'type-book', 'Field guide', ?, 't0', 't0')",
      [JSON.stringify({ 'p-about': [note] })],
    );
    await mac.engine.cycle();
    const { web, vault } = await joined(transport);

    // A first pull an earlier build left cut: the rows are here, their derived data is not, and nothing says so.
    await vault.db.execute('DELETE FROM search_index');
    await vault.db.execute('DELETE FROM relations');
    await vault.db.execute('DELETE FROM sync_meta WHERE key = ?', [JOINED_KEY]);

    const again = await startWeb(web.deps); // keys, no joined mark: the join goes on
    if (again.kind !== 'ready') throw new Error('expected a ready start');
    const repos = createRepos(again.vault.db);
    expect((await repos.search.search('team')).map((r) => r.title)).toEqual(['Quarterly plan']);
    expect((await repos.search.search('field')).map((r) => r.title)).toEqual(['Field guide']);
    expect((await repos.relations.findIncoming(note)).map((r) => r.sourceObjectId)).toEqual(['book']);
    expect(await joinedMark(again.vault.db)).toBe('1');
  });

  it('a vault holding an object whose rebuild throws still joins, and the mark is set (N1)', async () => {
    const transport = createMemoryTransport();
    const mac = await macWithVault(transport);
    await mac.db.execute("INSERT INTO objects(id, type_id, title, properties, created_at, updated_at) VALUES ('poison', ?, 'Poison', NULL, 't0', 't0')", [mac.pageTypeId]);
    await mac.db.execute("INSERT INTO object_docs(object_id, doc, updated_at) VALUES ('poison', ?, 't0')", [JSON.stringify({ type: 'doc', content: [{ type: 'text', text: 5 }] })]);
    await mac.engine.cycle();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { vault } = await joined(transport);
    expect(await joinedMark(vault.db)).toBe('1');
    expect(await titles(vault.db)).toContain('Poison');
    expect((await createRepos(vault.db).search.search('team')).map((r) => r.title)).toEqual(['Quarterly plan']);
    warn.mockRestore();
  });

  it('the first pull reports the notes received so far, page by page, for the opening screen (I6)', async () => {
    const transport = createMemoryTransport();
    const mac = await macWithVault(transport);
    for (const title of ['One', 'Two']) await mac.repos.objects.create({ typeId: mac.pageTypeId, title });
    await mac.engine.cycle();
    const received: number[] = [];
    const web = browser(transport);
    const start = await startWeb({ ...web.deps, onJoinProgress: (n) => received.push(n) });
    if (start.kind !== 'unlock') throw new Error('expected the unlock screen');

    await start.finish(await start.actions.join(PASSPHRASE), 'joined');

    expect(received.at(-1)).toBe(3);

    // A join resumed at the next start reports too.
    const resumed: number[] = [];
    await web.file().execute('DELETE FROM sync_meta WHERE key = ?', [JOINED_KEY]);
    await startWeb({ ...web.deps, onJoinProgress: (n) => resumed.push(n) });
    expect(resumed.at(-1)).toBe(3);
  });

  it('keys saved before the database had any table still resume the join', async () => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const first = await joined(transport);
    const web = browser(transport);
    await web.keyStore.save(first.vault.stored);

    const start = await startWeb(web.deps);
    if (start.kind !== 'ready') throw new Error('expected a ready start');
    await expectCleanJoin(start.vault);
  });

  it('a resumed join whose server now holds another vault starts over at the unlock screen, pulling nothing', async () => {
    const old = createMemoryTransport();
    await macWithVault(old);
    const first = await joined(old);
    const replaced = createMemoryTransport();
    await macWithVault(replaced); // the server's vault was removed and created again
    const web = browser(replaced);
    await web.keyStore.save(first.vault.stored); // keys of the old vault, join not finished
    const pulls = vi.spyOn(replaced, 'pull');

    const start = await startWeb(web.deps);

    expect(start.kind).toBe('unlock');
    expect(pulls).not.toHaveBeenCalled();
    expect(await web.keyStore.load()).toBeNull();
  });

  it('create: the full migrations run before the commit, so every seeded row is marked for the first push', async () => {
    const transport = createMemoryTransport();
    const web = browser(transport);
    const start = await startWeb(web.deps);
    if (start.kind !== 'unlock') throw new Error('expected the unlock screen');
    expect(await start.actions.getVault()).toBeNull();

    const { pending } = await start.actions.prepare(PASSPHRASE);
    expect(await tables(web.file())).toBe(0); // prepare is local only
    const stored = await start.actions.commit(pending);
    const vault = await start.finish(stored, 'created');

    const builtins = await count(vault.db, 'SELECT count(*) AS n FROM object_types WHERE is_builtin = 1');
    expect(builtins).toBeGreaterThan(0);
    expect(await count(vault.db, "SELECT count(*) AS n FROM sync_dirty WHERE tbl = 'object_types'")).toBe(builtins);
    expect((await transport.getVault())?.vaultId).toBe(stored.vaultId);
    expect(await web.keyStore.load()).toEqual(stored);
    expect(await joinedMark(vault.db)).toBe('1');

    // The next start is a normal one.
    const again = await startWeb(web.deps);
    expect(again.kind).toBe('ready');
  });

  it('a create that finds a vault already there joins it into a fresh database (P2-R20)', async () => {
    const transport = createMemoryTransport();
    const web = browser(transport);
    // The keys are saved only once the seeds are gone: a tab closed right after the save must not leave keys beside a
    // seeded database (the next start would pull onto the seeds).
    const tablesWhenSaved: number[] = [];
    const keyStore = {
      ...web.keyStore,
      save: async (v: StoredVault) => {
        tablesWhenSaved.push(await tables(web.file()));
        await web.keyStore.save(v);
      },
    };
    const start = await startWeb({ ...web.deps, keyStore });
    if (start.kind !== 'unlock') throw new Error('expected the unlock screen');
    const { pending } = await start.actions.prepare(PASSPHRASE);

    // Meanwhile the Mac, from before the fixed builtin ids, creates the vault.
    const mac = await macWithVault(transport, { legacyIds: true });
    expect(mac.pageTypeId).toBe('legacy-page');
    // The commit ran the full migrations (seeding this database) and then found the Mac's vault.
    await expect(start.actions.commit(pending)).rejects.toMatchObject({ name: 'VaultExistsError' });
    expect(await tables(web.file())).toBeGreaterThan(0);

    // The screen moves to Join (P2-R19): the pull lands in a fresh database, not on top of the seeds.
    const stored = await start.actions.join(PASSPHRASE);
    expect(tablesWhenSaved).toEqual([0]);
    expect(web.handles.at(-2)?.wipe).toHaveBeenCalledTimes(1);
    const vault = await start.finish(stored, 'joined');
    await expectCleanJoin(vault);
    expect(await vault.db.select("SELECT id FROM object_types WHERE name = 'Page' AND is_builtin = 1")).toEqual([{ id: 'legacy-page' }]);
  });

  it('keys lost from a joined database that was not being locked: the notes stay, and the passphrase opens them again', async () => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const { web, vault } = await joined(transport);
    const pageTypeId = (await createRepos(vault.db).objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    await createRepos(vault.db).objects.create({ typeId: pageTypeId, title: 'Typed before the keys went' });
    await web.keyStore.clear(); // the browser dropped the key store, not the database

    const start = await startWeb(web.deps);
    if (start.kind !== 'unlock') throw new Error('expected the unlock screen');
    expect(await titles(web.file())).toContain('Typed before the keys went');
    const again = await start.finish(await start.actions.join(PASSPHRASE), 'joined');

    expect(await titles(again.db)).toContain('Typed before the keys went');
    expect(await countPending(again.db)).toBeGreaterThan(0);
  });

  it('a database whose Lock was cut after its keys went is wiped at the next start', async () => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const { web, vault } = await joined(transport);
    await markLocking(vault.db);
    await web.keyStore.clear();

    const start = await startWeb(web.deps);
    expect(start.kind).toBe('unlock');
    expect(await tables(web.file())).toBe(0);
  });

  it('a database a newer Annoto wrote in this browser is refused, with its keys, untouched', async () => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const { web, vault } = await joined(transport);
    await vault.db.execute(`PRAGMA user_version = ${DATA_FORMAT + 1}`); // the server served a newer Annoto, then this one
    await vault.db.execute(`INSERT INTO sync_meta(key, value) VALUES ('locking', '1')`); // what a start without the check deletes
    web.openDatabase.mockClear();

    await expect(startWeb(web.deps)).rejects.toBeInstanceOf(NewerDataError);

    expect(web.openDatabase).toHaveBeenCalledTimes(1);
    expect(web.handles.at(-1)!.wipe).not.toHaveBeenCalled();
    expect(await titles(web.file())).toContain('Quarterly plan');
    expect((await web.file().select<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'locking'"))[0]?.value).toBe('1');
  });

  it('a newer database without keys is refused before the unlock screen, which would open it without migrations', async () => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const { web, vault } = await joined(transport);
    await vault.db.execute(`PRAGMA user_version = ${DATA_FORMAT + 1}`);
    await web.keyStore.clear();

    await expect(startWeb(web.deps)).rejects.toBeInstanceOf(NewerDataError);
    expect(await titles(web.file())).toContain('Quarterly plan');
  });

  it('no keys but a database left by an interrupted Lock: wipes it before the unlock screen', async () => {
    const web = browser(createMemoryTransport());
    await runMigrations(await web.openDatabase());
    web.openDatabase.mockClear();

    const start = await startWeb(web.deps);
    expect(start.kind).toBe('unlock');
    expect(web.handles[1].wipe).toHaveBeenCalledTimes(1);
    expect(web.openDatabase).toHaveBeenCalledTimes(2);
    expect(await tables(web.file())).toBe(0);
  });
});

describe('web sync', () => {
  async function running(transport: MemoryTransport, extra: Partial<WebSyncEnv> = {}) {
    const { vault } = await joined(transport);
    return syncing(vault, extra);
  }

  /** The app on an unlocked browser's database, syncing in the background. */
  async function syncing(vault: WebVault, extra: Partial<WebSyncEnv> = {}) {
    const onWrite = vi.fn();
    const repos = createRepos(withWriteHook(vault.db, onWrite));
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const workspace = createWorkspaceStore(repos, pageTypeId, webStoreOptions(vault));
    await workspace.getState().loadObjects();
    await workspace.getState().loadObjectTypes();
    const feed = createFeedStore(repos.feed, {
      captureBlock: workspace.getState().captureBlock, loadTasks: workspace.getState().loadTasks, today: todayIso,
      runRefresh: async () => {},
    });
    const env = { isVisible: () => true, onVisible: () => () => {}, reload: vi.fn(), warn: vi.fn(), ...extra };
    const sync = startWebSync(vault, { workspace, feed }, env);
    return { vault, onWrite, workspace, feed, pageTypeId, sync, env };
  }

  it.each([
    ['replaced', 'vault-changed'],
    ['removed', 'vault-missing'],
  ] as const)('a browser whose vault was %s on the server opens, then stops syncing and keeps its notes (I1)', async (how, state) => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const { web, vault } = await joined(transport);
    const repos = createRepos(vault.db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    await repos.objects.create({ typeId: pageTypeId, title: 'Written on the phone' }); // not synced yet

    // The server is reset: its vault file deleted and, for 'replaced', a vault created again from another device.
    const reset = createMemoryTransport();
    if (how === 'replaced') await macWithVault(reset);
    const before = reset.entries();
    const rev = vi.fn(reset.rev);
    const server: MemoryTransport = { ...reset, rev };

    // The next visit opens without asking the server (stored keys, joined), then checks once the app is open.
    const start = await startWeb({ ...web.deps, transport: server });
    if (start.kind !== 'ready') throw new Error('expected a ready start');
    expect(rev).not.toHaveBeenCalled();
    const waiting = await countPending(start.vault.db);
    expect(waiting).toBeGreaterThan(0);
    const { sync } = await syncing(start.vault);
    await sync.scheduler.syncNow();

    expect(rev).toHaveBeenCalled();
    expect(sync.scheduler.status()).toMatchObject({ state, error: null });
    // Nothing went into the other vault, and nothing here was wiped: the phone's edit is still waiting.
    expect(reset.entries()).toEqual(before);
    expect(await titles(start.vault.db)).toEqual(expect.arrayContaining(['Quarterly plan', 'Written on the phone']));
    expect(await countPending(start.vault.db)).toBe(waiting);
    expect(web.handles.at(-1)?.wipe).not.toHaveBeenCalled();
    await sync.scheduler.stop();
  });

  it('a server put back to an older copy stops sync: the notes and the changes waiting here stay', async () => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const { vault } = await joined(transport);
    const repos = createRepos(vault.db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    await repos.objects.create({ typeId: pageTypeId, title: 'Written on the phone' });
    const waiting = await countPending(vault.db);
    const before = transport.entries();
    const old: MemoryTransport = { ...transport, rev: async () => ({ ...(await transport.rev()), rev: 1 }) };

    const { sync } = await syncing({ ...vault, transport: old });
    await sync.scheduler.syncNow();

    expect(sync.scheduler.status().state).toBe('vault-behind');
    expect(transport.entries()).toEqual(before);
    expect(await countPending(vault.db)).toBe(waiting);
    expect(await titles(vault.db)).toEqual(expect.arrayContaining(['Quarterly plan', 'Written on the phone']));
    await sync.scheduler.stop();
  });

  it('reloads the stores once per cycle, after its last page (P2-R21)', async () => {
    const transport = createMemoryTransport();
    const mac = await macWithVault(transport);
    const { workspace, sync } = await running(transport, { pullLimit: 2 });
    await sync.scheduler.syncNow();
    const loadObjects = vi.fn(workspace.getState().loadObjects);
    workspace.setState({ loadObjects });

    for (const title of ['One', 'Two', 'Three', 'Four', 'Five']) await mac.repos.objects.create({ typeId: mac.pageTypeId, title });
    await mac.engine.cycle();
    await sync.scheduler.syncNow(); // three pages of two

    expect(workspace.getState().objects.map((o) => o.title)).toEqual(expect.arrayContaining(['One', 'Five']));
    expect(loadObjects).toHaveBeenCalledTimes(1);
    await sync.scheduler.syncNow(); // nothing applied: no reload
    expect(loadObjects).toHaveBeenCalledTimes(1);
    await sync.scheduler.stop();
  });

  it('a store reload that fails is reported, and the sync still counts as done (P2-R21)', async () => {
    const transport = createMemoryTransport();
    const mac = await macWithVault(transport);
    const { workspace, feed, sync, env } = await running(transport);
    await sync.scheduler.syncNow();
    feed.setState({
      load: async () => {
        throw new Error('feed unreadable');
      },
    });

    await mac.repos.objects.create({ typeId: mac.pageTypeId, title: 'After the failure' });
    await mac.engine.cycle();
    await sync.scheduler.syncNow();

    expect(sync.scheduler.status()).toMatchObject({ state: 'idle', error: null });
    expect(sync.scheduler.status().lastSyncAt).not.toBeNull();
    expect(env.warn).toHaveBeenCalledWith(expect.stringMatching(/reload/i), expect.objectContaining({ message: 'feed unreadable' }));
    expect(workspace.getState().objects.map((o) => o.title)).toContain('After the failure');
    await sync.scheduler.stop();
  });

  it('a pull rebuilds derived data and reloads the stores, without re-triggering a cycle', async () => {
    const transport = createMemoryTransport();
    const mac = await macWithVault(transport);
    const { vault, onWrite, workspace, sync } = await running(transport);
    await sync.scheduler.syncNow();

    const fresh = await mac.repos.objects.create({ typeId: mac.pageTypeId, title: 'From the Mac' });
    await mac.repos.objectDocs.save(fresh.id, paragraphDoc('Budget review'));
    await mac.engine.cycle();
    onWrite.mockClear();

    await sync.scheduler.syncNow();
    expect(workspace.getState().objects.map((o) => o.title)).toContain('From the Mac');
    expect((await createRepos(vault.db).search.search('budget')).map((r) => r.title)).toContain('From the Mac');
    expect(onWrite).not.toHaveBeenCalled(); // the engine and the rebuild write on the raw database
    expect(sync.scheduler.status()).toMatchObject({ state: 'idle', pending: 0, error: null });
    await sync.scheduler.stop();
  });

  it('a write through the app marks the row and notifies; the next cycle pushes it', async () => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const { vault, onWrite, workspace, pageTypeId, sync } = await running(transport);
    await sync.scheduler.syncNow();

    await workspace.getState().createObject(pageTypeId);
    expect(onWrite).toHaveBeenCalled();
    expect(await count(vault.db, "SELECT count(*) AS n FROM sync_dirty WHERE tbl = 'objects'")).toBe(1);
    await sync.scheduler.syncNow();
    expect(await count(vault.db, 'SELECT count(*) AS n FROM sync_dirty')).toBe(0);
    await sync.scheduler.stop();
  });

  it('stop() during a pull of several pages ends after the page in flight; the next start goes on from its cursor (I3)', async () => {
    const transport = createMemoryTransport();
    const mac = await macWithVault(transport);
    const sinces: number[] = [];
    let beforePull: (() => Promise<void>) | null = null;
    const watched: MemoryTransport = {
      ...transport,
      pull: async (since, limit, blobs) => {
        sinces.push(since);
        await beforePull?.();
        return transport.pull(since, limit, blobs);
      },
    };
    const { vault, workspace, sync } = await running(watched, { pullLimit: 2 });
    await sync.scheduler.syncNow();
    for (const title of ['One', 'Two', 'Three', 'Four', 'Five']) await mac.repos.objects.create({ typeId: mac.pageTypeId, title });
    await mac.engine.cycle();

    sinces.length = 0;
    let reachedSecond!: () => void;
    const atSecond = new Promise<void>((resolve) => (reachedSecond = resolve));
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    beforePull = async () => {
      if (sinces.length !== 2) return;
      reachedSecond();
      await held; // page 2 is on its way when the Lock comes
    };
    const cycle = sync.scheduler.syncNow();
    await atSecond;
    const stopped = sync.scheduler.stop();
    release();
    await stopped;
    await cycle;

    expect(sinces).toHaveLength(2); // page 3 was never asked for
    expect(sync.scheduler.status()).toMatchObject({ error: null });
    const cursor = Number((await vault.db.select<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'last_pulled_rev'"))[0].value);

    beforePull = null;
    sync.scheduler.start(); // a Lock whose key clear failed
    await sync.scheduler.syncNow();
    expect(sinces[2]).toBe(cursor);
    expect(workspace.getState().objects.map((o) => o.title)).toEqual(expect.arrayContaining(['One', 'Five']));
    await sync.scheduler.stop();
  });

  /** A request that settles only when its signal aborts, as a fetch the server never answers does. */
  const hangsUntilAborted = (signal?: AbortSignal) =>
    new Promise<never>((_, reject) => {
      if (!signal) return; // never passed the stop: it would hang for the whole request limit
      const fail = () => reject(signal.reason);
      if (signal.aborted) fail();
      else signal.addEventListener('abort', fail, { once: true });
    });

  it.each(['pull', 'push'] as const)('stop() during a %s the server never answers ends it at once, as a clean stop (Lock)', async (which) => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const { vault } = await joined(transport);
    let hanging!: () => void;
    const reached = new Promise<void>((resolve) => (hanging = resolve));
    const watched: MemoryTransport = {
      ...transport,
      pull: (since, limit, blobs, signal) => {
        if (which !== 'pull') return transport.pull(since, limit, blobs, signal);
        hanging();
        return hangsUntilAborted(signal);
      },
      push: (device, changes, signal) => {
        hanging();
        return which === 'push' ? hangsUntilAborted(signal) : transport.push(device, changes, signal);
      },
    };
    const { sync, onWrite } = await syncing({ ...vault, transport: watched });
    if (which === 'push') {
      const repos = createRepos(withWriteHook(vault.db, onWrite));
      const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
      await repos.objects.create({ typeId: pageTypeId, title: 'Written before Lock' });
    }
    void sync.scheduler.syncNow();
    await reached;
    const started = Date.now();
    await sync.scheduler.stop();
    expect(Date.now() - started).toBeLessThan(1000);
    expect(sync.scheduler.status()).toMatchObject({ state: 'idle', error: null });
  }, 10_000);

  it('hands Settings › Sync what Lock needs', async () => {
    const transport = createMemoryTransport();
    await macWithVault(transport);
    const { vault, sync, env } = await running(transport);
    expect(sync.keyStore).toBe(vault.keyStore);
    expect(sync.db).toBe(vault.db);
    sync.reload();
    expect(env.reload).toHaveBeenCalledTimes(1);
    await sync.scheduler.stop();
  });
});

describe('boot failure messages', () => {
  it('names what the person can do about a database that cannot open', () => {
    expect(bootFailure(new StorageUnavailableError('Missing required OPFS APIs.'))).toEqual({
      title: "Annoto needs browser storage it can't use here (private browsing?)",
      detail: 'Missing required OPFS APIs.',
      retry: null,
    });
    expect(bootFailure(new DatabaseBusyError('locked'))).toEqual({ title: 'Annoto is already open in another tab', detail: null, retry: null });
    expect(bootFailure(new DatabaseBusyError('locked'))).toMatchObject({ retry: null });
    // M6: a slow first download of the engine; the message says what to do, and the screen offers a reload.
    const slow = 'The database did not start within 20 seconds. Check the connection, then reload.';
    expect(bootFailure(new DatabaseTimeoutError(slow))).toEqual({ title: "Annoto's database did not start", detail: slow, retry: 'Reload' });
    // A vault from a newer version, met by the first pull.
    expect(bootFailure(new SchemaMismatchError())).toEqual({
      title: 'Update Annoto on this device',
      detail: 'The vault holds notes from a newer version.',
      retry: null,
    });
    // I6: the network failed, or a request timed out, during the first pull (at unlock, or a join resumed at boot).
    const offline = { title: "Couldn't reach your server", detail: "What arrived is kept; try again when you're online.", retry: 'Try again' };
    expect(bootFailure(new TypeError('Load failed'))).toEqual(offline);
    expect(bootFailure(new SyncTimeoutError('Sync GET /api/pull got no answer within 120 s'))).toEqual(offline);
    expect(bootFailure(new Error('boom'))).toBeNull();
  });
});
