// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import sqlite3InitModule, { type Database, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import {
  configureDb,
  DatabaseLockedError,
  handleSqlRequest,
  holdDatabaseLock,
  readyFailure,
  type SqlQuery,
  type SqlRequest,
  type SqlResponse,
  type WorkerReady,
} from './sqliteHandler';
import {
  createWasmClient,
  DatabaseBusyError,
  DatabaseTimeoutError,
  openWasmDatabase,
  READY_TIMEOUT_MS,
  StorageUnavailableError,
} from './wasmClient';
import { runMigrations } from '../migrations';
import { createRepos } from '../index';
import type { SqlClient } from '../SqlClient';

// Node runs sqlite-wasm in memory only (no OPFS): enough to run the real SQL through the worker's handler.
let sqlite3: Promise<Sqlite3Static> | null = null;
const opened: Database[] = [];

async function openMemoryDb(): Promise<Database> {
  sqlite3 ??= sqlite3InitModule();
  const db = new (await sqlite3).oo1.DB(':memory:', 'c');
  configureDb(db);
  opened.push(db);
  return db;
}

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

/** A SqlClient straight on the handler, as the worker runs it, minus the message hop. */
function handlerClient(db: Database): SqlClient {
  let id = 0;
  const run = (kind: SqlQuery['kind'], sql: string, params: unknown[]) => {
    const res = handleSqlRequest(db, { id: ++id, kind, sql, params });
    if (!res.ok) throw new Error(res.error);
    return res.rows ?? [];
  };
  return {
    async execute(sql, params = []) {
      run('execute', sql, params);
    },
    async select<T>(sql: string, params: unknown[] = []) {
      return run('select', sql, params) as T[];
    },
  };
}

