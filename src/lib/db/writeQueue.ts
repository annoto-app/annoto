import type { SqlClient } from './SqlClient';

// Serialize multi-statement writes per SqlClient with a promise chain so
// overlapping callers (React StrictMode double-invoke, rapid saves) queue
// instead of interleaving their DELETE-then-INSERT sequences.
//
// Deliberately NOT a SQL transaction. tauri-plugin-sql is backed by a sqlx
// connection POOL: each execute() runs on an arbitrary pooled connection, so a
// raw BEGIN lands on one connection and COMMIT on another. That strands a
// connection inside an open transaction holding SQLite's write lock forever —
// every later write in the app then waits the 5s busy timeout and fails
// (rows_affected=0). Callers are derived-index rebuilds (links/relations), so
// losing atomicity is fine: a crash mid-rebuild self-heals on the next save.
// If true atomicity is ever needed, do it in a Rust-side command that runs the
// whole transaction on one pooled connection.
const queues = new WeakMap<SqlClient, Promise<unknown>>();
/** A wrapper over a client (src/lib/sync/writeHook.ts) → the client it wraps, whose queue it shares. */
const wrapped = new WeakMap<SqlClient, SqlClient>();

/** Makes `wrapper` queue its writes behind `inner`'s, so two views of one database never interleave a rebuild. */
export function shareWriteQueue(wrapper: SqlClient, inner: SqlClient): void {
  wrapped.set(wrapper, wrapped.get(inner) ?? inner);
}

export function withWriteQueue<T>(client: SqlClient, fn: () => Promise<T>): Promise<T> {
  const db = wrapped.get(client) ?? client;
  const prev = queues.get(db) ?? Promise.resolve();
  const run = prev
    .catch(() => {}) // a prior failed write must not wedge the queue
    .then(fn);
  queues.set(db, run.catch(() => {}));
  return run;
}
