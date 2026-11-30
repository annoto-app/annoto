import type { BindingSpec, Database } from '@sqlite.org/sqlite-wasm';

/** The sqlite-wasm oo1 database the worker opens (an OpfsSAHPoolDb in the browser, an in-memory DB in tests). */
export type Oo1Db = Database;

/** A statement for the handler. Params bind positionally to `?`, the SQL the repos already write. */
export type SqlQuery = { id: number; kind: 'execute' | 'select'; sql: string; params: unknown[] };
/** What the client posts to the worker. `wipe` needs the SAH pool, so the worker runs it itself. */
export type SqlRequest = SqlQuery | { id: number; kind: 'wipe' };
export type SqlResponse = { id: number; ok: true; rows?: unknown[] } | { id: number; ok: false; error: string };
/** The worker's first message: the database is open, or why it could not be. */
export type WorkerReady = { ready: true } | { ready: false; reason: 'unavailable' | 'busy'; message: string };

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The Web Lock a worker holds for as long as it has the database open (ruling P2-R15). */
export const DATABASE_LOCK = 'annoto-db';

/** Another tab's worker holds DATABASE_LOCK. */
export class DatabaseLockedError extends Error {
  name = 'DatabaseLockedError';
  constructor() {
    super('Annoto is already open in another tab');
  }
}

/**
 * Takes the database's Web Lock without waiting, before the SAH pool is touched: one tab at a time opens the
 * database, in every browser alike, without reading DOMException names, and two first tabs can never each create
 * the file. Resolves with a release, which resolves once the lock is free again; the worker never calls it (its lock
 * goes when it is terminated, with the pool's handles), tests do. Rejects with DatabaseLockedError when another
 * worker holds it. Without Web Locks it goes ahead: the SAH pool's own file locks still report a held database as
 * busy.
 */
export function holdDatabaseLock(locks: LockManager | undefined, name = DATABASE_LOCK): Promise<() => Promise<void>> {
  if (!locks) return Promise.resolve(async () => {});
  return new Promise((resolve, reject) => {
    let release!: () => void;
    const held = locks.request(name, { ifAvailable: true }, (lock) => {
      if (!lock) throw new DatabaseLockedError();
      resolve(async () => {
        release();
        await held;
      });
      // Held until the release: the request's promise settles once this one does.
      return new Promise<void>((r) => {
        release = r;
      });
    });
    held.catch(reject);
  });
}

/**
 * Why the worker could not open the database. Another tab's worker holds the database's Web Lock
 * (DatabaseLockedError), or, without Web Locks, the SAH pool's files: createSyncAccessHandle rejects with a
 * NoModificationAllowedError DOMException (WHATWG File System: the lock is taken). Both are "busy". Every other
 * failure leaves this browser without a usable database, "unavailable": no navigator.storage.getDirectory,
 * sqlite-wasm's "Missing required OPFS APIs." (no sync access handles), getDirectory refused (a SecurityError in
 * private modes), the wasm failing to load.
 */
export function readyFailure(e: unknown): WorkerReady {
  const name = (e as { name?: unknown } | null)?.name;
  const busy = e instanceof DatabaseLockedError || name === 'NoModificationAllowedError';
  return { ready: false, reason: busy ? 'busy' : 'unavailable', message: errorMessage(e) };
}

/** Runs once right after opening, like the desktop client: SQLite enforces ON DELETE CASCADE only with this on. */
export function configureDb(db: Oo1Db): void {
  db.exec('PRAGMA foreign_keys = ON');
}

/** Runs one statement. Never throws: a SQLite error comes back as `ok: false` with SQLite's message. */
export function handleSqlRequest(db: Oo1Db, req: SqlQuery): SqlResponse {
  try {
    // sqlite-wasm binds numbers, strings, null, bigint and Uint8Array; anything else throws and is answered below.
    const bind = req.params as BindingSpec;
    if (req.kind === 'select') {
      const rows = db.exec({ sql: req.sql, bind, rowMode: 'object', returnValue: 'resultRows' });
      // sqlite-wasm builds rows with a null prototype; repos get plain objects, as from the other clients.
      return { id: req.id, ok: true, rows: rows.map((row) => ({ ...row })) };
    }
    db.exec({ sql: req.sql, bind });
    return { id: req.id, ok: true };
  } catch (e) {
    return { id: req.id, ok: false, error: errorMessage(e) };
  }
}
