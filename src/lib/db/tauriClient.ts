import Database from '@tauri-apps/plugin-sql';
import type { SqlClient } from './SqlClient';

// Tauri's SQLite driver (sqlx) expects $1,$2 numbered placeholders; our repos
// author SQL with `?`. This converts positionally.
//
// INVARIANT: repo SQL must never contain a literal `?` inside a string literal
// (e.g. `LIKE '%?%'`), because this naive replace would renumber it and break
// the parameter mapping. All current queries hold to this. When LIKE/FTS queries
// arrive (a later block), bind the pattern as a parameter instead of inlining `?`.
function toDollarPlaceholders(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

export async function createTauriClient(url = 'sqlite:annoto.db'): Promise<SqlClient> {
  const db = await Database.load(url);
  // SQLite enforces ON DELETE CASCADE only when foreign_keys is ON; the test
  // client sets this too. Make it explicit so production cascade behaviour does
  // not depend on the driver default.
  await db.execute('PRAGMA foreign_keys = ON');
  return {
    async execute(sql, params = []) {
      await db.execute(toDollarPlaceholders(sql), params);
    },
    async select<T>(sql: string, params: unknown[] = []) {
      return (await db.select(toDollarPlaceholders(sql), params)) as T[];
    },
  };
}
