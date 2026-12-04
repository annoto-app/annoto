export interface SqlClient {
  execute(sql: string, params?: unknown[]): Promise<void>;
  select<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

/** Ids per `IN (…)` list: under SQLite's 999-parameter limit. */
const IN_CHUNK = 500;

/** `select` with `sql`'s `IN (?)` expanded to `ids`, run in chunks under SQLite's parameter limit; rows in chunk order. */
export async function selectIn<T>(db: SqlClient, sql: string, ids: readonly string[]): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const chunk = ids.slice(i, i + IN_CHUNK);
    out.push(...(await db.select<T>(sql.replace('IN (?)', `IN (${chunk.map(() => '?').join(', ')})`), chunk)));
  }
  return out;
}
