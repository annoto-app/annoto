// Row SQL for the sync engine: the synced tables, sync_dirty, sync_rows and sync_meta.
// Identifiers come from SYNCED_TABLES and the local schema, never from a pulled payload. Rows are addressed by
// their pk values (bound), and the bookkeeping tables by json_array over them: the same text the triggers write.
import type { SqlClient } from '../db/SqlClient';
import { DELETED_HASH, canonicalJson, rowHash, type Row } from './canonical';
import { SYNCED_TABLES, encodePk, type SyncedTable } from './tables';

/** The server version this device last agreed with (spec §8). `base` is null for blobs and deletes, except a
 *  cascaded delete of ours whose parent's delete has not settled: it keeps the row it removed (R18). */
export interface SyncState {
  rev: number;
  hash: string;
  base: string | null;
  /** A newer server rev seen but not applied, because a local change was kept (R13); null otherwise. */
  ahead: number | null;
}

/** A foreign key from one synced table to another; `cascade` when it is ON DELETE CASCADE. */
export interface ForeignKey { parent: SyncedTable; child: SyncedTable; from: string[]; to: string[]; cascade: boolean }

export interface RowKey { t: SyncedTable; pk: unknown[] }

/** Every synced table's columns in the local schema: the only column names that reach SQL. */
export type Columns = ReadonlyMap<SyncedTable, readonly string[]>;

/** Those of `columns` that `row` carries. */
const carried = (columns: readonly string[], row: Row): string[] => columns.filter((c) => Object.hasOwn(row, c));
/** The row's values for those of `columns` it carries. An absent column stays absent: it means "unchanged", never
 *  "empty", and a key outside `columns` is dropped (spec §8). */
export const pickColumns = (row: Row, columns: readonly string[]): Row =>
  Object.fromEntries(carried(columns, row).map((c) => [c, row[c]]));
/** The keys of `row` outside `columns`: columns of a newer app version, which this device does not have. */
export const unknownKeys = (row: Row, columns: readonly string[]): Row =>
  Object.fromEntries(Object.entries(row).filter(([k]) => !columns.includes(k)));
/** True when `stored` holds `row`'s value in every column `row` carries; null matches only null. The columns `row`
 *  lacks are left out: an entry from another app version leaves them to this device. */
export const holds = (stored: Row | null, row: Row | null): boolean =>
  !stored || !row
    ? stored === row
    : Object.keys(row).every((c) => Object.hasOwn(stored, c) && canonicalJson(stored[c]) === canonicalJson(row[c]));

/** A row kept as JSON (sync_rows.base); null when there is none or it is not an object. */
export function parseRow(text: string | null | undefined): Row | null {
  try {
    const v: unknown = JSON.parse(text ?? 'null');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : null;
  } catch {
    return null;
  }
}
/** The agreed version's row (sync_rows.base), with the newer columns it carries; null when there is none. */
export const baseRow = (state: SyncState | null): Row | null => parseRow(state?.base);
/** The newer columns a row carries (spec §8): keys this device does not have, kept only in sync_rows.base (never in
 *  SQL), sent with this device's pushes and merged as unchanged here, so an older device never drops them. */
export const carriedKeys = (state: SyncState | null, columns: readonly string[]): Row =>
  unknownKeys(baseRow(state) ?? {}, columns);

/** A map key for one row. */
export const keyOf = (t: SyncedTable, pk: unknown[]): string => `${t.name} ${encodePk(pk)}`;
/** The merge base kept in sync_rows: none for blobs (immutable) and deletes. It carries the row's newer columns. */
export const baseOf = (t: SyncedTable, row: Row | null): string | null =>
  row && t.kind !== 'blob' ? canonicalJson(row) : null;
/** A row's key columns: enough to match it as a parent, as every foreign key here references a primary key. */
export const keyRow = (t: SyncedTable, pk: unknown[]): Row => Object.fromEntries(t.pk.map((c, i) => [c, pk[i]]));
/** A row hashing to `hash` holds a change the server has not taken: it differs from the agreed version (a row
 *  never agreed on counts as absent there), or a newer server version was refused for it (R13). */
export const isLocalChange = (state: SyncState | null, hash: string): boolean =>
  hash !== (state?.hash ?? DELETED_HASH) || state?.ahead != null;

