/// <reference lib="webworker" />
/** Owns the web build's database: sqlite-wasm on the OPFS SAH pool, which only a worker can open (spec §13). */
import sqlite3InitModule, { type SAHPoolUtil } from '@sqlite.org/sqlite-wasm';
import {
  configureDb,
  errorMessage,
  handleSqlRequest,
  holdDatabaseLock,
  readyFailure,
  type Oo1Db,
  type SqlRequest,
  type SqlResponse,
  type WorkerReady,
} from './sqliteHandler';

async function open(): Promise<{ db: Oo1Db; pool: SAHPoolUtil }> {
  if (typeof navigator.storage?.getDirectory !== 'function') {
    throw new Error('This browser has no origin private file system (navigator.storage.getDirectory)');
  }
  // Before the pool (P2-R15): a second tab stops here as busy, never touching the files the first one has open.
  // Held for this worker's whole lifetime, never released here: the lock goes when the client terminates the worker
  // (close, and after a wipe), together with the pool's sync access handles. Letting go any earlier would let the
  // next worker in while those handles are still open.
  await holdDatabaseLock(navigator.locks);
  const sqlite3 = await sqlite3InitModule();
  // preserveOnInitFailure: by default a failed install deletes the pool's directory, which on "busy" is the
  // database another tab is using, and on a flaky start this tab's own notes. Keep the files and report.
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'annoto', preserveOnInitFailure: true });
  const db = new pool.OpfsSAHPoolDb('/annoto.db');
  configureDb(db);
  return { db, pool };
}

function post(msg: WorkerReady | SqlResponse): void {
  try {
    self.postMessage(msg);
  } catch (e) {
    // Rows that cannot be cloned still get an answer.
    if ('id' in msg) self.postMessage({ id: msg.id, ok: false, error: errorMessage(e) } satisfies SqlResponse);
  }
}

const opened = open();
opened.then(
  () => post({ ready: true }),
  (e: unknown) => post(readyFailure(e)),
);

async function answer(req: SqlRequest): Promise<SqlResponse> {
  try {
    const { db, pool } = await opened;
    if (req.kind !== 'wipe') return handleSqlRequest(db, req);
    // wipeFiles must not run under an open database; the client stops this worker once it has the answer.
    db.close();
    await pool.wipeFiles();
    return { id: req.id, ok: true };
  } catch (e) {
    return { id: req.id, ok: false, error: errorMessage(e) };
  }
}

// Listening from the start queues early requests behind the open, so every request gets exactly one answer, in
// the order sent (each one runs synchronously once the open has settled).
self.addEventListener('message', (event: MessageEvent<SqlRequest>) => {
  void answer(event.data).then(post);
});
