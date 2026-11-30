// The app's writes wake the sync scheduler (spec §11: a cycle 2 s after local writes settle). Only the app's repos
// go through this wrapper; the sync engine and the derived-data rebuild write on the raw client, so their writes
// never schedule another cycle.
import type { SqlClient } from '../db/SqlClient';
import { shareWriteQueue } from '../db/writeQueue';

/** `db` with `onWrite` called after every statement execute() ran; select() never calls it. */
export function withWriteHook(db: SqlClient, onWrite: () => void): SqlClient {
  const hooked: SqlClient = {
    async execute(sql, params) {
      await db.execute(sql, params);
      onWrite();
    },
    select: <T,>(sql: string, params?: unknown[]) => db.select<T>(sql, params),
  };
  // One database, one write queue: a link rebuild by the app and one after a pull never interleave.
  shareWriteQueue(hooked, db);
  return hooked;
}