const ident = (name: string): string => `"${name.replace(/"/g, '""')}"`;
const whereCols = (cols: string[]): string => cols.map((c) => `${ident(c)} = ?`).join(' AND ');
const wherePk = (t: SyncedTable): string => whereCols(t.pk);
const pkJson = (t: SyncedTable): string => `json_array(${t.pk.map(() => '?').join(', ')})`;
/** Guards a pulled write: a row marked dirty in the meantime is left alone (single statement, so no race). */
const notDirty = (t: SyncedTable): string => `NOT EXISTS (SELECT 1 FROM sync_dirty WHERE tbl = ? AND pk = ${pkJson(t)})`;

export async function readRow(db: SqlClient, t: SyncedTable, pk: unknown[]): Promise<Row | null> {
  const [row] = await db.select<Row>(`SELECT * FROM ${ident(t.name)} WHERE ${wherePk(t)}`, pk);
  return row ?? null;
}

/** Read from the schema once per push or pull. */
export async function localColumns(db: SqlClient): Promise<Columns> {
  const out = new Map<SyncedTable, string[]>();
  for (const t of SYNCED_TABLES) {
    const cols = await db.select<{ name: string }>('SELECT name FROM pragma_table_info(?) ORDER BY cid', [t.name]);
    out.set(t, cols.map((c) => c.name));
  }
  return out;
}

/** A column default as a value: NULL, a number or a quoted string. undefined for an expression (CURRENT_TIMESTAMP). */
function defaultValue(sql: string | null): unknown {
  if (sql === null || /^null$/i.test(sql)) return null;
  if (/^-?\d+(\.\d+)?$/.test(sql)) return Number(sql);
  const quoted = /^'(.*)'$/s.exec(sql);
  return quoted ? quoted[1].replace(/''/g, "'") : undefined;
}

/** Each synced table's column defaults, by table name. A column an agreed base lacks was added after the base was
 *  taken, so the base held its default (spec §8). */
export async function columnDefaults(db: SqlClient): Promise<Map<string, Row>> {
  const out = new Map<string, Row>();
  for (const t of SYNCED_TABLES) {
    const cols = await db.select<{ name: string; dflt_value: string | null }>('SELECT name, dflt_value FROM pragma_table_info(?)', [t.name]);
    const row: Row = {};
    for (const c of cols) {
      const v = defaultValue(c.dflt_value);
      if (v !== undefined) row[c.name] = v;
    }
    out.set(t.name, row);
  }
  return out;
}

/** Upserts a pulled row unless the row is dirty, writing only the local `columns` it carries: an insert gives the
 *  others their defaults, an update leaves them as they are. Never INSERT OR REPLACE: its delete would cascade. */
export async function upsertIfClean(
  db: SqlClient,
  t: SyncedTable,
  columns: readonly string[],
  pk: unknown[],
  row: Row,
): Promise<void> {
  const cols = carried(columns, row);
  const rest = cols.filter((c) => !t.pk.includes(c));
  const update = rest.length
    ? `DO UPDATE SET ${rest.map((c) => `${ident(c)} = excluded.${ident(c)}`).join(', ')}`
    : 'DO NOTHING';
  await db.execute(
    `INSERT INTO ${ident(t.name)} (${cols.map(ident).join(', ')})
     SELECT ${cols.map(() => '?').join(', ')} WHERE ${notDirty(t)}
     ON CONFLICT(${t.pk.map(ident).join(', ')}) ${update}`,
    [...cols.map((c) => row[c] ?? null), t.name, ...pk],
  );
}

/** Writes the local `columns` that `row` carries (as upsertIfClean does) only while the stored row still equals
 *  `expected` (null: absent) in every column, in one statement, so an edit saved meanwhile is never overwritten.
 *  The caller reads the row back to learn whether the write landed. */
export async function writeIf(
  db: SqlClient,
  t: SyncedTable,
  columns: readonly string[],
  pk: unknown[],
  expected: Row | null,
  row: Row,
): Promise<void> {
  const cols = carried(columns, row);
  if (!expected) {
    await db.execute(
      `INSERT INTO ${ident(t.name)} (${cols.map(ident).join(', ')})
       SELECT ${cols.map(() => '?').join(', ')} WHERE NOT EXISTS (SELECT 1 FROM ${ident(t.name)} WHERE ${wherePk(t)})`,
      [...cols.map((c) => row[c] ?? null), ...pk],
    );
    return;
  }
  const rest = cols.filter((c) => !t.pk.includes(c));
  if (!rest.length) return;
  await db.execute(
    `UPDATE ${ident(t.name)} SET ${rest.map((c) => `${ident(c)} = ?`).join(', ')}
     WHERE ${wherePk(t)} AND ${columns.map((c) => `${ident(c)} IS ?`).join(' AND ')}`,
    [...rest.map((c) => row[c] ?? null), ...pk, ...columns.map((c) => expected[c] ?? null)],
  );
}