describe('handleSqlRequest', () => {
  it("runs Annoto's real migrations on sqlite-wasm", async () => {
    const client = handlerClient(await openMemoryDb());
    await runMigrations(client);

    const tables = await client.select<{ name: string; sql: string }>(
      "SELECT name, sql FROM sqlite_master WHERE name IN (?, ?, ?) ORDER BY name",
      ['objects', 'search_index', 'sync_dirty'],
    );
    expect(tables.map((t) => t.name)).toEqual(['objects', 'search_index', 'sync_dirty']);
    // FTS5 is in the build: search_index is the virtual table, not the plain fallback.
    expect(tables.find((t) => t.name === 'search_index')?.sql).toMatch(/CREATE VIRTUAL TABLE .* USING fts5/i);

    const repos = createRepos(client);
    await repos.search.indexObject({ objectId: 'o1', title: 'Quarterly planning', body: 'Goals for the team' });
    // Words out of order only match through FTS5 MATCH, never through the LIKE fallback.
    expect(await repos.search.search('planning quarterly')).toEqual([
      expect.objectContaining({ objectId: 'o1', title: 'Quarterly planning' }),
    ]);

    expect(await client.select('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
  });

  it('binds positional parameters, returns plain rows and answers SQLite errors with their message', async () => {
    const db = await openMemoryDb();
    const ok = (req: SqlQuery) => handleSqlRequest(db, req);

    expect(ok({ id: 1, kind: 'execute', sql: 'CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER, r REAL, s TEXT, b BLOB)', params: [] }))
      .toEqual({ id: 1, ok: true });
    expect(ok({ id: 2, kind: 'execute', sql: 'INSERT INTO t (id, n, r, s, b) VALUES (?, ?, ?, ?, ?)', params: ['a', 1, 2.5, null, new Uint8Array([1, 2])] }))
      .toEqual({ id: 2, ok: true });

    const res = ok({ id: 3, kind: 'select', sql: 'SELECT id, n, r, s, b FROM t WHERE id = ? AND n = ?', params: ['a', 1] });
    expect(res).toEqual({ id: 3, ok: true, rows: [{ id: 'a', n: 1, r: 2.5, s: null, b: new Uint8Array([1, 2]) }] });
    const rows = (res as { rows: object[] }).rows;
    expect(Object.getPrototypeOf(rows[0])).toBe(Object.prototype);

    expect(ok({ id: 4, kind: 'execute', sql: 'INSERT INTO t (id) VALUES (?)', params: ['a'] }))
      .toEqual({ id: 4, ok: false, error: expect.stringContaining('UNIQUE constraint failed: t.id') });
    expect(ok({ id: 5, kind: 'select', sql: 'SELECT * FROM missing', params: [] }))
      .toEqual({ id: 5, ok: false, error: expect.stringContaining('no such table: missing') });
  });

  it('reports an open failure as busy only when the pool is locked by another tab', () => {
    const locked = new DOMException('Access Handles cannot be created if there is another open Access Handle', 'NoModificationAllowedError');
    expect(readyFailure(locked)).toEqual({ ready: false, reason: 'busy', message: locked.message });

    expect(readyFailure(new Error('Missing required OPFS APIs.')))
      .toEqual({ ready: false, reason: 'unavailable', message: 'Missing required OPFS APIs.' });
    expect(readyFailure(new DOMException('Security error when calling GetDirectory', 'SecurityError')))
      .toEqual({ ready: false, reason: 'unavailable', message: 'Security error when calling GetDirectory' });
    expect(readyFailure('wasm fetch failed')).toEqual({ ready: false, reason: 'unavailable', message: 'wasm fetch failed' });
  });
});

/** Stands in for the Worker: records what the client posts and replies when the test says so. */
class FakeWorker extends EventTarget {
  sent: SqlRequest[] = [];
  terminated = false;
  postMessage(req: SqlRequest): void {
    // The real hop copies the request with the structured clone, and throws DataCloneError when it cannot.
    this.sent.push(structuredClone(req));
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(data: WorkerReady | SqlResponse): void {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

async function readyClient() {
  const worker = new FakeWorker();
  const client = createWasmClient(worker as unknown as Worker);
  worker.reply({ ready: true });
  return { worker, db: await client };
}

describe('createWasmClient', () => {
  it('maps worker failures to typed errors', async () => {
    const busyWorker = new FakeWorker();
    const busy = createWasmClient(busyWorker as unknown as Worker);
    busyWorker.reply({ ready: false, reason: 'busy', message: 'Access Handles cannot be created' });
    await expect(busy).rejects.toBeInstanceOf(DatabaseBusyError);
    await expect(busy).rejects.toThrow('Access Handles cannot be created');
    expect(busyWorker.terminated).toBe(true);

    const blockedWorker = new FakeWorker();
    const blocked = createWasmClient(blockedWorker as unknown as Worker);
    blockedWorker.reply({ ready: false, reason: 'unavailable', message: 'Missing required OPFS APIs.' });
    await expect(blocked).rejects.toBeInstanceOf(StorageUnavailableError);
    await expect(blocked).rejects.not.toBeInstanceOf(DatabaseBusyError);
    expect(blockedWorker.terminated).toBe(true);

    // A worker that cannot even start (bad script, CSP) is neither: a plain failure.
    const brokenWorker = new FakeWorker();
    const broken = createWasmClient(brokenWorker as unknown as Worker);
    brokenWorker.dispatchEvent(new Event('error'));
    await expect(broken).rejects.toThrow('The database worker stopped');
    await expect(broken).rejects.not.toBeInstanceOf(StorageUnavailableError);
    expect(brokenWorker.terminated).toBe(true);
  });

  it('round-trips requests and errors by id, out of order', async () => {
    const { worker, db } = await readyClient();

    const first = db.select<{ n: number }>('SELECT ? AS n', [1]);
    const second = db.execute('INSERT INTO nope (x) VALUES (?)', ['x']);
    const third = db.select('SELECT 1 WHERE ?', [null]);
    const fourth = db.execute('PRAGMA foreign_keys = ON');
    expect(worker.sent).toEqual([
      { id: expect.any(Number), kind: 'select', sql: 'SELECT ? AS n', params: [1] },
      { id: expect.any(Number), kind: 'execute', sql: 'INSERT INTO nope (x) VALUES (?)', params: ['x'] },
      { id: expect.any(Number), kind: 'select', sql: 'SELECT 1 WHERE ?', params: [null] },
      { id: expect.any(Number), kind: 'execute', sql: 'PRAGMA foreign_keys = ON', params: [] },
    ]);
    const [a, b, c, d] = worker.sent.map((req) => req.id);
    expect(new Set([a, b, c, d]).size).toBe(4);

    worker.reply({ id: d, ok: true });
    worker.reply({ id: c, ok: true, rows: [] });
    worker.reply({ id: b, ok: false, error: 'SQLITE_ERROR: sqlite3 result code 1: no such table: nope' });
    worker.reply({ id: a, ok: true, rows: [{ n: 1 }] });

    await expect(first).resolves.toEqual([{ n: 1 }]);
    await expect(second).rejects.toThrow('no such table: nope');
    await expect(third).resolves.toEqual([]);
    await expect(fourth).resolves.toBeUndefined();

    // A param the message hop cannot copy fails that call only; the client keeps working.
    await expect(db.execute('SELECT ?', [() => 1])).rejects.toThrow(/could not be cloned/);
    const after = db.select('SELECT 2');
    worker.reply({ id: worker.sent[worker.sent.length - 1].id, ok: true, rows: [{ 2: 2 }] });
    await expect(after).resolves.toEqual([{ 2: 2 }]);
  });

  it('fails pending and later requests once the worker crashes or the client closes', async () => {
    const crashed = await readyClient();
    const inFlight = crashed.db.select('SELECT 1');
    crashed.worker.dispatchEvent(new Event('error'));
    await expect(inFlight).rejects.toThrow('The database worker stopped');
    await expect(crashed.db.execute('SELECT 1')).rejects.toThrow('The database worker stopped');
    expect(crashed.worker.terminated).toBe(true);

    const closed = await readyClient();
    const pending = closed.db.select('SELECT 1');
    closed.db.close();
    await expect(pending).rejects.toThrow('The database is closed');
    await expect(closed.db.select('SELECT 1')).rejects.toThrow('The database is closed');
    expect(closed.worker.terminated).toBe(true);
  });

  it('wipe asks the worker to remove the database, then closes', async () => {
    const { worker, db } = await readyClient();
    const wiped = db.wipe();
    expect(worker.sent).toEqual([{ id: expect.any(Number), kind: 'wipe' }]);
    expect(worker.terminated).toBe(false);

    worker.reply({ id: worker.sent[0].id, ok: true });
    await wiped;
    expect(worker.terminated).toBe(true);
    await expect(db.select('SELECT 1')).rejects.toThrow('The database is closed');

    // A failed wipe reports why; the worker already closed its database, so the client closes too.
    const failing = await readyClient();
    const failed = failing.db.wipe();
    failing.worker.reply({ id: failing.worker.sent[0].id, ok: false, error: 'NotFoundError: pool directory gone' });
    await expect(failed).rejects.toThrow('pool directory gone');
    expect(failing.worker.terminated).toBe(true);
  });

  it('gives up on a worker that never answers after 20 s, with a typed error (P2-R16)', async () => {
    vi.useFakeTimers();
    try {
      expect(READY_TIMEOUT_MS).toBe(20_000);
      const worker = new FakeWorker();
      let outcome: unknown = 'pending';
      createWasmClient(worker as unknown as Worker).catch((e: unknown) => {
        outcome = e;
      });
      await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS - 1);
      expect(outcome).toBe('pending');
      await vi.advanceTimersByTimeAsync(1);
      expect(outcome).toBeInstanceOf(DatabaseTimeoutError);
      expect((outcome as Error).message).toMatch(/did not start within 20 seconds/);
      // Most often a first download of the database engine on a slow link (M6).
      expect((outcome as Error).message).toMatch(/Check the connection, then reload\.$/);
      expect(worker.terminated).toBe(true);

      // A worker that answers in time leaves no timer behind to fail it later.
      const quick = await readyClient();
      await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS * 2);
      expect(quick.worker.terminated).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('openWasmDatabase (P2-R15)', () => {
  /** Spawns fake workers that answer the given ready messages in turn. */
  function spawning(answers: WorkerReady[]) {
    const workers: FakeWorker[] = [];
    const spawn = () => {
      const worker = new FakeWorker();
      const answer = answers[workers.length] ?? answers[answers.length - 1];
      workers.push(worker);
      queueMicrotask(() => worker.reply(answer));
      return worker as unknown as Worker;
    };
    return { workers, spawn };
  }
  const busy: WorkerReady = { ready: false, reason: 'busy', message: 'Annoto is already open in another tab' };

  it('retries a busy open for about 2 s to ride out a reload, then reports busy', async () => {
    vi.useFakeTimers();
    try {
      const { workers, spawn } = spawning([busy]);
      let outcome: unknown = 'pending';
      openWasmDatabase({ spawn }).catch((e: unknown) => {
        outcome = e;
      });
      await vi.advanceTimersByTimeAsync(1999);
      expect(outcome).toBe('pending');
      await vi.advanceTimersByTimeAsync(1);
      expect(outcome).toBeInstanceOf(DatabaseBusyError);
      expect(workers.length).toBe(5);
      expect(workers.every((w) => w.terminated)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens once the other holder lets go', async () => {
    vi.useFakeTimers();
    try {
      const { workers, spawn } = spawning([busy, busy, { ready: true }]);
      const opening = openWasmDatabase({ spawn });
      await vi.advanceTimersByTimeAsync(1000);
      const db = await opening;
      expect(workers.length).toBe(3);
      expect(workers[2].terminated).toBe(false);
      db.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not retry storage this browser cannot give', async () => {
    const { workers, spawn } = spawning([{ ready: false, reason: 'unavailable', message: 'Missing required OPFS APIs.' }]);
    await expect(openWasmDatabase({ spawn })).rejects.toBeInstanceOf(StorageUnavailableError);
    expect(workers.length).toBe(1);
  });
});

describe('the database lock (P2-R15)', () => {
  it('has one holder at a time: a second worker is busy until the first lets go', async () => {
    const name = 'annoto-db-test';
    const release = await holdDatabaseLock(navigator.locks, name);

    const second = holdDatabaseLock(navigator.locks, name);
    await expect(second).rejects.toBeInstanceOf(DatabaseLockedError);
    const failure = await second.catch((e: unknown) => e);
    expect(readyFailure(failure)).toEqual({ ready: false, reason: 'busy', message: 'Annoto is already open in another tab' });

    await release();
    const third = await holdDatabaseLock(navigator.locks, name);
    await third();
  });

  it('goes ahead without Web Locks: the SAH pool still reports a held database as busy', async () => {
    const release = await holdDatabaseLock(undefined);
    await release();
  });
});
