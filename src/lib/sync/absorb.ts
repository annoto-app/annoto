// Absorbing carried columns (spec §8, ruling P2-R6). An older device carries a newer version's columns in
// sync_rows.base. Once it is updated and a migration adds such a column, the column starts at its default; this
// step writes the carried value into it before anything can edit the row and push the default over the real value.
// runMigrations calls it last. No transaction: each step is idempotent, so a run cut short is simply redone.
import type { SqlClient } from '../db/SqlClient';
import { rowHash } from './canonical';
import * as rows from './rows';
import { SYNCED_TABLES, type SyncedTable } from './tables';

/** sync_meta: the synced tables' columns as of the last run, as JSON { table: columns }. */
export const SYNCED_COLUMNS_KEY = 'synced_columns';

type Snapshot = Record<string, string[]>;

function parseSnapshot(text: string | null): Snapshot | null {
  const v = rows.parseRow(text);
  if (!v) return null;
  const ok = Object.values(v).every((cols) => Array.isArray(cols) && cols.every((c) => typeof c === 'string'));
  return ok ? (v as Snapshot) : null;
}

type Warn = (message: string, error: unknown) => void;
const warnInConsole: Warn = (message, error) => console.warn(`[annoto] ${message}:`, error);

/** Writes each value a row carries for a column added since the last run into that column, and marks the rows of a
 *  table that started to sync since then for the push, then saves the columns.
 *  The first run only saves them. A row that fails is reported and skipped, never stops the boot (runMigrations); the
 *  snapshot is then left as it was, so the next start tries that row again. */
export async function absorbCarriedColumns(db: SqlClient, warn: Warn = warnInConsole): Promise<void> {
  const columns = await rows.localColumns(db);
  const saved = await rows.getMeta(db, SYNCED_COLUMNS_KEY);
  const last = parseSnapshot(saved);
  let failed = false;
  for (const t of last ? SYNCED_TABLES : []) {
    const known = last?.[t.name];
    // A table new to sync: nothing was carried for it, and its rows were written before its triggers, so they are
    // marked for the next push (the Trash's entries, when it started to sync).
    if (!known) {
      await rows.markTableDirty(db, t);
      continue;
    }
    const added = (columns.get(t) ?? []).filter((c) => !known.includes(c));
    if (added.length && !(await absorbTable(db, t, added, warn))) failed = true;
  }
  if (failed) return;
  // Saved last: a run cut short before this is redone from the old snapshot.
  const next = JSON.stringify(Object.fromEntries(SYNCED_TABLES.map((t) => [t.name, columns.get(t) ?? []])));
  if (next !== saved) await rows.setMeta(db, SYNCED_COLUMNS_KEY, next);
}

/** For each row of `t` whose agreed version carries a value for one of the `added` columns: only those columns are
 *  written. The base keeps them, now as local columns, so they leave the carried set by themselves. */
async function absorbTable(db: SqlClient, t: SyncedTable, added: string[], warn: Warn): Promise<boolean> {
  const agreed = await db.select<{ pk: string; base: string }>(
    'SELECT pk, base FROM sync_rows WHERE tbl = ? AND base IS NOT NULL',
    [t.name],
  );
  let ok = true;
  for (const a of agreed) {
    try {
      await absorbRow(db, t, added, a);
    } catch (e) {
      ok = false;
      warn(`absorbing a newer column into a ${t.name} row failed; skipped until the next start`, e);
    }
  }
  return ok;
}

async function absorbRow(db: SqlClient, t: SyncedTable, added: string[], a: { pk: string; base: string }): Promise<void> {
  const carried = rows.pickColumns(rows.parseRow(a.base) ?? {}, added);
  if (!Object.keys(carried).length) return;
  const pk = JSON.parse(a.pk) as unknown[]; // R9: bound as values, never spliced
  const local = await rows.readRow(db, t, pk);
  if (!local) return; // gone here: a kept row that comes back writes the column from its base
  // A row with a change of its own keeps its agreed hash, which no longer matches it, so that change still goes
  // out. A clean row is agreed again over all its columns, the absorbed ones included, and is left clean.
  const dirty = await rows.isDirty(db, t, pk);
  const hash = await rowHash({ ...local, ...carried });
  if (!dirty) await rows.setAgreedHash(db, t, pk, hash);
  if (rows.holds(local, carried)) return;
  await rows.setColumns(db, t, pk, carried);
  if (!dirty) await rows.clearIfUnchanged(db, t, pk, hash);
}