/** Sets the given columns of one row; `values` holds only local columns (absorb.ts). */
export async function setColumns(db: SqlClient, t: SyncedTable, pk: unknown[], values: Row): Promise<void> {
  const cols = Object.keys(values);
  if (!cols.length) return;
  await db.execute(
    `UPDATE ${ident(t.name)} SET ${cols.map((c) => `${ident(c)} = ?`).join(', ')} WHERE ${wherePk(t)}`,
    [...cols.map((c) => values[c] ?? null), ...pk],
  );
}

/** doc, field: a losing version kept aside. kept: a notice that an edit kept an object another device deleted. */
export interface ConflictRow { id: string; tbl: string; pk: string; kind: 'doc' | 'field' | 'kept'; payload: string; device: string }

/** Keeps a losing version, or a notice, in sync_conflicts (a synced table, so its triggers mark it for push). A row
 *  already there under the id stays as it is: a notice another device wrote first (kept). */
export async function addConflict(db: SqlClient, c: ConflictRow, createdAt: string): Promise<void> {
  await db.execute(
    'INSERT OR IGNORE INTO sync_conflicts(id, tbl, pk, kind, payload, device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [c.id, c.tbl, c.pk, c.kind, c.payload, c.device, createdAt],
  );
}

export async function removeConflict(db: SqlClient, id: string): Promise<void> {
  await db.execute('DELETE FROM sync_conflicts WHERE id = ?', [id]);
}

/** SQL true when a row the `alias` row of `t` cascades to, at any depth through `edges`, is marked dirty; null when
 *  `t` cascades to nothing. Identifiers come from SYNCED_TABLES and the schema. */
function dirtyCascade(edges: ForeignKey[], t: SyncedTable, alias: string, path: SyncedTable[], next = { n: 0 }): string | null {
  const terms = edges
    .filter((e) => e.cascade && e.parent === t && !path.includes(e.child))
    .map((e) => {
      const c = `c${++next.n}`;
      const on = e.from.map((col, i) => `${c}.${ident(col)} = ${alias}.${ident(e.to[i])}`).join(' AND ');
      const pk = `json_array(${e.child.pk.map((col) => `${c}.${ident(col)}`).join(', ')})`;
      const self = `EXISTS (SELECT 1 FROM sync_dirty WHERE tbl = '${e.child.name.replace(/'/g, "''")}' AND pk = ${pk})`;
      const below = dirtyCascade(edges, e.child, c, [...path, e.child], next);
      return `EXISTS (SELECT 1 FROM ${ident(e.child.name)} ${c} WHERE ${on} AND (${self}${below ? ` OR ${below}` : ''}))`;
    });
  return terms.length ? `(${terms.join(' OR ')})` : null;
}

/** Deletes a row unless it, or a row its delete would cascade to through `edges`, is dirty: one statement, so an
 *  edit saved meanwhile is never cascaded away. Clear the marks that hold no change first (a pull leaves them). */
export async function deleteIfClean(db: SqlClient, t: SyncedTable, pk: unknown[], edges: ForeignKey[] = []): Promise<void> {
  const below = dirtyCascade(edges, t, ident(t.name), [t]);
  await db.execute(
    `DELETE FROM ${ident(t.name)} WHERE ${wherePk(t)} AND ${notDirty(t)}${below ? ` AND NOT ${below}` : ''}`,
    [...pk, t.name, ...pk],
  );
}

/** Marks every row of `t` dirty, for the next push to send. The pk is json_array over the pk columns, the same text
 *  the triggers write (R9). */
export async function markTableDirty(db: SqlClient, t: SyncedTable): Promise<void> {
  // `WHERE true`: an upsert after INSERT … SELECT needs one to parse.
  await db.execute(
    `INSERT INTO sync_dirty(tbl, pk) SELECT ?, json_array(${t.pk.map(ident).join(', ')}) FROM ${ident(t.name)}
     WHERE true ON CONFLICT DO NOTHING`,
    [t.name],
  );
}

