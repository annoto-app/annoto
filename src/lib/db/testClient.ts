import Database from 'better-sqlite3';
import type { SqlClient } from './SqlClient';

/** In memory, or in the file at `path` for the tests that need one on disk. */
export function createTestClient(path = ':memory:'): SqlClient {
  const db = new Database(path);
  db.pragma('foreign_keys = ON');
  return {
    async execute(sql, params = []) {
      // Without params, several statements may go at once, as the desktop driver and the web worker take them.
      if (params.length === 0) db.exec(sql);
      else db.prepare(sql).run(...params);
    },
    async select<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).all(...params) as T[];
    },
  };
}