export async function listDirty(db: SqlClient): Promise<{ tbl: string; pk: string }[]> {
  return db.select('SELECT tbl, pk FROM sync_dirty');
}

export async function isDirty(db: SqlClient, t: SyncedTable, pk: unknown[]): Promise<boolean> {
  return (await db.select(`SELECT 1 FROM sync_dirty WHERE tbl = ? AND pk = ${pkJson(t)}`, [t.name, ...pk])).length > 0;
}

export async function clearDirty(db: SqlClient, t: SyncedTable, pk: unknown[]): Promise<void> {
  await db.execute(`DELETE FROM sync_dirty WHERE tbl = ? AND pk = ${pkJson(t)}`, [t.name, ...pk]);
}

export async function markDirty(db: SqlClient, t: SyncedTable, pk: unknown[]): Promise<void> {
  await db.execute(`INSERT INTO sync_dirty(tbl, pk) VALUES (?, ${pkJson(t)}) ON CONFLICT DO NOTHING`, [t.name, ...pk]);
}

/** Clears a dirty mark if the row still hashes to `hash`. Clear first, then check: a write in between re-marks it. */
export async function clearIfUnchanged(db: SqlClient, t: SyncedTable, pk: unknown[], hash: string): Promise<void> {
  await clearDirty(db, t, pk);
  if ((await rowHash(await readRow(db, t, pk))) !== hash) await markDirty(db, t, pk);
}

export async function getSyncState(db: SqlClient, t: SyncedTable, pk: unknown[]): Promise<SyncState | null> {
  const [s] = await db.select<SyncState>(
    `SELECT rev, hash, base, ahead FROM sync_rows WHERE tbl = ? AND pk = ${pkJson(t)}`,
    [t.name, ...pk],
  );
  return s ?? null;
}

/** Re-hashes the agreed version, its rev and base unchanged (absorb.ts: a column was added under it). */
export async function setAgreedHash(db: SqlClient, t: SyncedTable, pk: unknown[], hash: string): Promise<void> {
  await db.execute(`UPDATE sync_rows SET hash = ? WHERE tbl = ? AND pk = ${pkJson(t)}`, [hash, t.name, ...pk]);
}

/** Records a new agreed version; the rev advancing clears any server-ahead mark. */
export async function setSyncState(
  db: SqlClient,
  t: SyncedTable,
  pk: unknown[],
  s: Omit<SyncState, 'ahead'>,
): Promise<void> {
  await db.execute(
    `INSERT INTO sync_rows(tbl, pk, rev, hash, base, ahead) VALUES (?, ${pkJson(t)}, ?, ?, ?, NULL)
     ON CONFLICT(tbl, pk) DO UPDATE SET rev = excluded.rev, hash = excluded.hash, base = excluded.base, ahead = NULL`,
    [t.name, ...pk, s.rev, s.hash, s.base],
  );
}

/** Marks the server ahead at `rev`, keeping the agreed version as the merge base. A row never agreed on gets a
 *  placeholder (rev 0, the hash of a missing row), which is what "no entry" means everywhere else. */
export async function markAhead(db: SqlClient, t: SyncedTable, pk: unknown[], rev: number): Promise<void> {
  await db.execute(
    `INSERT INTO sync_rows(tbl, pk, rev, hash, base, ahead) VALUES (?, ${pkJson(t)}, 0, ?, NULL, ?)
     ON CONFLICT(tbl, pk) DO UPDATE SET ahead = max(coalesce(ahead, 0), excluded.ahead)`,
    [t.name, ...pk, DELETED_HASH, rev],
  );
}

/** Every foreign key between synced tables, read from the schema. */
export async function foreignKeys(db: SqlClient): Promise<ForeignKey[]> {
  const edges: ForeignKey[] = [];
  for (const child of SYNCED_TABLES) {
    const fks = await db.select<{ id: number; parent: string; from: string; to: string | null; on_delete: string }>(
      `SELECT id, "table" AS parent, "from", "to", on_delete FROM pragma_foreign_key_list(?) ORDER BY id, seq`,
      [child.name],
    );
    for (const id of new Set(fks.map((f) => f.id))) {
      const cols = fks.filter((f) => f.id === id);
      const parent = SYNCED_TABLES.find((t) => t.name === cols[0].parent);
      if (!parent) continue;
      const cascade = cols[0].on_delete.toUpperCase() === 'CASCADE';
      // A null `to` means the parent's primary key.
      edges.push({ parent, child, from: cols.map((c) => c.from), to: cols.map((c, i) => c.to ?? parent.pk[i]), cascade });
    }
  }
  return edges;
}

/** The local rows that deleting `row` of `t` would cascade to, at any depth. */
export async function cascadedRows(
  db: SqlClient,
  edges: ForeignKey[],
  t: SyncedTable,
  row: Row,
  seen: Set<string> = new Set(),
): Promise<{ t: SyncedTable; pk: unknown[]; row: Row }[]> {
  const out: { t: SyncedTable; pk: unknown[]; row: Row }[] = [];
  for (const e of edges.filter((x) => x.cascade && x.parent === t)) {
    const kids = await db.select<Row>(
      `SELECT * FROM ${ident(e.child.name)} WHERE ${whereCols(e.from)}`,
      e.to.map((c) => row[c]),
    );
    for (const kid of kids) {
      const pk = e.child.pk.map((c) => kid[c]);
      const key = `${e.child.name} ${encodePk(pk)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ t: e.child, pk, row: kid }, ...(await cascadedRows(db, edges, e.child, kid, seen)));
    }
  }
  return out;
}

/** The parents `row` references through these keys, by primary key (keys to other columns are skipped). */
export function parentKeys(fks: ForeignKey[], t: SyncedTable, row: Row): RowKey[] {
  return fks
    .filter((e) => e.child === t && e.parent.pk.length === e.to.length && e.parent.pk.every((c) => e.to.includes(c)))
    .map((e) => ({ t: e.parent, pk: e.parent.pk.map((c) => row[e.from[e.to.indexOf(c)]]) }))
    .filter((p) => p.pk.every((v) => v !== null && v !== undefined));
}

/** True when the `e.child` row keyed `pk` references the `parent` row through `e` (false when its key cannot tell). */
export function isChildOf(e: ForeignKey, pk: unknown[], parent: Row): boolean {
  const at = e.from.map((c) => e.child.pk.indexOf(c));
  return !at.includes(-1) && e.to.every((c, i) => pk[at[i]] === parent[c]);
}

/** Cascaded deletes of ours under `parent` that landed before its own delete settled: tombstones still holding the
 *  row they removed, so it can come back if the parent's delete loses (R18). */
export async function retainedChildren(db: SqlClient, e: ForeignKey, parent: Row): Promise<{ pk: unknown[]; row: Row }[]> {
  const kept = await db.select<{ pk: string; base: string }>(
    'SELECT pk, base FROM sync_rows WHERE tbl = ? AND hash = ? AND base IS NOT NULL',
    [e.child.name, DELETED_HASH],
  );
  return kept
    .map((k) => ({ pk: JSON.parse(k.pk) as unknown[], row: JSON.parse(k.base) as Row }))
    .filter((k) => isChildOf(e, k.pk, parent));
}

/** The parent's delete settled: its cascaded children's tombstones let go of the rows they held, at any depth. */
export async function releaseRetained(db: SqlClient, edges: ForeignKey[], t: SyncedTable, parent: Row): Promise<void> {
  for (const e of edges.filter((x) => x.cascade && x.parent === t)) {
    for (const k of await retainedChildren(db, e, parent)) {
      await db.execute(`UPDATE sync_rows SET base = NULL WHERE tbl = ? AND pk = ${pkJson(e.child)}`, [e.child.name, ...k.pk]);
      await releaseRetained(db, edges, e.child, k.row);
    }
  }
}

/** sync_meta: the server rev the last pull page brought this database to. */
export const LAST_PULLED_REV = 'last_pulled_rev';
/** sync_meta: when a pull last ended with every entry applied, none held back (ISO time). The attachment sweep reads it. */
export const PULLED_ALL_AT = 'pulled_all_at';

export async function getMeta(db: SqlClient, key: string): Promise<string | null> {
  const [r] = await db.select<{ value: string }>('SELECT value FROM sync_meta WHERE key = ?', [key]);
  return r?.value ?? null;
}

export async function setMeta(db: SqlClient, key: string, value: string): Promise<void> {
  await db.execute(
    'INSERT INTO sync_meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}
